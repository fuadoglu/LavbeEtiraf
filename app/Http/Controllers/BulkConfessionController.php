<?php

namespace App\Http\Controllers;

use App\Models\Confession;
use App\Models\ModerationAudit;
use App\Models\ModeratorGrant;
use App\Models\User;
use App\Support\Lavbe\BulkConfessionPlan;
use App\Support\Lavbe\ConfessionSubmission;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\Subtopics;
use App\Support\Moderation\BulkConfessionPreview;
use App\Support\Moderation\BulkImportHistory;
use Illuminate\Database\QueryException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\Response;

final class BulkConfessionController extends Controller
{
    private const CSV_COLUMNS = ['locale', 'category', 'title', 'body'];

    private const SUBTOPIC_CSV_COLUMNS = ['locale', 'category', 'subtopic', 'title', 'body'];

    private const AUTHOR_COLUMN = 'author';

    public function __construct(private readonly Subtopics $subtopics) {}

    public function create(Request $request, string $locale, LocaleRegistry $locales): Response
    {
        $resume = BulkConfessionPreview::resume($request, $locale);
        if ($resume !== null) {
            if ($resume['batch'] === null) {
                return $this->form($request, $locales, ['errorsList' => [__('moderation.bulk_invalid')]], 422);
            }
            $this->assertBatchLanguages($request, $locales, $resume['batch']['rows']);

            return $this->showPreview($request, $locales, $resume['batch'], $resume['token']);
        }

        return $this->form($request, $locales);
    }

