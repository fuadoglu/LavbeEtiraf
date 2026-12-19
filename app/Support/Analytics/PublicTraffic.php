<?php

namespace App\Support\Analytics;

use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

final class PublicTraffic
{
    public const COOKIE = 'lavbe_traffic_consent';

    public const SURFACES = ['home', 'topic', 'story'];

    public static function enabled(): bool
    {
        return config('external_tags.aggregate_traffic') === true && ExternalTags::permittedEnvironment();
    }

    /** First-party totals only. No reader, URL, referrer, device or story key. */
    public static function record(Request $request, string $surface, bool $slot): void
    {
        if (! self::enabled() || $request->cookie(self::COOKIE) !== 'accepted'
            || ! $request->isMethod('GET') || UniqueReadCounter::isPrefetch($request)
            || ! in_array($surface, self::SURFACES, true)) {
            return;
        }

        DB::table('public_traffic_months')->upsert([[
            'month' => now()->format('Y-m'), 'locale' => app()->getLocale(), 'surface' => $surface,
            'responses' => 1, 'slot_responses' => (int) $slot,
        ]], ['month', 'locale', 'surface'], [
            'responses' => DB::raw('responses + 1'),
            'slot_responses' => DB::raw('slot_responses + '.(int) $slot),
        ]);
    }

    public static function summary(string $month, ?string $locale = null): Collection
    {
        return DB::table('public_traffic_months')->where('month', $month)
            ->when($locale, fn ($q) => $q->where('locale', $locale))
            ->selectRaw('surface, SUM(responses) AS views, SUM(slot_responses) AS slots')
            ->groupBy('surface')->get()->keyBy('surface');
    }
}
