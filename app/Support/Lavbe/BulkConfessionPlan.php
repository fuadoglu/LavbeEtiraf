<?php

namespace App\Support\Lavbe;

final class BulkConfessionPlan
{
    public static function minimum(array $languages, array $categories, array $subtopics = []): int
    {
        $slots = 0;
        foreach ($categories as $category) {
            $slots += max(1, count($subtopics[$category] ?? []));
        }

        return count($languages) * $slots;
    }

    /** Each selected subtopic gets a slot. A category without a selection gets one automatic slot. */
    public static function pairs(array $languages, array $categories, int $count, array $subtopics = []): array
    {
        $minimum = self::minimum($languages, $categories, $subtopics);
        if ($minimum === 0 || $count < $minimum) {
            return [];
        }

        $share = intdiv($count, $minimum);
        $remaining = $count % $minimum;
        $pairs = [];
        foreach ($languages as $language) {
            foreach ($categories as $category) {
                foreach (($subtopics[$category] ?? []) ?: [''] as $key) {
                    $pair = [$language, $category, $share + (count($pairs) < $remaining ? 1 : 0)];
                    if ($subtopics !== []) {
                        $pair[] = $key;
                    }
                    $pairs[] = $pair;
                }
            }
        }

        return $pairs;
    }

    public static function lengthCounts(int $count, array $bands): array
    {
        if ($count <= 3) {
            return match ($count) {
                1 => [0, 1, 0, 0],
                2 => [1, 0, 1, 0],
                3 => [1, 1, 1, 0],
                default => array_fill(0, count($bands), 0),
            };
        }

        $remaining = $count - count($bands);
        $weights = array_column($bands, 2);
        $totalWeight = array_sum($weights);
        $counts = array_map(fn ($weight) => 1 + intdiv($remaining * $weight, $totalWeight), $weights);
        $indices = array_keys($weights);
        usort($indices, fn ($a, $b) => ($remaining * $weights[$b] % $totalWeight) <=> ($remaining * $weights[$a] % $totalWeight) ?: $a <=> $b);
        foreach (array_slice($indices, 0, $count - array_sum($counts)) as $index) {
            $counts[$index]++;
        }

        return $counts;
    }
}