    public function preview(Request $request, string $locale, LocaleRegistry $locales): Response
    {
        $allowed = $this->allowed($request, $locales);
        $allowedSegments = array_map($locales->urlSegment(...), $allowed);
        $categoryKeys = array_column($locales->catalog()['categories'], 'key');
        if ($request->has('records')) {
            $limit = config('moderation.bulk.max_rows');
            $input = Validator::make($request->all(), [
                'records' => ['required', 'list', 'max:'.$limit, 'prohibits:csv,csv_file'],
                'records.*' => ['nullable', 'string'],
                'skip' => ['sometimes', 'array', 'max:'.$limit],
                'skip.*' => ['integer', 'min:0', 'max:'.($limit - 1)],
                'header' => ['required', 'string'],
            ]);
            abort_if($input->fails(), 422);
            $data = $input->validated();
            $records = array_diff_key($data['records'], array_flip(array_map('intval', $data['skip'] ?? [])));
            $request->merge(['csv' => $data['header']."\n".implode("\n", $records)]);
            if (count($records) !== count($data['records'])) {
                $request->merge(['import_mode' => 'direct']);
            }
        }
        $refreshPlan = $request->input('intent') === 'plan';
        $planned = $refreshPlan || $request->input('import_mode') === 'planned';
        $topics = array_values(array_intersect($categoryKeys, $this->selectedCodes($request->input('topics'))));
        $selection = $planned ? [
            'languages' => array_values(array_intersect($allowedSegments, $this->selectedCodes($request->input('languages')))),
            'topics' => $topics,
            'subtopics' => $this->selectedSubtopics($request, $topics),
            'total' => is_scalar($request->input('total')) ? (string) $request->input('total') : '',
        ] : null;
        $state = ['importMode' => $planned ? 'planned' : 'direct', 'selection' => $selection];

        $data = Validator::make($request->all(), ($refreshPlan ? [] : [
            'csv' => ['nullable', 'string', 'required_without:csv_file', 'prohibits:csv_file'],
            'csv_file' => ['nullable', 'file', 'required_without:csv', 'prohibits:csv', 'max:'.ceil(config('moderation.bulk.max_bytes') / 1024)],
            'age_confirmed' => ['accepted'],
            'import_mode' => ['sometimes', Rule::in(['direct', 'planned'])],
        ]) + ($planned ? [
            'languages' => ['required', 'array', 'list', 'max:'.count($allowedSegments)],
            'languages.*' => ['required', 'string', 'distinct:strict', Rule::in($allowedSegments)],
            'topics' => ['required', 'array', 'list', 'max:'.count($categoryKeys)],
            'topics.*' => ['required', 'string', 'distinct:strict', Rule::in($categoryKeys)],
            // A non-JS refresh may still submit checkboxes for a deselected category.
            ...$this->subtopicRules($refreshPlan ? $categoryKeys : $topics),
            'total' => ['required', 'integer', 'min:1', 'max:'.config('moderation.bulk.max_rows')],
        ] : []), [
            'languages.*' => __('bulk_plan.select_required'),
            'topics.*' => __('bulk_plan.select_required'),
            'subtopics.*' => __('topics.invalid'),
            'subtopics.*.*' => __('topics.invalid'),
            'subtopics.*.*.*' => __('topics.invalid'),
            'total.*' => __('bulk_plan.count_limit', ['limit' => config('moderation.bulk.max_rows')]),
        ]);
        if ($data->fails()) {
            return $this->form($request, $locales, $state + ['errorsList' => array_values(array_unique($data->errors()->all())), 'csv' => $this->pastedCsv($request)], 422);
        }
        $pairs = $planned ? BulkConfessionPlan::pairs($selection['languages'], $topics, (int) $selection['total'], $selection['subtopics']) : [];
        if ($planned && $pairs === []) {
            return $this->form($request, $locales, $state + [
                'errorsList' => [__('bulk_plan.count_min', ['min' => BulkConfessionPlan::minimum($selection['languages'], $topics, $selection['subtopics'])])],
                'csv' => $this->pastedCsv($request),
            ], 422);
        }
        if ($refreshPlan) {
            BulkConfessionPreview::discard($request);

            return $this->form($request, $locales, $state + ['csv' => $this->pastedCsv($request)]);
        }

        $csv = $request->file('csv_file')?->get() ?? $request->input('csv');
        if (! is_string($csv) || strlen($csv) > config('moderation.bulk.max_bytes') || ! mb_check_encoding($csv, 'UTF-8') || str_contains($csv, "\0")) {
            return $this->form($request, $locales, $state + ['errorsList' => [__('moderation.bulk_invalid')]], 422);
        }

        [$rows, $errors, $columns] = $this->parse($csv, $allowed, $categoryKeys, $locales, $selection);
        if ($planned && $errors === []) {
            $errors = $this->checkDistribution($rows, $pairs, (int) $selection['total'], $locales);
        }
        if ($errors !== []) {
            return $this->form($request, $locales, $state + ['errorsList' => $errors, 'csv' => $csv], 422);
        }

        $batch = [
            'id' => (string) Str::uuid(), 'actor' => $request->user()->id,
            'expires' => now()->addMinutes((int) config('moderation.bulk.preview_minutes'))->timestamp,
            'columns' => $columns,
            'rows' => $rows,
            'duplicates' => BulkImportHistory::duplicates($rows),
            'plan' => $selection,
        ];

        BulkConfessionPreview::discard($request);

        return $this->showPreview($request, $locales, $batch, Crypt::encryptString(json_encode($batch, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR)));
    }

