<?php

namespace App\Http\Controllers;

use App\Models\Confession;
use App\Models\SiteIntegrationSetting;
use App\Support\Analytics\ExternalTags;
use App\Support\Analytics\JobStatus;
use App\Support\Analytics\MonthlyReports;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Search\IndexNowDispatcher;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Illuminate\View\View;

final class GrowthController extends Controller
{
    public function index(Request $request, LocaleRegistry $locales, IndexNowDispatcher $dispatcher, ExternalTags $tags): View
    {
        $month = $request->query('month') ?? DB::table('growth_months')->max('month') ?? now()->format('Y-m');
        abort_unless(is_string($month) && preg_match('/^[0-9]{4}-(0[1-9]|1[0-2])$/D', $month), 404);
        $metrics = DB::table('growth_months')->where('month', $month)->get()->keyBy('locale');
        $checks = DB::table('seo_check_results')->get()->keyBy('locale');
        $counts = Confession::query()->public()
            ->selectRaw('locale, category_key, COUNT(*) AS items')
            ->groupBy('locale', 'category_key')->get()->groupBy('locale');
        $duplicates = $this->duplicates('title');
        $sameText = $this->duplicates('body');
        $ads = $this->advertising();
        $coverage = [];
        foreach ($locales->all() as $language) {
            $code = $language['code'];
            $topics = $counts->get($code, collect())->pluck('items', 'category_key');
            $coverage[$code] = [
                'name' => $language['native'],
                'total' => $topics->sum(),
                'topics' => $topics,
                'titles' => $duplicates[$code] ?? 0,
                'bodies' => $sameText[$code] ?? 0,
                'ads' => $ads[$code] ?? [],
                'check' => $checks->get($code),
                'metrics' => $metrics->get($code),
            ];
        }

        $indexNowReady = $dispatcher->configurationIsValid();
        $delivery = DB::table('moderation_outbox AS o')
            ->leftJoin('indexnow_deliveries AS d', 'd.moderation_outbox_id', '=', 'o.id')
            ->whereIn('o.event_type', IndexNowDispatcher::EVENT_TYPES)
            ->selectRaw('MAX(d.delivered_at) AS last_delivery, COUNT(d.failed_at) AS failed,
                COUNT(CASE WHEN d.delivered_at IS NULL AND d.failed_at IS NULL THEN 1 END) AS pending,
                COUNT(CASE WHEN d.next_attempt_at IS NOT NULL AND d.attempts > 0 THEN 1 END) AS retrying,
                MIN(CASE WHEN d.delivered_at IS NULL AND d.failed_at IS NULL THEN o.occurred_at END) AS oldest')
            ->first();
        $jobs = JobStatus::snapshot($indexNowReady);
        $categories = $locales->catalog()['categories'];
        $settings = SiteIntegrationSetting::current();
        $adBlock = $tags->settingsBlock($settings);

        return view('moderation.growth', compact(
            'month', 'coverage', 'categories', 'delivery', 'jobs', 'adBlock', 'settings',
        ));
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
