<?php

namespace App\Support\Automation\Production;

use App\Models\Confession;
use App\Support\Search\SearchConsoleClient;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/** Aggregate, completed periods only. Neither ranking nor a busy language creates new slots. */
final class EditorialDemand
{
    private array $languages = [];

    private array $pairs = [];

    private array $traffic;

    private string $month;

    private array $search = [];

    public function __construct(Carbon $today)
    {
        $this->month = $today->copy()->startOfMonth()->subMonth()->format('Y-m');
        $this->traffic = DB::table('public_traffic_months')->where('month', $this->month)
            ->groupBy('locale')->selectRaw('locale, SUM(responses) AS views')->pluck('views', 'locale')->all();
        // Stored intent samples overlap. Never add advice and peers to total impressions.
        if (config('seo.topic_demand_enabled')) {
            $samples = DB::table('growth_search_topics')
                ->where('site_key', app(SearchConsoleClient::class)->siteKey())->where('month', $this->month)
                ->whereIn('intent', ['all', 'advice', 'peers'])
                ->groupBy('locale', 'category_key', 'intent')
                ->selectRaw('locale,category_key,intent,SUM(impressions) AS impressions,SUM(clicks) AS clicks')
                ->get();
            foreach ($samples as $sample) {
                if ($sample->impressions < config('seo.topic_demand_min_impressions')) {
                    continue;
                }
                $key = $sample->locale.'|'.$sample->category_key;
                $this->search[$key][$sample->intent] = (int) $sample->impressions;
                if ($sample->intent === 'all') {
                    $this->search[$key]['clicks'] = (int) $sample->clicks;
                }
            }
        }
        $zone = config('app.timezone');
        $rows = Confession::query()->public()
            ->where('first_published_at', '>=', $today->copy()->subDays(30)->setTimezone($zone))
            ->where('first_published_at', '<', $today->copy()->setTimezone($zone))
            ->groupBy('locale', 'category_key', 'origin')
            ->selectRaw('locale, category_key, origin, COUNT(*) AS total,
                SUM(CASE WHEN first_published_at >= ? THEN 1 ELSE 0 END) AS week',
                [$today->copy()->subDays(7)->setTimezone($zone)])->toBase()->get();
        foreach ($rows as $row) {
            $code = $row->locale;
            $key = $code.'|'.$row->category_key;
            $this->pairs[$key]['coverage'] = ($this->pairs[$key]['coverage'] ?? 0) + (int) $row->total;
            if (! in_array($row->origin, ['guest', 'staff'], true)) {
                continue;
            }
            foreach (['week' => (int) $row->week, 'total' => (int) $row->total] as $metric => $count) {
                $this->languages[$code][$metric] = ($this->languages[$code][$metric] ?? 0) + $count;
                $this->pairs[$key][$metric] = ($this->pairs[$key][$metric] ?? 0) + $count;
            }
        }
    }

    public function signals(string $locale, string $category, bool $rotation): array
    {
        $pair = $this->pairs[$locale.'|'.$category] ?? [];
        $history = $rotation ? ($this->languages[$locale] ?? []) : $pair;
        $views = (int) ($this->traffic[$locale] ?? 0);
        $coverage = $pair['coverage'] ?? 0;
        $gap = max(0, (int) config('seo.category_min_public_items') - $coverage);
        // A logarithmic boost breaks ties without allowing the largest market to take every turn.
        $priority = $gap + min(6, (int) floor(log10(1 + $views)));

        $search = $this->search[$locale.'|'.$category] ?? [];
        if ($gap > 0 && isset($search['all'])) {
            $priority += min(3, (int) floor(log10(1 + $search['all'])));
            $priority += (int) (($search['peers'] ?? 0) > ($search['advice'] ?? 0));
        }

        return ['search' => $search, 'month' => $this->month, 'views' => $views, 'coverage' => $coverage, 'priority' => $priority,
            'week' => $history['week'] ?? 0, 'total' => $history['total'] ?? 0];
    }

    /** 2:1 blend of the last week and month. Stochastic rounding uses the planner's stable daily draw. */
    public static function reduce(int $capacity, array $signals, int $draw): int
    {
        $numerator = 60 * $signals['week'] + 7 * $signals['total'];
        $reduction = intdiv($numerator, 630) + (int) ($draw < $numerator % 630);

        return max(0, $capacity - $reduction);
    }
}