    public function publish(Request $request, string $locale, LocaleRegistry $locales, ConfessionSubmission $submission): Response
    {
        $token = $request->input('preview');
        $batch = BulkConfessionPreview::read($token, (int) $request->user()->id);
        if ($batch === null) {
            return $this->form($request, $locales, ['errorsList' => [__('moderation.bulk_invalid')]], 422);
        }

        $actor = $request->user();
        $selection = $batch['plan'] ?? null;
        $this->assertBatchLanguages($request, $locales, $batch['rows']);
        if ($request->input('intent') === 'edit') {
            $csv = fopen('php://memory', 'r+');
            // Previews made before the subtopic release did not persist the header.
            $columns = $batch['columns'] ?? ($selection === null ? [...self::CSV_COLUMNS, self::AUTHOR_COLUMN] : self::CSV_COLUMNS);
            fputcsv($csv, $columns, escape: '');
            foreach ($batch['rows'] as $row) {
                $fields = [
                    'locale' => $locales->urlSegment($row['locale']),
                    'category' => $row['category_key'],
                    'subtopic' => $row['subtopic_key'] ?? '',
                    'title' => $row['title'],
                    'body' => $row['body'],
                    'author' => $row['author_display_name'] ?? '',
                ];
                fputcsv($csv, array_map(fn ($column) => $fields[$column], $columns), escape: '');
            }
            rewind($csv);
            $content = stream_get_contents($csv);
            fclose($csv);
            BulkConfessionPreview::discard($request);

            return $this->form($request, $locales, ['csv' => $content, 'importMode' => $selection === null ? 'direct' : 'planned', 'selection' => $selection]);
        }

        // A copied format example is valid CSV but must never become a public story.
        if ($this->exampleRows($batch['rows']) !== []) {
            return $this->showPreview($request, $locales, $batch, $token, 422);
        }

        $receipt = $this->hash('bulk-receipt|'.$batch['id']);
        $keys = array_map(fn ($position) => $this->hash('bulk-submission|'.$batch['id'].'|'.$position), array_keys($batch['rows']));
        $reprint = $request->boolean('confirm_reprint');
        $reason = $request->input('reprint_reason');
        if ($reprint && ! in_array($reason, ['authorized_reissue', 'topic_edition'], true)) {
            return $this->showPreview($request, $locales, $batch, $token, 422);
        }
        $previewDuplicates = $batch['duplicates'] ?? [];
        for ($attempt = 0; $attempt < 5; $attempt++) {
            try {
                [$replayed, $skipped] = DB::transaction(function () use ($actor, $batch, $keys, $receipt, $request, $submission, $previewDuplicates, $reprint, $reason): array {
                    User::query()->whereKey($actor->id)->lockForUpdate()->firstOrFail();
                    if ($reprint) {
                        abort_unless(ModeratorGrant::activeForLocale($actor, '*')->where('role', 'admin')->lockForUpdate()->first(), 404);
                    }
                    $previous = ModerationAudit::query()->where('idempotency_hash', $receipt)->first();
                    if ($previous) {
                        return [true, (int) ($previous->grant_snapshot['skipped'] ?? 0)];
                    }
                    $currentDuplicates = BulkImportHistory::duplicates($batch['rows'], true);
                    $skipped = $reprints = 0;
                    foreach ($batch['rows'] as $index => $row) {
                        $repeat = $reprint && ($previewDuplicates[$index] ?? false) && ($currentDuplicates[$index] ?? false);
                        if (! $repeat && (isset($currentDuplicates[$index]) || isset($previewDuplicates[$index]))) {
                            $skipped++;

                            continue;
                        }
                        [$created] = $submission->create($row, $row['locale'], $keys[$index], $this->hash(json_encode($row, JSON_THROW_ON_ERROR)),
                            $this->hash($request->session()->getId()), $actor->id, null, $actor, $batch['id']);
                        BulkImportHistory::record($created->public_revision_id, $row['locale'], $row['body'], $repeat);
                        $reprints += (int) $repeat;
                    }
                    ModerationAudit::query()->create([
                        'actor_user_id' => $actor->id, 'target_type' => 'staff_bulk_import', 'target_key' => $batch['id'],
                        'decision' => 'bulk_publish', 'reason_code' => $reprints ? $reason : 'acceptable',
                        'new_state' => $skipped === count($keys) ? 'skipped' : 'published',
                        'grant_snapshot' => ['published' => count($keys) - $skipped, 'skipped' => $skipped, 'reprints' => $reprints],
                        'idempotency_hash' => $receipt, 'request_id' => $batch['id'], 'created_at' => now(),
                    ]);

                    return [false, $skipped];
                }, (int) config('database.transaction_retries'));
                break;
            } catch (QueryException $exception) {
                // A concurrent batch can win the unique key between preview and write.
                $conflict = str_contains($exception->getMessage(), 'bulk_original_unique')
                    || str_contains($exception->getMessage(), 'bulk_import_rows.fingerprint');
                if ($attempt < 4 && ($conflict || ConfessionSubmission::aliasCollision($exception))) {
                    continue;
                }

                report(new \RuntimeException('Bulk confession publication failed.'));

                return $this->showPreview($request, $locales, $batch, $token, 503);
            }
        }
        $published = Confession::query()->public()->whereIn('submission_key_hash', $keys)->orderBy('id')
            ->get(['id', 'public_id', 'locale', 'title']);
        BulkConfessionPreview::discard($request);

        return $this->form($request, $locales, [
            'published' => $published,
            'count' => count($keys) - $skipped,
            'skipped' => $skipped,
        ], $replayed || $skipped === count($keys) ? 200 : 201);
    }

