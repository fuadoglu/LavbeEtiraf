<?php

namespace App\Support\Automation;

use App\Models\Confession;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

final class Budget
{
    public const MICROCENTS = 1_000_000;

    // Keep the original reservation for audit. Aggregate in microcents BEFORE rounding.
    // Unconfirmed calls retain the hold, including malformed or absent usage reports.
    public const CHARGE = "CASE WHEN u.status = 'completed' AND u.input_tokens > 0 AND u.output_tokens > 0
        AND u.estimated_microcents > 0 THEN u.estimated_microcents
        WHEN u.estimated_microcents > u.reserved_cents * 1000000 THEN u.estimated_microcents
        ELSE u.reserved_cents * 1000000 END";

    public static function committed(Builder $query): int
    {
        return (int) $query->selectRaw('SUM('.self::CHARGE.') AS total')->value('total');
    }

    public static function cents(int $microcents): int
    {
        return intdiv($microcents + self::MICROCENTS - 1, self::MICROCENTS);
    }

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
        $total = self::committed(self::usage($month));
        $reserved = self::cents($total);
        $threshold = 0;
        foreach ([100, 80, 50] as $level) {
            if ($cap > 0 && $total * 100 >= $level * $cap * self::MICROCENTS) {
                $threshold = $level;
                break;
            }
        }

        return compact('month', 'cap', 'reserved', 'threshold');
    }

    public static function estimate(array $usage, array $profile): ?int
    {
        if (! isset($usage['input_tokens'], $usage['output_tokens'])) {
            return null;
        }

        $cost = $usage['input_tokens'] * $profile['input']
            + $usage['output_tokens'] * $profile['output'];

        return is_int($cost) && $cost >= 0 ? $cost : null;
    }

    /** Group only aggregate counters. A missing token report makes the whole affected estimate unknown. */
    public static function report(string $month): Collection
    {
        // Current visibility changes the denominator only. Retain every historical charge.
        $visible = self::usage($month)
            ->join('ai_production_tasks as t', 'u.production_task_id', '=', 't.id')
            ->joinSub(Confession::public()->where('origin', 'ai')->select('id', 'locale'), 'story', 'story.id', '=', 't.published_id')
            ->where('u.kind', 'confession')->where('u.purpose', 'generate')
            ->where('t.kind', 'confession')->where('t.status', 'published')
            ->whereColumn('story.locale', 'u.locale')->whereColumn('t.locale', 'u.locale')
            ->groupBy('u.locale')->selectRaw('u.locale, COUNT(DISTINCT story.id) AS stories')
            ->pluck('stories', 'u.locale');

        $rows = self::usage($month)
            ->leftJoin('ai_production_tasks as t', 'u.production_task_id', '=', 't.id')
            ->select(['u.locale', 'u.kind', 'u.purpose', 'u.status', 't.status as outcome', 't.editor_assessment'])
            ->selectRaw('COUNT(*) AS calls, AVG(u.elapsed_ms) AS duration, SUM(u.reserved_cents) AS reserved, SUM('.self::CHARGE.') AS committed,
                CASE WHEN COUNT(*) = COUNT(u.estimated_microcents) THEN SUM(u.estimated_microcents) END AS estimate')
            ->groupBy('u.locale', 'u.kind', 'u.purpose', 'u.status', 't.status', 't.editor_assessment')
            ->orderBy('u.locale')->orderBy('u.kind')->orderBy('u.purpose')->orderBy('u.status')->orderBy('t.status')->orderBy('t.editor_assessment')
            ->get();

        return $rows->groupBy('locale')->map(function (Collection $rows, string $locale) use ($visible): array {
            // Include failed attempts and quality checks in the cost of producing a story.
            $stories = $rows->where('kind', 'confession')->whereIn('purpose', ['generate', 'quality']);
            $published = (int) $visible->get($locale, 0);
            $unit = $published && $stories->whereNull('estimate')->isEmpty()
                ? $stories->sum('estimate') / $published : null;

            return [
                'calls' => $rows->sum('calls'),
                'reserved' => $rows->sum('reserved'),
                'committed' => $rows->sum('committed'),
                'estimate' => $rows->whereNull('estimate')->isEmpty() ? $rows->sum('estimate') : null,
                'published' => $published,
                'story_calls' => $stories->sum('calls'),
                'story_cost' => $stories->whereNull('estimate')->isEmpty() ? $stories->sum('estimate') : null,
                'unit' => $unit,
                'rows' => $rows,
            ];
        });
    }

    /** Count production tasks independently of API calls. One task may have two calls or none. */
    public static function outcomes(string $month): Collection
    {
        $start = new \DateTimeImmutable($month.'-01');
        $flags = self::usage($month)->where('u.purpose', 'quality')->where('u.quality_flagged', true)
            ->select('u.production_task_id')->distinct();

        return DB::table('ai_production_tasks as t')
            ->where('t.day', '>=', $start->format('Y-m-d'))->where('t.day', '<', $start->modify('+1 month')->format('Y-m-d'))
            ->leftJoinSub($flags, 'flags', 'flags.production_task_id', '=', 't.id')
            ->selectRaw("t.locale,t.kind,COUNT(*) AS attempts,COUNT(flags.production_task_id) AS flagged,
                SUM(CASE WHEN t.status = 'published' THEN 1 ELSE 0 END) AS published,
                SUM(CASE WHEN t.status = 'skipped' AND t.editor_assessment IS NOT NULL THEN 1 ELSE 0 END) AS rejected,
                SUM(CASE WHEN t.status = 'skipped' AND t.editor_assessment IS NULL THEN 1 ELSE 0 END) AS skipped,
                SUM(CASE WHEN t.status IN ('reserved','draft') THEN 1 ELSE 0 END) AS unfinished,
                SUM(CASE WHEN t.status = 'expired' THEN 1 ELSE 0 END) AS expired,
                SUM(CASE WHEN t.status = 'failed' THEN 1 ELSE 0 END) AS failed,
                SUM(CASE WHEN t.status = 'withdrawn' THEN 1 ELSE 0 END) AS withdrawn")
            ->groupBy('t.locale', 't.kind')->orderBy('t.locale')->orderBy('t.kind')->get();
    }

    /** Recalculate the weighted unit cost across locales including unsuccessful languages. */
    public static function unitCost(Collection $report): ?float
    {
        $stories = $report->where('story_calls', '>', 0);
        $published = $stories->sum('published');

        return $published && $stories->whereNull('story_cost')->isEmpty()
            ? $stories->sum('story_cost') / $published : null;
    }
}
