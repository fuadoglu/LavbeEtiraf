<?php

namespace App\Console\Commands;

use App\Models\Confession;
use App\Models\ModerationAudit;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Search\InspectionBudget;
use App\Support\Search\SearchConsoleClient;
use App\Support\Search\SearchInsights;
use App\Support\Search\TopicDemand;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

final class SyncSearchConsole extends Command
{
    protected $signature = 'lavbe:search-console {month : YYYY-MM} {--locale=}
                            {--countries : Also fetch clicks and impressions by country for each language}
                            {--daily : Include preliminary and finalized Pacific days for each language}
                            {--topics : Include the opt-in topic sample for a single locale}
                            {--inspect : Check all current public story URLs within the configured limit}';

    protected $description = 'Read aggregate search performance by language. Inspection is opt-in and limited to the current month.';

    public function handle(LocaleRegistry $locales, SearchConsoleClient $client, TopicDemand $demand): int
    {
        $month = $this->argument('month');
        $now = now('America/Los_Angeles');
        $inspect = $this->option('inspect');
        $topics = $this->option('topics');
        if ($topics && (! config('seo.topic_demand_enabled') || ! $this->option('locale'))) {
            $this->error('Topic sampling requires SEARCH_CONSOLE_TOPICS and a single --locale.');

            return self::INVALID;
        }
        $sample = [];
        $languages = array_filter($locales->all(), fn ($lang) => $this->option('locale') === null
            || in_array($this->option('locale'), [$lang['segment'], $lang['code']], true));

        if (! $client->configured()
            || ! $languages || ! preg_match('/^20\d{2}-(0[1-9]|1[0-2])$/D', $month)
            || $month > $now->format('Y-m') || ($inspect && $month !== $now->format('Y-m'))) {
            $this->error('Check the HTTPS origin, Search Console property, credentials, locale and month.');

            return self::INVALID;
        }

        $first = Carbon::parse($month.'-01', $now->timezone);
        $last = $first->copy()->endOfMonth()->min($now);
        $remaining = $inspect ? InspectionBudget::remaining($client->siteKey()) : 0;
        $rows = [];
        $countries = [];
        $performance = [];
        $dailyScopes = [];
        $inspections = [];
        try {
            $token = $client->accessToken();
            foreach ($languages as $language) {
                $prefix = $client->origin().'/'.$language['segment'];
                $payload = [
                    'startDate' => $first->toDateString(), 'endDate' => $last->toDateString(),
                    'type' => 'web', 'dataState' => 'final', 'aggregationType' => 'auto',
                    'dimensionFilterGroups' => [['filters' => [[
                        'dimension' => 'page', 'operator' => 'includingRegex',
                        'expression' => '^'.preg_quote($client->origin()).'/'.$language['segment'].'(/|[?]|$)',
                    ]]]],
                ];
                $totals = $this->reportRows($client, $payload, $token);
                $stats = $totals[0] ?? null;
                $scope = ['site_key' => $client->siteKey(), 'locale' => $language['code']];
                if ($this->option('daily')) {
                    $days = $this->days($client, $payload, $token);
                    if ($days) {
                        $dailyScopes[] = $scope;
                        foreach ($days as $day => $measurement) {
                            $performance[] = $scope + ['period' => $day, 'fetched_at' => now()] + $measurement;
                        }
                    }
                }
                // No returned data must not silently replace an earlier report with zeros.
                if ($stats === null && ! $inspect) {
                    continue;
                }
                $row = ['locale' => $language['code'], 'month' => $month, 'search_updated_at' => now()];
                if ($stats !== null) {
                    $row += ['clicks' => $stats['clicks'], 'impressions' => $stats['impressions']];
                    $performance[] = $scope + ['period' => $month, 'fetched_at' => now(), 'incomplete' => false] + $stats;
                    if ($topics) {
                        $sample = $demand->sample($language, $payload, $token);
                    }
                    if ($this->option('countries') || $topics) {
                        // Keep independently reported totals even when Google omits country rows.
                        $countries[$language['code']] = $this->reportRows($client, $payload + ['dimensions' => ['country']], $token);
                    }
                }
                if ($inspect) {
                    $stories = Confession::query()->public()->where('locale', $language['code'])
                        ->orderBy('id')->limit($remaining + 1)->get(['id', 'public_id', 'visibility_version']);
                    if ($stories->count() > $remaining) {
                        $this->error('Inspection budget exceeded. Select one language or import verified totals.');

                        return self::FAILURE;
                    }
                    $remaining -= $stories->count();
                    $row['indexed_pages'] = 0;
                    foreach ($stories as $story) {
                        if (! Confession::query()->public()->whereKey($story->id)->where('visibility_version', $story->visibility_version)->exists()) {
                            throw new RuntimeException;
                        }
                        if (! InspectionBudget::reserve($client->siteKey())) {
                            $this->error('Daily inspection budget exhausted.');

                            return self::FAILURE;
                        }
                        $result = $client->inspect($prefix.'/confession/'.$story->public_id, $token);
                        $row['indexed_pages'] += (int) $result['indexed'];
                        $inspections[$story->id] = [$story->visibility_version, $result, now()];
                    }
                }
                $rows[] = $row;
            }
        } catch (Throwable) {
            $this->error('Search Console did not return a complete report. No changes saved.');

            return self::FAILURE;
        }

        if ($rows || $performance) {
            $saved = DB::transaction(function () use ($rows, $month, $countries, $inspections, $client, $sample, $dailyScopes, $performance): bool {
                if (! SearchInsights::record($client->siteKey(), $inspections)) {
                    return false;
                }
                // Never combine days from different snapshots when a newer report omits a day.
                foreach ($dailyScopes as $scope) {
                    DB::table('growth_search_performance')->where($scope)->where('period', 'like', $month.'-%')->delete();
                }
                foreach (array_chunk($performance, 80) as $chunk) {
                    DB::table('growth_search_performance')->upsert($chunk, ['site_key', 'period', 'locale']);
                }
                foreach ($rows as $row) {
                    DB::table('growth_months')->upsert([$row], ['month', 'locale'],
                        array_values(array_diff(array_keys($row), ['month', 'locale'])));
                    if ($sample) {
                        $scope = ['site_key' => $client->siteKey(), 'month' => $month, 'locale' => $row['locale']];
                        DB::table('growth_search_topics')->where($scope)->delete();
                        foreach (array_chunk($sample, 100) as $chunk) {
                            DB::table('growth_search_topics')->insert(array_map(
                                fn (array $entry) => $entry + $scope + ['fetched_at' => $row['search_updated_at']],
                                $chunk,
                            ));
                        }
                    }
                    $breakdown = $countries[$row['locale']] ?? [];
                    if ($breakdown) {
                        $scope = ['month' => $month, 'locale' => $row['locale']];
                        DB::table('growth_search_countries')->where($scope)->delete();
                        DB::table('growth_search_countries')->insert(array_map(
                            fn (array $entry) => $entry + $scope + ['fetched_at' => $row['search_updated_at']],
                            $breakdown,
                        ));
                    }
                }
                ModerationAudit::query()->create([
                    'actor_user_id' => null, 'grant_snapshot' => ['source' => 'search_console_cli', 'topic_rows' => count($sample), 'country_rows' => array_sum(array_map('count', $countries))],
                    'target_type' => 'site_setting', 'target_key' => 'growth_search',
                    'decision' => 'import_metrics', 'reason_code' => 'search_console',
                    'reason' => $month.' / '.count($rows), 'previous_state' => 'metrics',
                    'new_state' => 'imported', 'request_id' => (string) Str::uuid(), 'created_at' => now(),
                ]);

                return true;
            }, (int) config('database.transaction_retries'));
            if (! $saved) {
                $this->error('Publication changed during inspection. No changes saved.');

                return self::FAILURE;
            }
        }
        $this->info('Updated languages: '.count($rows));

        return self::SUCCESS;
    }

