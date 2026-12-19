<?php

namespace App\Console\Commands;

use App\Models\Confession;
use App\Models\ModerationAudit;
use App\Support\Lavbe\LocaleRegistry;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

final class SyncSearchConsole extends Command
{
    protected $signature = 'lavbe:search-console {month : YYYY-MM} {--locale=} {--inspect : Check all current public story URLs within the configured limit}';

    protected $description = 'Read aggregate search performance by language. Inspection is opt-in and limited to the current month.';

    public function handle(LocaleRegistry $locales): int
    {
        $property = trim((string) config('services.search_console.property'));
        $token = trim((string) config('services.search_console.token'));
        $base = rtrim((string) config('app.url'), '/');
        $host = parse_url($base, PHP_URL_HOST);
        $month = $this->argument('month');
        $now = now('America/Los_Angeles');
        $inspect = $this->option('inspect');
        $languages = array_filter($locales->all(), fn ($lang) => $this->option('locale') === null
            || in_array($this->option('locale'), [$lang['segment'], $lang['code']], true));

        if (! $host || $base !== 'https://'.$host || $token === ''
            || ! in_array($property, [$base.'/', 'sc-domain:'.$host], true)
            || ! $languages || ! preg_match('/^20\d{2}-(0[1-9]|1[0-2])$/D', $month)
            || $month > $now->format('Y-m') || ($inspect && $month !== $now->format('Y-m'))) {
            $this->error('Check the HTTPS origin, Search Console property, credentials, locale and month.');

            return self::INVALID;
        }

        $first = Carbon::parse($month.'-01', $now->timezone);
        $last = $first->copy()->endOfMonth()->min($now);
        $remaining = max(0, (int) config('services.search_console.inspection_limit'));
        $rows = [];
        try {
            foreach ($languages as $language) {
                $prefix = $base.'/'.$language['segment'];
                $report = $this->query(config('services.search_console.analytics_url').rawurlencode($property).'/searchAnalytics/query', [
                    'startDate' => $first->toDateString(), 'endDate' => $last->toDateString(),
                    'type' => 'web', 'dataState' => 'final', 'aggregationType' => 'byPage',
                    'dimensionFilterGroups' => [['filters' => [[
                        'dimension' => 'page', 'operator' => 'includingRegex',
                        'expression' => '^'.preg_quote($base).'/'.$language['segment'].'(/|[?]|$)',
                    ]]]],
                ], $token);
                $stats = $report['rows'][0] ?? null;
                if ($stats === null && ($report['responseAggregationType'] ?? null) === 'byPage') {
                    // No returned data must not silently replace an earlier report with zeros.
                    if (! $inspect) {
                        continue;
                    }
                } elseif (! is_array($stats) || ! $this->countValue($stats['impressions'] ?? null)
                    || ! $this->countValue($stats['clicks'] ?? null) || $stats['clicks'] > $stats['impressions']) {
                    throw new RuntimeException;
                }
                $row = ['locale' => $language['code'], 'month' => $month, 'search_updated_at' => now()];
                if ($stats !== null) {
                    $row += ['impressions' => (int) $stats['impressions'], 'clicks' => (int) $stats['clicks']];
                }
                if ($inspect) {
                    $ids = Confession::query()->public()->where('locale', $language['code'])
                        ->limit($remaining + 1)->pluck('public_id');
                    if ($ids->count() > $remaining) {
                        $this->error('Inspection budget exceeded. Select one language or import verified totals.');

                        return self::FAILURE;
                    }
                    $remaining -= $ids->count();
                    $row['indexed_pages'] = 0;
                    foreach ($ids as $id) {
                        $inspection = $this->query(config('services.search_console.inspection_url'), [
                            'siteUrl' => $property, 'inspectionUrl' => $prefix.'/confession/'.$id,
                        ], $token);
                        $verdict = data_get($inspection, 'inspectionResult.indexStatusResult.verdict');
                        if (! in_array($verdict, ['PASS', 'FAIL', 'NEUTRAL'], true)) {
                            throw new RuntimeException;
                        }
                        $row['indexed_pages'] += (int) ($verdict === 'PASS');
                    }
                }
                $rows[] = $row;
            }
        } catch (Throwable) {
            $this->error('Search Console did not return a complete report. No changes saved.');

            return self::FAILURE;
        }

        if ($rows) {
            DB::transaction(function () use ($rows, $month): void {
                foreach ($rows as $row) {
                    DB::table('growth_months')->upsert([$row], ['month', 'locale'],
                        array_values(array_diff(array_keys($row), ['month', 'locale'])));
                }
                ModerationAudit::query()->create([
                    'actor_user_id' => null, 'grant_snapshot' => ['source' => 'search_console_cli'],
                    'target_type' => 'site_setting', 'target_key' => 'growth_search',
                    'decision' => 'import_metrics', 'reason_code' => 'search_console',
                    'reason' => $month.' / '.count($rows), 'previous_state' => 'metrics',
                    'new_state' => 'imported', 'request_id' => (string) Str::uuid(), 'created_at' => now(),
                ]);
            }, (int) config('database.transaction_retries'));
        }
        $this->info('Updated languages: '.count($rows));

        return self::SUCCESS;
    }

    private function countValue(mixed $value): bool
    {
        return (is_int($value) || is_float($value)) && $value >= 0 && $value <= PHP_INT_MAX && floor($value) == $value;
    }

    private function query(string $url, array $payload, string $token): array
    {
        $result = Http::acceptJson()->withToken($token)->withoutRedirecting()
            ->connectTimeout(5)->timeout(15)->post($url, $payload);
        if (! $result->ok() || ! is_array($result->json())) {
            throw new RuntimeException;
        }

        return $result->json();
    }
}