    private function assertBatchLanguages(Request $request, LocaleRegistry $locales, array $rows): void
    {
        $allowed = $this->allowed($request, $locales);
        foreach ($rows as $row) {
            abort_unless(in_array($row['locale'], $allowed, true), 404);
        }
    }

    /** @return array<int, true> */
    private function exampleRows(array $rows): array
    {
        $examples = [];
        foreach ($rows as $index => $row) {
            $language = $row['locale'];
            // Match the generated body even after changing a title, reordering or
            // skipping rows, or mixing examples with real texts in a direct import.
            foreach (['bulk_guide.sample_body', 'bulk_plan.sample_text'] as $key) {
                $sample = __($key, [], $language);
                if ($row['body'] === $sample || (str_starts_with($row['body'], $sample.' · ') && preg_match('/ #[0-9]+\z/', $row['body']))) {
                    $examples[$index] = true;
                    break;
                }
            }
        }

        return $examples;
    }

    private function showPreview(Request $request, LocaleRegistry $locales, array $batch, string $token, int $status = 200): Response
    {
        $selection = $batch['plan'] ?? null;
        $exampleRows = $this->exampleRows($batch['rows']);

        return $this->form($request, $locales, [
            'rows' => $batch['rows'],
            'exampleBatch' => $exampleRows !== [],
            'exampleRows' => $exampleRows,
            'duplicates' => $batch['duplicates'] ?? [],
            'allowReprint' => in_array(true, $batch['duplicates'] ?? [], true)
                && ModeratorGrant::activeForLocale($request->user(), '*')->where('role', 'admin')->exists(),
            'pairs' => $selection === null ? [] : BulkConfessionPlan::pairs($selection['languages'], $selection['topics'], (int) $selection['total'], $selection['subtopics'] ?? []),
            'token' => $token,
        ] + match ($status) {
            422 => ['errorsList' => [$exampleRows ? __('panel.example', ['count' => count($exampleRows)]) : __('staffflow.reprint_reason')]],
            503 => ['errorsList' => [__('moderation.bulk_unavailable')]],
            default => [],
        }, $status);
    }

    private function csvHeaders(?array $selection): array
    {
        if ($selection !== null) {
            return empty($selection['subtopics']) ? [self::CSV_COLUMNS, self::SUBTOPIC_CSV_COLUMNS] : [self::SUBTOPIC_CSV_COLUMNS];
        }

        return [
            self::CSV_COLUMNS, [...self::CSV_COLUMNS, self::AUTHOR_COLUMN],
            self::SUBTOPIC_CSV_COLUMNS, [...self::SUBTOPIC_CSV_COLUMNS, self::AUTHOR_COLUMN],
        ];
    }