    // Search Analytics omits dates without rows. Do not fabricate zero-traffic days.
    private function days(SearchConsoleClient $client, array $payload, #[\SensitiveParameter] string $token): array
    {
        $report = $client->analytics(array_replace($payload, [
            'dimensions' => ['date'], 'dataState' => 'all', 'rowLimit' => 32,
        ]), $token);
        $rows = array_key_exists('rows', $report) ? $report['rows'] : [];
        $aggregation = $report['responseAggregationType'] ?? null;
        $meta = $report['metadata'] ?? [];
        if (! is_array($rows) || ! array_is_list($rows) || count($rows) > 31
            || ($aggregation !== 'byPage' && ($aggregation !== null || ! $rows))
            || ! is_array($meta)) {
            throw new RuntimeException;
        }
        $inRange = static fn ($day) => is_string($day) && preg_match('/^20\d{2}-\d{2}-\d{2}$/D', $day)
            && $day >= $payload['startDate'] && $day <= $payload['endDate'];
        $partial = $meta['firstIncompleteDate'] ?? $meta['first_incomplete_date'] ?? null;
        if ($partial !== null && ! $inRange($partial)) {
            throw new RuntimeException;
        }
        $result = [];
        foreach ($rows as $row) {
            $keys = $row['keys'] ?? null;
            if (! is_array($keys) || count($keys) !== 1 || ! $inRange($keys[0] ?? null) || isset($result[$keys[0]])) {
                throw new RuntimeException;
            }
            $day = $keys[0];
            $result[$day] = SearchConsoleClient::counts($row) + [
                'position' => $this->position($row), 'incomplete' => $partial !== null && $day >= $partial,
            ];
        }

        return $result;
    }

    private function position(array $row): ?float
    {
        $position = $row['position'] ?? null;
        if ($position === null || ! $row['impressions']) {
            return null;
        }
        if ((! is_float($position) && ! is_int($position)) || ! is_finite($position) || $position <= 0 || $position >= 100000000) {
            throw new RuntimeException;
        }

        return (float) $position;
    }

    private function reportRows(SearchConsoleClient $client, array $payload, #[\SensitiveParameter] string $token): array
    {
        $report = $client->analytics($payload, $token);
        $rows = array_key_exists('rows', $report) ? $report['rows'] : [];
        $countries = isset($payload['dimensions']);
        // ISO country codes fit in one page under the API's default 1,000-row limit.
        if (! is_array($rows) || ! array_is_list($rows) || count($rows) > ($countries ? 1000 : 1)) {
            throw new RuntimeException;
        }
        $aggregation = $report['responseAggregationType'] ?? null;
        if ($aggregation !== 'byPage' && ($aggregation !== null || ! $rows)) {
            throw new RuntimeException;
        }

        $result = [];
        foreach ($rows as $row) {
            $counts = SearchConsoleClient::counts($row);
            if (! $countries) {
                $result[] = $counts + ['position' => $this->position($row)];

                continue;
            }
            $keys = $row['keys'] ?? null;
            if (! is_array($keys) || count($keys) !== 1 || ! is_string($keys[0] ?? null)
                || ! preg_match('/^[a-zA-Z]{3}$/D', $keys[0])) {
                throw new RuntimeException;
            }
            $code = strtoupper($keys[0]);
            if (isset($result[$code])) {
                throw new RuntimeException;
            }
            $result[$code] = $counts + ['country' => $code];
        }

        return array_values($result);
    }
}
