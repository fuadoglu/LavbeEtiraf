<?php

namespace App\Support\Search;

use App\Models\Confession;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\Subtopics;
use Illuminate\Database\Query\JoinClause;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/** Read-only, application-local evidence. No network, AI generation or GA4 data. */
final readonly class DiscoveryHealth
{
    private const PRIORITIES = [
        'privacy' => 1, 'service_error' => 2, 'unavailable' => 2, 'not_indexable' => 3,
        'wrong_canonical' => 3, 'sitemap_errors' => 4, 'missing_link' => 5,
        'stalled_job' => 6, 'quota' => 7, 'category_gap' => 8, 'subtopic_gap' => 8,
    ];

    public function __construct(
        private LocaleRegistry $locales,
        private Subtopics $topics,
        private SearchConsoleClient $client,
        private IndexNowDispatcher $indexNow,
    ) {}

    public function summary(?string $locale = null, ?string $category = null, ?string $month = null): array
    {
        $month ??= now('America/Los_Angeles')->format('Y-m');
        $languages = array_filter($this->locales->all(), static fn ($lang) => $locale === null
            || in_array($locale, [$lang['code'], $lang['segment']], true));
        $keys = array_column($this->locales->catalog()['categories'], 'key');
        if (! $languages || ($category !== null && ! in_array($category, $keys, true))
            || ! preg_match('/^[0-9]{4}-(0[1-9]|1[0-2])$/D', $month)) {
            throw new InvalidArgumentException('Invalid search reporting scope.');
        }
        $segments = array_column($languages, 'segment', 'code');
        $code = $locale === null ? null : array_key_first($segments);
        $categories = $subtopics = [];
        $counts = $this->categoryCounts($code, $category);
        $topics = $this->topics->published($category, $code);
        $minimum = max(1, (int) config('seo.category_min_public_items'));
        $issues = $category === null ? $this->auditIssues($segments) : [];
        if ($category === null && $locale === null) {
            array_push($issues, ...$this->operations());
        }

        $now = now()->toDateTimeString();
        foreach ($segments as $language => $segment) {
            $gap = ['category_gap' => 0, 'subtopic_gap' => 0];
            $urls = [];
            foreach ($category === null ? $keys : [$category] as $key) {
                $base = $this->client->origin().'/'.$segment.'/topics/'.$key;
                $row = $this->coverage($language, $key, null, $counts[$language][$key] ?? 0, $minimum, $base);
                $categories[] = $row;
                $gap['category_gap'] += $row['gap'];
                if ($row['gap']) {
                    $urls['category_gap'] ??= $row['url'];
                }
                foreach ($this->topics->keys($key) as $subtopic) {
                    $row = $this->coverage($language, $key, $subtopic, $topics[$language][$key][$subtopic] ?? 0,
                        $this->topics->indexingMinimum(), $base.'/'.$subtopic);
                    $subtopics[] = $row;
                    $gap['subtopic_gap'] += $row['gap'];
                    if ($row['gap']) {
                        $urls['subtopic_gap'] ??= $row['url'];
                    }
                }
            }
            foreach ($gap as $type => $count) {
                if ($count > 0) {
                    $issues[] = $this->issue($type, $count, $now, $language, $urls[$type] ?? null);
                }
            }
        }
        usort($issues, static fn ($a, $b) => $a['priority'] <=> $b['priority']);

        return compact('categories', 'subtopics', 'issues') + [
            'category_gap' => array_sum(array_column($categories, 'gap')),
            'subtopic_gap' => array_sum(array_column($subtopics, 'gap')),
        ] + $this->performance($month, array_keys($segments), $category === null);
    }

    /** Count distinct approved bodies, including indexed revisions with no assigned subtopic. */
    private function categoryCounts(?string $locale, ?string $category): array
    {
        $groups = Confession::query()->published()
            ->join('confession_revisions as revision', static function (JoinClause $join) {
                $join->on('revision.id', 'confessions.public_revision_id')
                    ->on('revision.confession_id', 'confessions.id')
                    ->on('revision.category_key', 'confessions.category_key')
                    ->where('revision.status', 'approved');
            })
            ->join('confession_subtopics as st', static function (JoinClause $join) {
                $join->on('st.confession_id', 'confessions.id')
                    ->on('st.revision_id', 'confessions.public_revision_id')
                    ->on('st.locale', 'confessions.locale')
                    ->on('st.category_key', 'confessions.category_key');
            })
            ->when($locale !== null, fn ($q) => $q->where('st.locale', $locale))
            ->when($category !== null, fn ($q) => $q->where('st.category_key', $category))
            ->select('st.locale', 'st.category_key')->selectRaw('COUNT(DISTINCT st.content_hash) AS items')
            ->groupBy('st.locale', 'st.category_key')->toBase()->get();

        $counts = [];
        foreach ($groups as $group) {
            $counts[$group->locale][$group->category_key] = (int) $group->items;
        }

        return $counts;
    }

    private function coverage(string $locale, string $category, ?string $subtopic, int $count, int $threshold, string $url): array
    {
        return compact('locale', 'category', 'subtopic', 'count', 'threshold') + [
            'gap' => max(0, $threshold - $count), 'url' => $count ? $url : null,
        ];
    }

    private function issue(string $type, int $count, string $checked_at, ?string $locale = null, ?string $url = null, ?string $job = null): array
    {
        return compact('type', 'count', 'checked_at', 'locale', 'url', 'job') + ['priority' => self::PRIORITIES[$type]];
    }

    private function auditIssues(array $segments): array
    {
        $origin = $this->client->origin();
        $results = DB::table('seo_check_results')->where('origin_hash', hash('sha256', $origin))
            ->whereIn('locale', array_keys($segments))->orderBy('locale')->get();

        $samples = $ids = [];
        foreach ($results as $row) {
            foreach (json_decode($row->samples ?? '[]', true) ?? [] as $type => $ref) {
                if (is_array($ref) && array_is_list($ref) && count($ref) === 3 && is_int($ref[0])) {
                    $samples[$row->locale][$type] = $ref;
                    $ids[] = $ref[0];
                }
            }
        }
        $stories = $ids ? Confession::query()->public()->whereKey(array_unique($ids))
            ->get(['id', 'public_id', 'locale', 'visibility_version', 'public_revision_id'])->keyBy('id') : collect();
        $issues = [];
        foreach ($results as $row) {
            foreach (self::PRIORITIES as $type => $priority) {
                if ($priority > 5 || ! ($row->$type ?? 0)) {
                    continue;
                }
                $url = null;
                $ref = $samples[$row->locale][$type] ?? null;
                $story = $ref ? $stories->get($ref[0]) : null;
                if ($type !== 'privacy' && $story && $story->locale === $row->locale
                    && $ref === [$story->id, $story->visibility_version, $story->public_revision_id]) {
                    $url = $origin.'/'.$segments[$row->locale].'/confession/'.rawurlencode($story->public_id);
                }
                $issues[] = $this->issue($type, (int) $row->$type, $row->checked_at, $row->locale, $url);
            }
        }

        return $issues;
    }

    private function operations(): array
    {
        $issues = [];
        $jobs = DB::table('scheduled_job_statuses')
            ->whereIn('job', ['heartbeat', 'indexnow', 'search_console', 'search_sitemap', 'search_inspect'])->orderBy('job')->get();
        foreach ($jobs as $record) {
            $job = $record->job;
            if (($job === 'indexnow' && ! $this->indexNow->configurationIsValid())
                || (str_starts_with($job, 'search_') && ! SearchConsoleClient::enabled($job))) {
                continue;
            }
            $deadline = now()->subMinutes((int) config('growth.job_tolerance_minutes.'.$job))->toDateTimeString();
            if ($record->failed_at || ($record->succeeded_at && $record->succeeded_at < $deadline)) {
                $issues[] = $this->issue('stalled_job', 1, $record->failed_at ?? $record->succeeded_at, job: $job);
            }
        }
        $state = DB::table('search_sync_state')->where([
            'site_key' => $this->client->siteKey(), 'task' => 'inspect', 'work_day' => InspectionBudget::day(),
        ])->first();
        if ($state?->attempted_at && ($state->last_issue === 'quota'
            || (InspectionBudget::limit() > 0 && $state->attempts >= InspectionBudget::limit()))) {
            $issues[] = $this->issue('quota', 1, $state->attempted_at, job: 'search_inspect');
        }

        return $issues;
    }

    private function performance(string $month, array $locales, bool $supported): array
    {
        // API requests are scoped to languages, never to categories. Do not attribute an
        // entire language's numbers to a category or infer missing days from monthly totals.
        $rows = $supported ? DB::table('growth_search_performance')
            ->where('site_key', $this->client->siteKey())->whereIn('locale', $locales)
            ->where(fn ($q) => $q->where('period', $month)->orWhere('period', 'like', $month.'-%'))
            ->orderBy('period')->orderBy('locale')->get() : collect();
        $expected = count($locales);
        $days = $rows->where('period', '!=', $month);
        $daily = [];
        foreach ($days->groupBy('period') as $period => $measurements) {
            $daily[] = $this->metrics($period, $measurements, $expected);
        }
        $summary = $this->metrics($month, $days, $expected);
        if ($daily) {
            $today = now('America/Los_Angeles');
            $expectedDays = $month === $today->format('Y-m') ? $today->day : Carbon::parse($month.'-01')->daysInMonth;
            $summary['missing_days'] = max(0, $expectedDays - count($daily));
            $summary['limited'] = $summary['missing_days'] > 0 || in_array(true, array_column($daily, 'limited'), true);
        }

        return [
            'performance' => $this->metrics($month, $rows->where('period', $month), $expected),
            'daily' => $daily, 'daily_summary' => $summary,
        ];
    }

    private function metrics(string $period, iterable $rows, int $expected): array
    {
        $reporting = [];
        $observations = [];
        $cutoff = now('America/Los_Angeles')->subMinutes((int) config('growth.job_tolerance_minutes.search_console'));
        foreach ($rows as $row) {
            $reporting[$row->locale] = true;
            $observations[] = (array) $row + [
                'delayed' => $row->incomplete && $row->period < $cutoff->toDateString(),
                'updated_at' => $row->fetched_at,
            ];
        }
        $totals = $this->aggregatePerformance($observations);
        if ($observations && count($reporting) < $expected) {
            $totals['limited'] = true;
        }

        return $totals + [
            'source' => 'search_console', 'period' => $period, 'expected_locales' => $expected,
            'reporting_locales' => count($reporting), 'missing_days' => null,
        ];
    }

    /** Aggregate clicks and impressions first. One unknown positive-weight position makes the mean unknown. */
    public function aggregatePerformance(iterable $rows): array
    {
        $clicks = $impressions = $limited = $incomplete = $delayed = $updated = null;
        $weighted = 0.0;
        $known = true;
        foreach ($rows as $item) {
            $row = (array) $item;
            if (! isset($row['clicks'], $row['impressions'])) {
                continue;
            }
            $clicks += (int) $row['clicks'];
            $impressions += (int) $row['impressions'];
            if ($row['impressions'] > 0) {
                $known = $known && isset($row['position']);
                $weighted += ($row['position'] ?? 0) * $row['impressions'];
            }
            $limited = $limited || ($row['limited'] ?? false);
            $incomplete = $incomplete || ($row['incomplete'] ?? false);
            $delayed = $delayed || ($row['delayed'] ?? false);
            $updated = max($updated, $row['updated_at'] ?? null);
        }

        return compact('clicks', 'impressions', 'limited', 'incomplete', 'delayed') + [
            'ctr' => $impressions ? round(100 * $clicks / $impressions, 4) : null,
            'position' => $impressions && $known ? round($weighted / $impressions, 4) : null,
            'updated_at' => $updated,
        ];
    }
}
