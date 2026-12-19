<?php

namespace App\Support\Automation;

use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

final class Budget
{
    public const MICROCENTS = 1_000_000;

    private static function usage(string $month): Builder
    {
        $start = new \DateTimeImmutable($month.'-01');

        return DB::table('automation_usage as u')->where('u.day', '>=', $start->format('Y-m-d'))
            ->where('u.day', '<', $start->modify('+1 month')->format('Y-m-d'));
    }

    /** @return array{month:string,cap:int,reserved:int,threshold:int} */
    public static function monthly(?string $day = null): array
    {
        $month = substr($day ?? Engine::today(), 0, 7);
        $server = max(0, (int) config('automation.max_monthly_cents'));
        $cap = min($server, (int) (Engine::controls()->monthly_budget ?? $server));
        $reserved = (int) self::usage($month)->sum('u.reserved_cents');
        $threshold = 0;
        foreach ([100, 80, 50] as $level) {
            if ($cap > 0 && $reserved * 100 >= $level * $cap) {
                $threshold = $level;
                break;
            }
        }

        return compact('month', 'cap', 'reserved', 'threshold');
    }

    public static function estimate(array $usage): ?int
    {
        if (! isset($usage['input_tokens'], $usage['output_tokens'])) {
            return null;
        }

        $cost = $usage['input_tokens'] * config('automation.input_cents_per_million')
            + $usage['output_tokens'] * config('automation.output_cents_per_million');

        return is_int($cost) && $cost >= 0 ? $cost : null;
    }

    /** Group only aggregate counters. A missing token report makes the whole affected estimate unknown. */
    public static function report(string $month): Collection
    {
        $rows = self::usage($month)
            ->leftJoin('ai_production_tasks as t', 'u.production_task_id', '=', 't.id')
            ->select(['u.locale', 'u.kind', 'u.purpose', 'u.status', 't.status as outcome', 't.editor_assessment'])
            ->selectRaw('COUNT(*) AS calls, SUM(u.reserved_cents) AS reserved,
                CASE WHEN COUNT(*) = COUNT(u.estimated_microcents) THEN SUM(u.estimated_microcents) END AS estimate')
            ->groupBy('u.locale', 'u.kind', 'u.purpose', 'u.status', 't.status', 't.editor_assessment')
            ->orderBy('u.locale')->orderBy('u.kind')->orderBy('u.purpose')->orderBy('u.status')->orderBy('t.status')->orderBy('t.editor_assessment')
            ->get();

        return $rows->groupBy('locale')->map(function (Collection $rows): array {
            // Include failed attempts and quality checks in the cost of producing a story.
            // Count a published task only at its single generation request, never again at quality.
            $stories = $rows->where('kind', 'confession')->whereIn('purpose', ['generate', 'quality']);
            $published = $stories->where('purpose', 'generate')->where('outcome', 'published')->sum('calls');
            $unit = $published && $stories->whereNull('estimate')->isEmpty()
                ? $stories->sum('estimate') / $published : null;

            return [
                'calls' => $rows->sum('calls'),
                'reserved' => $rows->sum('reserved'),
                'estimate' => $rows->whereNull('estimate')->isEmpty() ? $rows->sum('estimate') : null,
                'published' => $published,
                'unit' => $unit,
                'rows' => $rows,
            ];
        });
    }
}
