<?php

namespace App\Support\Search;

use App\Models\Confession;
use App\Models\ModerationAudit;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\RoutePatterns;
use Carbon\CarbonImmutable;
use DateTimeImmutable;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;
use JsonException;

final class EvidenceImport
{
    public const COLUMNS = ['engine', 'locale', 'url', 'signal', 'observed_at', 'value'];

    public function __construct(private LocaleRegistry $locales, private EvidenceStore $store) {}

    public function preview(Request $request): string
    {
        $file = $request->file('evidence_file');
        $limit = (int) config('seo.evidence.import_bytes');
        $maximum = (int) config('seo.evidence.import_rows');
        if (! $file instanceof UploadedFile || ! $file->isValid() || $limit < 1 || $maximum < 1
            || strtolower($file->getClientOriginalExtension()) !== 'csv' || $file->getSize() > $limit) {
            $this->invalid();
        }
        $bytes = file_get_contents($file->getPathname(), false, null, 0, $limit + 1);
        if (! is_string($bytes) || strlen($bytes) > $limit || ! mb_check_encoding($bytes, 'UTF-8')) {
            $this->invalid();
        }
        // These six fields never contain a line break, comma or embedded quote.
        // Bound splitting as well as byte size, even for a file of only newlines.
        $csv = Str::chopStart($bytes, "\xef\xbb\xbf");
        $lines = preg_split('/\r\n|\n|\r/', Str::chopEnd($csv, ["\r\n", "\n", "\r"]), $maximum + 2);
        if (! $lines || count($lines) > $maximum + 1 || count($lines) < 2 ||
            $this->columns(array_shift($lines), 1) !== self::COLUMNS) {
            $this->invalid();
        }
        $base = rtrim((string) config('app.url'), '/');
        if (! preg_match('#^https://[a-z0-9.-]+$#D', $base)
            || ! filter_var(substr($base, 8), FILTER_VALIDATE_DOMAIN, FILTER_FLAG_HOSTNAME)) {
            $this->invalid();
        }

        $segments = array_column($this->locales->all(), 'segment', 'code');
        $seen = [];
        $rows = [];
        foreach ($lines as $i => $line) {
            $number = $i + 2;
            [$engine, $locale, $url, $signal, $date, $raw] = $this->columns($line, $number);
            if (! in_array($engine, EvidenceStore::ENGINES, true) || ! isset($segments[$locale])
                || ! in_array($signal, EvidenceStore::SIGNALS, true)) {
                $this->invalid($number);
            }
            $uuid = Str::afterLast($url, '/');
            if (! preg_match('/^'.RoutePatterns::UUID_V4.'$/D', $uuid)
                || $url !== $this->canonical($segments[$locale], $uuid)) {
                $this->invalid($number);
            }
            $value = null;
            if ($raw !== '') {
                if (! in_array($signal, ['observed', 'clicks'], true) || ! preg_match('/^[1-9][0-9]*$/D', $raw)
                    || (string) (int) $raw !== $raw) {
                    $this->invalid($number);
                }
                $value = (int) $raw;
            }
            $at = $this->time($date, $number);
            // A contradictory index verdict or count in a single batch is an
            // error. Equal instants expressed with different offsets are one fact.
            $kind = $signal === 'excluded' ? 'indexed' : $signal;
            $key = implode('|', [$engine, $locale, $uuid, $kind, $at]);
            if (isset($seen[$key])) {
                if ($seen[$key] !== [$signal, $value]) {
                    $this->invalid($number);
                }

                continue;
            }
            $seen[$key] = [$signal, $value];
            $rows[] = compact('engine', 'locale', 'uuid', 'signal', 'at', 'value', 'number');
        }

        $this->current($rows, false);
        $token = (string) Str::uuid();
        $ttl = (int) config('seo.evidence.preview_minutes') * 60;
        $batch = ['expires' => now()->timestamp + $ttl, 'rows' => $rows, 'total' => count($lines)];
        if ($ttl < 1 || ! Cache::put($this->key($request, $token), Crypt::encryptString(json_encode($batch, JSON_THROW_ON_ERROR)), $ttl)) {
            $this->invalid();
        }

        return $token;
    }

    /** Rebuild URLs only for targets that are still public at preview time. */
    public function review(Request $request, string $token): ?array
    {
        try {
            $batch = $this->batch($request, $token, false);
            $rows = $batch['rows'];
            $this->current($rows, false);
            foreach ($rows as &$row) {
                $row['url'] = $this->canonical($this->locales->urlSegment($row['locale']), $row['uuid']);
            }

            return $rows;
        } catch (InvalidArgumentException) {
            return null;
        }
    }