    private function parse(string $csv, array $allowed, array $categories, LocaleRegistry $locales, ?array $selection): array
    {
        $stream = fopen('php://memory', 'r+');
        fwrite($stream, Str::startsWith($csv, "\xEF\xBB\xBF") ? substr($csv, 3) : $csv);
        rewind($stream);
        $header = fgetcsv($stream, separator: ',', enclosure: '"', escape: '');
        $rows = $errors = [];
        $seenBodies = [];
        try {
            $headers = $this->csvHeaders($selection);
            if (! in_array($header, $headers, true)) {
                $formats = array_map(fn ($fields) => implode(',', $fields), $headers);

                return [[], [__('bulk_plan.header_error', ['header' => implode(' / ', $formats)])], []];
            }
            $position = 0;
            $offset = ftell($stream);
            $source = Str::startsWith($csv, "\xEF\xBB\xBF") ? substr($csv, 3) : $csv;
            // Reject malformed quoted records that PHP's permissive CSV reader can accept.
            $field = '(?:[^",\r\n]*|"(?:[^"]++|"")*")';
            while (($fields = fgetcsv($stream, separator: ',', enclosure: '"', escape: '')) !== false) {
                $end = ftell($stream);
                $raw = substr($source, $offset, $end - $offset);
                $offset = $end;
                if ($fields === [null]) {
                    continue;
                }
                if (++$position > config('moderation.bulk.max_rows')) {
                    return [[], [__('bulk_plan.count_limit', ['limit' => config('moderation.bulk.max_rows')])], []];
                }
                if (count($fields) !== count($header) || preg_match('/\A'.$field.'(?:,'.$field.')*(?:\r?\n)?\z/', $raw) !== 1) {
                    $errors[] = __('bulk_plan.row_error', ['row' => $position, 'reason' => __('bulk_plan.columns_error', ['count' => count($header)])]);

                    continue;
                }
                $record = array_combine($header, array_map('trim', $fields));
                $row = [
                    'locale' => $locales->bySegment($record['locale'])['code'] ?? null,
                    'category_key' => $record['category'],
                    'subtopic_key' => ($record['subtopic'] ?? '') === '' ? null : $record['subtopic'],
                    'title' => $record['title'],
                    'body' => $record['body'],
                    'author_display_name' => ($record['author'] ?? '') ?: null,
                ];
                $limits = config('lavbe.limits');
                $validator = Validator::make($row, [
                    'locale' => ['required', Rule::in($allowed)],
                    'category_key' => ['required', Rule::in($categories)],
                    'subtopic_key' => ['nullable', Rule::in($this->subtopics->keys($row['category_key']))],
                    'title' => ['required', 'string', 'max:'.config('lavbe.limits.confession_title')],
                    'body' => ['required', 'string', 'max:'.config('lavbe.limits.confession_body')],
                    'author_display_name' => ['nullable', 'string', 'max:'.config('lavbe.limits.author_display_name')],
                ]);
                if ($validator->fails()) {
                    $columns = ['locale' => 'locale', 'category_key' => 'category', 'subtopic_key' => 'subtopic', 'title' => 'title', 'body' => 'body', 'author_display_name' => 'author'];
                    $sizes = ['title' => $limits['confession_title'], 'body' => $limits['confession_body'], 'author_display_name' => $limits['author_display_name']];
                    foreach ($validator->failed() as $key => $failures) {
                        $errors[] = __('bulk_plan.row_error', ['row' => $position, 'reason' => __(match (true) {
                            isset($failures['Max']) => 'bulk_plan.field_limit',
                            $key === 'subtopic_key' => 'topics.invalid',
                            in_array($key, ['locale', 'category_key'], true) => 'bulk_plan.field_code',
                            default => 'bulk_plan.field_required',
                        }, ['field' => $columns[$key], 'limit' => $sizes[$key] ?? ''])]);
                    }

                    continue;
                }

                if ($selection !== null) {
                    $normalizedBody = BulkImportHistory::fingerprint($row['locale'], $row['body']);
                    if (isset($seenBodies[$normalizedBody])) {
                        $errors[] = __('bulk_plan.row_error', ['row' => $position, 'reason' => __('bulk_plan.duplicate', ['first' => $seenBodies[$normalizedBody]])]);

                        continue;
                    }
                    $seenBodies[$normalizedBody] = $position;
                }
                $rows[] = $row;
            }
        } finally {
            fclose($stream);
        }

        return [$rows, $rows === [] && $errors === [] ? [__('moderation.bulk_invalid')] : $errors, $header];
    }

    private function checkDistribution(array $rows, array $pairs, int $total, LocaleRegistry $locales): array
    {
        $actual = [];
        foreach ($rows as $row) {
            $key = $locales->urlSegment($row['locale']).' · '.$row['category_key'].($row['subtopic_key'] !== null ? ' · '.$row['subtopic_key'] : '');
            $actual[$key] = ($actual[$key] ?? 0) + 1;
        }
        $errors = [];
        if (count($rows) !== $total) {
            $errors[] = __('bulk_plan.total_error', ['expected' => $total, 'actual' => count($rows)]);
        }
        foreach ($pairs as $pair) {
            [$language, $category, $expected] = $pair;
            $key = $language.' · '.$category.(! empty($pair[3]) ? ' · '.$pair[3] : '');
            $count = $actual[$key] ?? 0;
            if ($count !== $expected) {
                $errors[] = __('bulk_plan.pair_error', ['pair' => $key, 'expected' => $expected, 'actual' => $count]);
            }
            unset($actual[$key]);
        }
        foreach ($actual as $key => $count) {
            $errors[] = __('bulk_plan.pair_error', ['pair' => $key, 'expected' => 0, 'actual' => $count]);
        }

        return $errors;
    }

