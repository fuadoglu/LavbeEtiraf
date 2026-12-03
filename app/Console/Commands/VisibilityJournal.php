<?php

namespace App\Console\Commands;

use App\Models\Confession;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\RoutePatterns;
use App\Support\Moderation\ConfessionErasure;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use JsonException;
use SplFileObject;
use Symfony\Component\Console\Output\OutputInterface;

final class VisibilityJournal extends Command
{
    protected $signature = 'lavbe:visibility-journal {file? : Saved journal to compare with a restored database} {--apply : Apply restrictions to an isolated restore}';

    protected $description = 'Export or replay restrictive confession visibility without exporting confession text.';

    private const RESTRICTED = ['hidden', 'withdrawn', 'deleted'];

    public function handle(LocaleRegistry $locales): int
    {
        $path = $this->argument('file');
        $apply = $this->option('apply');
        if ($apply && (! $path || ! app()->environment(['local', 'testing', 'restore']))) {
            $this->error('Apply requires a journal file and an isolated restore environment.');

            return self::FAILURE;
        }
        if ($path === null) {
            return $this->export();
        }
        if (! is_file($path) || ! is_readable($path)) {
            $this->error('The journal is not a readable local file.');

            return self::FAILURE;
        }
        $file = new SplFileObject($path);
        if (! $file->flock(LOCK_SH)) {
            $this->error('The journal could not be locked for reading.');

            return self::FAILURE;
        }

        $allowedLocales = array_column($locales->all(), 'code');
        foreach ($file as $line) {
            if (trim($line) !== '' && $this->decode($line, $allowedLocales) === null) {
                $this->error('Invalid journal row at line '.($file->key() + 1).'.');

                return self::FAILURE;
            }
        }
        $changed = 0;
        foreach ($file as $line) {
            if (trim($line) !== '') {
                $changed += $this->replay($this->decode($line, $allowedLocales), $apply);
            }
        }
        $this->info($changed.($apply ? ' restrictions applied.' : ' restrictions to apply.'));

        return self::SUCCESS;
    }

    private function export(): int
    {
        foreach (Confession::query()->whereIn('status', self::RESTRICTED)
            ->select(['id', 'public_id', 'locale', 'status', 'visibility_version', 'ever_public', 'deleted_at'])
            ->lazyById() as $row) {
            $this->output->writeln(json_encode([
                'public_id' => $row->public_id,
                'locale' => $row->locale,
                'status' => $row->status,
                'version' => (int) $row->visibility_version,
                'ever_public' => $row->ever_public,
                'deleted_at' => $row->deleted_at?->timestamp,
            ], JSON_THROW_ON_ERROR), OutputInterface::OUTPUT_RAW);
        }

        return self::SUCCESS;
    }

    private function decode(string $line, array $locales): ?array
    {
        try {
            $row = json_decode($line, true, flags: JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            return null;
        }

        if (! is_array($row)
            || ! is_string($row['public_id'] ?? null)
            || preg_match('/^'.RoutePatterns::UUID_V4.'$/D', $row['public_id']) !== 1
            || ! in_array($row['locale'] ?? null, $locales, true)
            || ! in_array($row['status'] ?? null, self::RESTRICTED, true)
            || ! is_int($row['version'] ?? null) || $row['version'] < 1
            || ! is_bool($row['ever_public'] ?? null)
            || ($row['status'] === 'deleted' && (! is_int($row['deleted_at'] ?? null) || $row['deleted_at'] < 1 || $row['deleted_at'] > now()->timestamp))) {
            return null;
        }

        return $row;
    }

    private function replay(array $row, bool $apply): int
    {
        return DB::transaction(function () use ($row, $apply): int {
            $query = Confession::query()->where('public_id', $row['public_id']);
            $found = ($apply ? $query->lockForUpdate() : $query)->first();
            if ($found && ($found->status === 'deleted' || $found->visibility_version >= $row['version'])) {
                return 0;
            }
            if (! $found && $row['status'] !== 'deleted') {
                return 0;
            }
            if (! $apply) {
                return 1;
            }

            $confession = $found ?? new Confession(['public_id' => $row['public_id'], 'locale' => $row['locale']]);
            if ($row['status'] === 'deleted') {
                ConfessionErasure::scrub($confession, Carbon::createFromTimestampUTC($row['deleted_at']));
            }
            $confession->forceFill([
                'locale' => $row['locale'],
                'status' => $row['status'],
                'ever_public' => $confession->ever_public || $row['ever_public'],
                'visibility_version' => $row['version'],
                'lock_version' => (int) $confession->lock_version + 1,
                'staff_assignee_id' => null,
                'republish_requested_at' => null,
            ])->save();

            return 1;
        }, (int) config('database.transaction_retries'));
    }
}