    /** @return array{saved: int, duplicates: int} */
    public function confirm(Request $request, string $token): array
    {
        $batch = $this->batch($request, $token, true);

        return DB::transaction(function () use ($request, $batch): array {
            $rows = $batch['rows'];
            $targets = $this->current($rows, true);
            $saved = 0;
            foreach ($rows as $row) {
                $saved += (int) $this->store->record($targets[$row['uuid']], $row['engine'], $row['signal'],
                    'operator', new DateTimeImmutable($row['at']), $row['value']);
            }
            if ($saved > 0) {
                ModerationAudit::query()->create([
                    'actor_user_id' => $request->user()->id,
                    'grant_snapshot' => ['role' => 'admin', 'locale' => '*'],
                    'target_type' => 'site_setting', 'target_key' => 'growth_search',
                    'decision' => 'import_metrics', 'reason_code' => 'aggregate_import',
                    'reason' => $saved.' / '.$batch['total'],
                    'previous_state' => 'metrics', 'new_state' => 'imported',
                    'request_id' => (string) Str::uuid(), 'created_at' => now(),
                ]);
            }

            return ['saved' => $saved, 'duplicates' => $batch['total'] - $saved];
        }, (int) config('database.transaction_retries'));
    }

    /** Lock all selected stories in deterministic order before recording anything. */
    private function current(array &$rows, bool $lock): array
    {
        $targets = Confession::query()->public()->whereIn('public_id', array_unique(array_column($rows, 'uuid')))
            ->orderBy('id')->when($lock, fn ($query) => $query->lockForUpdate())
            ->get(['id', 'public_id', 'locale', 'visibility_version', 'public_revision_id', 'published_at', 'public_updated_at'])
            ->keyBy('public_id')->all();

        foreach ($rows as &$row) {
            $story = $targets[$row['uuid']] ?? null;
            $at = new DateTimeImmutable($row['at']);
            if (! $story || $story->locale !== $row['locale'] || $at < $story->published_at ||
                ($story->public_updated_at && $at < $story->public_updated_at)) {
                if (! isset($row['snapshot'])) {
                    $this->invalid($row['number']);
                }
                throw new InvalidArgumentException;
            }
            $snapshot = [$story->id, $story->visibility_version, $story->public_revision_id,
                $story->published_at->timestamp, $story->public_updated_at?->timestamp];
            if (isset($row['snapshot']) && $row['snapshot'] !== $snapshot) {
                throw new InvalidArgumentException;
            }
            $row['snapshot'] = $snapshot;
        }

        return $targets;
    }

    private function batch(Request $request, string $token, bool $consume): array
    {
        if (! Str::isUuid($token)) {
            throw new InvalidArgumentException;
        }
        $key = $this->key($request, $token);
        $sealed = $consume ? Cache::pull($key) : Cache::get($key);
        if (! is_string($sealed)) {
            throw new InvalidArgumentException;
        }
        try {
            $batch = json_decode(Crypt::decryptString($sealed), true, flags: JSON_THROW_ON_ERROR);
        } catch (DecryptException|JsonException) {
            throw new InvalidArgumentException;
        }
        if (($batch['expires'] ?? 0) <= now()->timestamp || empty($batch['rows'])) {
            throw new InvalidArgumentException;
        }

        return $batch;
    }

    private function key(Request $request, string $token): string
    {
        return 'growth:evidence:'.hash('sha256', json_encode([
            EvidenceStore::siteKey(), $request->user()->id, $request->session()->getId(), $request->route('locale'), $token,
        ], JSON_THROW_ON_ERROR));
    }

    private function canonical(string $segment, string $uuid): string
    {
        $path = route('confessions.public', ['locale' => $segment, 'publicId' => $uuid], false);

        return rtrim((string) config('app.url'), '/').$path;
    }

    private function time(string $input, int $number): string
    {
        if (! preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/D', $input)) {
            $this->invalid($number);
        }
        $normalized = str_replace('Z', '+00:00', $input);
        $date = DateTimeImmutable::createFromFormat('!'.DATE_ATOM, $normalized);
        if (! $date || $date->format(DATE_ATOM) !== $normalized || $date > now()) {
            $this->invalid($number);
        }

        return CarbonImmutable::instance($date)->utc()->toAtomString();
    }

    private function columns(string $line, int $number): array
    {
        $columns = explode(',', $line, count(self::COLUMNS) + 1);
        if (count($columns) !== count(self::COLUMNS)) {
            $this->invalid($number);
        }
        foreach ($columns as &$cell) {
            if (strlen($cell) >= 2 && str_starts_with($cell, '"') && str_ends_with($cell, '"')) {
                $cell = substr($cell, 1, -1);
            }
            // Every accepted field is a strict machine code, public URL, date
            // or positive integer. No formula, control prefix or text column.
            if (preg_match('/^\s|^[=+@-]|["\x00-\x1F\x7F]/', $cell)) {
                $this->invalid($number);
            }
        }

        return $columns;
    }

    private function invalid(?int $number = null): never
    {
        $message = $number === null ? __('evidence.import_invalid') : __('evidence.import_row', ['row' => $number]);
        throw ValidationException::withMessages(['evidence_file' => $message]);
    }
}