    private function selectedCodes(mixed $input): array
    {
        return is_array($input) ? array_filter($input, 'is_string') : [];
    }

    private function selectedSubtopics(Request $request, array $topics): array
    {
        $selected = [];
        foreach ($topics as $topic) {
            $codes = $this->selectedCodes($request->input('subtopics.'.$topic));
            $keys = array_intersect($this->subtopics->keys($topic), $codes);
            if ($keys !== []) {
                $selected[$topic] = array_values($keys);
            }
        }

        return $selected;
    }

    private function subtopicRules(array $topics): array
    {
        $rules = ['subtopics' => ['sometimes', Rule::array($topics)]];
        foreach ($topics as $topic) {
            $keys = $this->subtopics->keys($topic);
            $rules['subtopics.'.$topic] = ['sometimes', 'list', 'max:'.count($keys)];
            $rules['subtopics.'.$topic.'.*'] = ['required', 'string', 'distinct:strict', Rule::in($keys)];
        }

        return $rules;
    }

    private function pastedCsv(Request $request): string
    {
        $csv = $request->input('csv');

        return is_string($csv) && strlen($csv) <= config('moderation.bulk.max_bytes') && mb_check_encoding($csv, 'UTF-8') ? $csv : '';
    }

    private function allowed(Request $request, LocaleRegistry $locales): array
    {
        $grants = $request->user()->moderatorGrants()->where('is_active', true)->whereNull('revoked_at')->get(['role', 'locale']);
        $all = array_column($locales->all(), 'code');

        return $grants->contains(fn ($grant) => $grant->role === 'admin' && $grant->locale === '*')
            ? $all
            : array_values(array_intersect($all, $grants->where('role', 'moderator')->pluck('locale')->all()));
    }

    private function form(Request $request, LocaleRegistry $locales, array $data = [], int $status = 200): Response
    {
        $allowed = $this->allowed($request, $locales);

        $records = [];
        $header = '';
        if (isset($data['csv']) && strlen($data['csv']) <= config('moderation.bulk.max_bytes')) {
            $source = Str::startsWith($data['csv'], "\xEF\xBB\xBF") ? substr($data['csv'], 3) : $data['csv'];
            $stream = fopen('php://memory', 'r+');
            fwrite($stream, $source);
            rewind($stream);
            $columns = fgetcsv($stream, escape: '');
            if (in_array($columns, $this->csvHeaders(null), true)) {
                $header = implode(',', $columns);
                $offset = ftell($stream);
                while (($record = fgetcsv($stream, escape: '')) !== false) {
                    $end = ftell($stream);
                    if ($record !== [null]) {
                        $records[] = rtrim(substr($source, $offset, $end - $offset), "\r\n");
                    }
                    $offset = $end;
                    if (count($records) > config('moderation.bulk.max_rows')) {
                        $records = [];
                        break;
                    }
                }
            }
            fclose($stream);
        }

        return response()->view('moderation.bulk-confessions', $data + [
            'records' => $records, 'header' => $header,
            'csvColumns' => self::CSV_COLUMNS,
            'subtopicCsvColumns' => self::SUBTOPIC_CSV_COLUMNS,
            'authorColumn' => self::AUTHOR_COLUMN,
            'allowedLocales' => collect($locales->all())->filter(fn ($locale) => in_array($locale['code'], $allowed, true)),
            'categories' => $locales->catalog()['categories'],
        ], $status);
    }

    private function hash(string $value): string
    {
        return hash_hmac('sha256', $value, (string) config('app.key'));
    }
}
