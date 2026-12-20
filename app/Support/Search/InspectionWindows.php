<?php

namespace App\Support\Search;

use App\Models\Confession;

final class InspectionWindows
{
    public static function hours(): array
    {
        $values = array_unique(array_filter(array_map('intval', (array) config('seo.observation_hours')), fn ($v) => $v >= 1 && $v <= 24 * 365));
        sort($values);

        return $values ?: [24, 72, 168];
    }

    public static function grace(int $hours): int
    {
        return max(1, min($hours, (int) config('seo.observation_grace_hours')));
    }

    // Negative observations count only within the final interval. A late recheck
    // cannot be backdated, and changing a window's width invalidates that sample.
    public static function capture(?object $prior, int $age, bool $pass): array
    {
        $windows = json_decode($prior?->observed_windows ?? '{}', true, flags: JSON_THROW_ON_ERROR);
        if (! $pass) {
            foreach (self::hours() as $hour) {
                if ($age <= 3600 * $hour && $age >= 3600 * ($hour - self::grace($hour))) {
                    $windows[$hour] = $age;
                }
            }
        }

        return $windows;
    }

    public static function report(string $site, string $locale): array
    {
        $windows = [];
        foreach (self::hours() as $h) {
            $windows[$h] = ['eligible' => 0, 'measured' => 0, 'passed' => 0, 'fresh' => 0];
        }
        $durations = [];
        $now = now()->timestamp;
        $stories = Confession::query()->public()->where('confessions.locale', $locale)
            ->leftJoin('search_url_checks as checks', static function ($join) use ($site) {
                $join->on('checks.confession_id', '=', 'confessions.id')
                    ->on('checks.visibility_version', '=', 'confessions.visibility_version')
                    ->where('checks.site_key', $site);
            })->select(['confessions.id', 'published_at', 'public_updated_at', 'checks.first_pass_seconds', 'checks.first_fresh_pass_seconds', 'checks.observed_windows'])
            ->lazyById(500, 'confessions.id', 'id');
        foreach ($stories as $story) {
            $age = $now - ($story->public_updated_at ?? $story->published_at)->timestamp;
            $first = $story->first_pass_seconds;
            if ($first !== null && $first <= $age) {
                $durations[] = (int) $first;
            }
            $negative = json_decode($story->observed_windows ?? '{}', true, flags: JSON_THROW_ON_ERROR);
            foreach ($windows as $hour => &$counts) {
                $end = $hour * 3600;
                if ($age < $end) {
                    continue;
                }
                $counts['eligible']++;
                $pass = $first !== null && $first <= $end;
                $seen = $negative[$hour] ?? null;
                if ($pass || ($seen !== null && $seen >= $end - 3600 * self::grace($hour) && $seen <= $end)) {
                    $counts['measured']++;
                }
                if ($pass) {
                    $counts['passed']++;
                }
                if ($story->first_fresh_pass_seconds !== null && $story->first_fresh_pass_seconds <= $end) {
                    $counts['fresh']++;
                }
            }
            unset($counts);
        }
        foreach ($windows as &$counts) {
            $n = $counts['eligible'];
            $m = $counts['measured'];
            $counts['unknown'] = $n - $m;
            $counts['coverage'] = $n ? $m / $n : null;
            $counts['observed_share'] = $m ? $counts['passed'] / $m : null;
        }
        unset($counts);
        sort($durations, SORT_NUMERIC);
        $n = count($durations);

        return ['hours' => $windows, 'samples' => $n, 'median' => $n ? ($durations[intdiv($n - 1, 2)] + $durations[intdiv($n, 2)]) / 2 : null,
            'p90' => $n ? $durations[(int) ceil(.9 * $n) - 1] : null];
    }
}
