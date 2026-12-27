<?php

namespace App\Http\Controllers;

use App\Models\Confession;
use App\Models\SiteIntegrationSetting;
use App\Support\Analytics\ExternalTags;
use App\Support\Analytics\JobStatus;
use App\Support\Analytics\MonthlyReports;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\Subtopics;
use App\Support\Search\DiscoverReport;
use App\Support\Search\DiscoveryHealth;
use App\Support\Search\EvidenceReport;
use App\Support\Search\IndexNowDispatcher;
use App\Support\Search\SearchConsoleClient;
use App\Support\Search\SearchInsights;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Illuminate\View\View;
use Symfony\Component\HttpFoundation\StreamedResponse;

final class GrowthController extends Controller
{
    public function index(Request $request, LocaleRegistry $locales, IndexNowDispatcher $dispatcher, ExternalTags $tags): View
    {
        $month = $request->query('month') ?? DB::table('growth_months')->max('month') ?? now()->format('Y-m');
        abort_unless(is_string($month) && preg_match('/^[0-9]{4}-(0[1-9]|1[0-2])$/D', $month), 404);
        $countryReport = $this->countryReport($request, $month, array_column($locales->all(), 'code'));
        $providerCost = config('operations.costs_enabled') ? DB::table('provider_costs')
            ->where('project_hash', hash('sha256', (string) config('operations.cost_project')))->where('month', $month)->first() : null;
        $metrics = DB::table('growth_months')->where('month', $month)->get()->keyBy('locale');
        $sample = Confession::query()->public()
            ->join('search_url_checks as checks', function ($join): void {
                $join->on('checks.confession_id', '=', 'confessions.id')
                    ->on('checks.visibility_version', '=', 'confessions.visibility_version');
            })
            ->where('checks.site_key', app(SearchConsoleClient::class)->siteKey())
            ->where('checks.checked_at', '>=', now()->subDays(7))
            ->selectRaw('confessions.locale, COUNT(*) as checked_count, SUM(checks.indexed) as indexed_count')
            ->groupBy('confessions.locale')->get()->keyBy('locale');
        $checks = DB::table('seo_check_results')->where('origin_hash', hash('sha256', app(SearchConsoleClient::class)->origin()))->get()->keyBy('locale');
        $counts = Confession::query()->public()
            ->selectRaw('locale, category_key, COUNT(*) AS items, SUM(CASE WHEN origin = ? THEN 1 ELSE 0 END) AS fiction', ['ai'])
            ->groupBy('locale', 'category_key')->get()->groupBy('locale');
        $duplicates = $this->duplicates('title');
        $sameText = $this->duplicates('body');
        $ads = $this->advertising();
        // Coverage for sitemap eligibility must use the same distinct, approved bodies as public XML.
        $eligibleBodies = app(Subtopics::class)->categoryCounts();
        $coverage = [];
        foreach ($locales->all() as $language) {
            $code = $language['code'];
            $byTopic = $counts->get($code, collect());
            $topics = $byTopic->pluck('items', 'category_key');
            $coverage[$code] = [
                'name' => $language['native'],
                'total' => $byTopic->sum('items'),
                'ai' => $byTopic->sum('fiction'),
                'topics' => $topics,
                'distinctTopics' => collect($eligibleBodies[$code] ?? []),
                'titles' => $duplicates[$code] ?? 0,
                'bodies' => $sameText[$code] ?? 0,
                'ads' => $ads[$code] ?? [],
                'sample' => $sample->get($code),
                'check' => $checks->get($code),
                'metrics' => $metrics->get($code),
            ];
        }

        $insightLocale = $countryReport['language'] ?? app()->getLocale();
        $discover = app(DiscoverReport::class)->summary();
        $searchInsights = app(SearchInsights::class)->report($insightLocale, $month, $countryReport['country'], $coverage[$insightLocale]['distinctTopics']);
        $indexNowReady = $dispatcher->configurationIsValid();
        $delivery = $dispatcher->reportingEvents()
            ->selectRaw('MAX(d.delivered_at) AS last_delivery, COUNT(d.failed_at) AS failed,
                COUNT(CASE WHEN d.delivered_at IS NULL AND d.failed_at IS NULL THEN 1 END) AS pending,
                COUNT(CASE WHEN d.next_attempt_at IS NOT NULL AND d.attempts > 0 THEN 1 END) AS retrying,
                MIN(CASE WHEN d.delivered_at IS NULL AND d.failed_at IS NULL THEN o.occurred_at END) AS oldest')
            ->first();
        $failedLocales = $delivery->failed
            ? $dispatcher->reportingEvents()->whereNotNull('d.failed_at')->distinct()->pluck('targets.locale')->all() : [];
        $issues = [];
        foreach ($coverage as $code => $data) {
            $check = $data['check'];
            $fields = $check ? array_values(array_filter(
                ['unavailable', 'wrong_canonical', 'not_indexable', 'missing_link', 'sitemap_errors'],
                fn ($field) => (int) $check->$field > 0,
            )) : [];
            if (in_array($code, $failedLocales, true)) {
                $fields[] = 'indexnow';
            }
            if ($fields) {
                $issues[$code] = $fields;
            }
        }
        $jobs = JobStatus::snapshot($indexNowReady);
        $categories = $locales->catalog()['categories'];
        $settings = SiteIntegrationSetting::current();
        $adBlock = $tags->anySettingsBlock($settings);
        $analyticsBlock = $tags->analyticsBlock($settings);

        $report = app(EvidenceReport::class);
        $filters = $report->filters($request);
        $observations = $report->dashboard($filters);
        $observations['details']?->appends(array_filter(['month' => $month, 'country' => $countryReport['country']]));
        $health = app(DiscoveryHealth::class)->summary($filters['language'] ?? null, $filters['category'] ?? null, $month, $eligibleBodies);
        if (isset($filters['problem'])) {
            $health['issues'] = array_values(array_filter($health['issues'], static fn (array $issue) => $issue['type'] === $filters['problem']));
        }

        return view('moderation.growth', compact(
            'observations', 'health', 'filters', 'discover',
            'month', 'coverage', 'categories', 'delivery', 'jobs', 'adBlock', 'analyticsBlock', 'settings', 'countryReport', 'issues', 'searchInsights', 'providerCost',
        ));
    }

    public function export(Request $request, EvidenceReport $report): StreamedResponse
    {
        $rows = $report->export($report->filters($request));

        return response()->streamDownload(static function () use ($rows) {
            $file = fopen('php://output', 'wb');
            fputcsv($file, ['engine', 'source', 'confidence', 'locale', 'category', 'version', 'url', 'signal', 'observed_at', 'value'], ',', '"', '', "\r\n");
            foreach ($rows as $row) {
                $fields = array_map(static function ($field) {
                    $text = (string) $field;

                    return preg_match('/^[\x00-\x20]*[=+@-]|^[\t\r\n]/u', $text) ? "'".$text : $text;
                }, $row);
                fputcsv($file, $fields, ',', '"', '', "\r\n");
            }
            fclose($file);
        }, 'search-observations.csv', ['Content-Type' => 'text/csv; charset=UTF-8', 'Cache-Control' => 'private, no-store', 'X-Content-Type-Options' => 'nosniff']);
    }

    public function import(Request $request, string $locale, MonthlyReports $reports): RedirectResponse
    {
        try {
            $request->validate([
                'month' => ['required', 'date_format:Y-m', 'before_or_equal:'.now()->format('Y-m')],
                'report' => ['required', 'file', 'max:'.config('growth.max_upload_kb')],
            ], ['month.*' => __('growth.invalid'), 'report.*' => __('moderation.bulk_invalid')]);
            $reports->import($request->file('report'), $request->input('month'), $request->user()->id);
        } catch (ValidationException $exception) {
            $errors = array_map(fn (array $messages) => $messages[0], $exception->errors());

            return redirect()->route('moderation.growth', ['locale' => $locale])
                ->withErrors($errors)->withInput(['_form_errors' => $errors]);
        }

        return redirect()->route('moderation.growth', ['locale' => $locale, 'month' => $request->input('month')])
            ->with('status', __('growth.imported'));
    }

    private function countryReport(Request $request, string $month, array $languages): array
    {
        $language = $request->query('language');
        $country = $request->query('country');
        $page = $request->query('countries_page', '1');
        abort_if($language !== null && ! in_array($language, $languages, true), 404);
        abort_if($country !== null && (! is_string($country) || ! preg_match('/^[A-Z]{3}$/D', $country)), 404);
        abort_unless(is_string($page) && preg_match('/^[1-9][0-9]{0,5}$/D', $page), 404);

        $query = DB::table('growth_search_countries')->where('month', $month)->whereIn('locale', $languages);
        $regions = array_flip(config('adsense.regions'));
        $markets = DB::table('adsense_regions')->where('month', $month)->distinct()->pluck('region')
            ->map(fn ($code) => $regions[$code] ?? null)->filter();
        $countries = (clone $query)->distinct()->pluck('country')->merge($markets)->unique()->mapWithKeys(function (string $code): array {
            $name = class_exists(\Locale::class) ? \Locale::getDisplayRegion('und-'.$code, app()->getLocale()) : null;

            return [$code => $name && $name !== $code ? $name.' ('.$code.')' : $code];
        })->sort();
        $rows = $query->when($language, fn ($q) => $q->where('locale', $language))
            ->when($country, fn ($q) => $q->where('country', $country))
            ->orderByDesc('clicks')->orderByDesc('impressions')->orderBy('country')->orderBy('locale')
            ->paginate((int) config('lavbe.pagination.moderation'), ['*'], 'countries_page', (int) $page)
            ->appends(array_filter(compact('month', 'language', 'country')));
        abort_if($rows->currentPage() > $rows->lastPage(), 404);

        return compact('language', 'country', 'countries', 'rows');
    }

    private function duplicates(string $column): array
    {
        // Hash before grouping large text on MySQL to avoid prefix-only grouping.
        $key = DB::getDriverName() === 'sqlite' ? "lower(trim($column))" : "sha2(lower(trim($column)), 256)";
        $groups = Confession::query()->public()->whereNotNull($column)
            ->selectRaw('locale, COUNT(*) AS copies')->groupBy('locale')
            ->groupByRaw($key)->havingRaw('COUNT(*) > 1');

        return DB::query()->fromSub($groups, 'duplicates')->groupBy('locale')
            ->selectRaw('locale, SUM(copies - 1) AS extras')->pluck('extras', 'locale')->all();
    }

    private function advertising(): array
    {
        $breakdown = [];
        $groups = Confession::query()->public()
            ->selectRaw("locale, reviews_open, CASE
                WHEN ad_rejection_visibility_version = visibility_version THEN 'rejected'
                WHEN ad_review_visibility_version = visibility_version THEN 'approved'
                ELSE 'pending' END AS ad_status, COUNT(*) AS items")
            ->groupBy('locale', 'reviews_open', 'ad_status')->get();

        foreach ($groups as $group) {
            $reason = app(ExternalTags::class)->contentBlock($group) ?? $group->ad_status;
            $breakdown[$group->locale][$reason] = ($breakdown[$group->locale][$reason] ?? 0) + (int) $group->items;
        }

        return $breakdown;
    }
}
