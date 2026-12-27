<?php

namespace App\Support\Search;

use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use RuntimeException;

final readonly class DiscoverReport
{
    public function __construct(private SearchConsoleClient $client) {}

    private function window(Carbon $time): array
    {
        $today = $time->copy()->setTimezone('America/Los_Angeles')->startOfDay();

        return [$today->toDateString(), $today->copy()->subDays(28)->toDateString(), $today->copy()->subDay()->toDateString()];
    }

    public function sync(): ?bool
    {
        $fetched = now();
        [$today, $from, $to] = $this->window($fetched);
        $key = ['site_key' => $this->client->siteKey(), 'task' => 'discover'];

        // Reserve before OAuth. Failed calls retain the previous snapshot and consume today's turn.
        DB::table('search_sync_state')->insertOrIgnore($key);
        $reserved = DB::table('search_sync_state')->where($key)
            ->where(fn ($q) => $q->whereNull('work_day')->orWhere('work_day', '<', $today))
            ->update(['work_day' => $today, 'attempted_at' => $fetched, 'attempts' => 1, 'last_issue' => 'failed']);
        if (! $reserved) {
            return null;
        }

        $report = $this->client->discoverDays($from, $to);
        $days = [];
        $total = 0;
        foreach ($report as $row) {
            $day = $row->keys[0] ?? null;
            if (! is_string($day) || $row->keys !== [$day] || ! preg_match('/^(\d{4})-(\d{2})-(\d{2})$/D', $day, $match)
                || ! checkdate((int) $match[2], (int) $match[3], (int) $match[1])
                || $day < $from || $day > $to || isset($days[$day])) {
                throw new RuntimeException('Invalid Discover day.');
            }
            $counts = SearchConsoleClient::counts((array) $row);
            $total += $counts['impressions'];
            if ($total > 9_007_199_254_740_991) {
                throw new RuntimeException('Invalid Discover counts.');
            }
            $days[$day] = ['site_key' => $key['site_key'], 'day' => $day, 'fetched_at' => $fetched] + $counts;
        }

        return DB::transaction(function () use ($days, $key, $today, $fetched): ?bool {
            if (! DB::table('search_sync_state')->where($key)->where('work_day', $today)
                ->update(['completed_at' => $fetched, 'last_issue' => null])) {
                return null;
            }
            if ($days) {
                DB::table('growth_discover_daily')->upsert(array_values($days),
                    ['site_key', 'day'], ['clicks', 'impressions', 'fetched_at']);
            }

            return true;
        });
    }

    public function summary(): array
    {
        $site = $this->client->siteKey();
        $sync = DB::table('search_sync_state')->where(['site_key' => $site, 'task' => 'discover'])->first();
        $last = $sync?->completed_at;
        [$snapshot, $from, $to] = $this->window($last ? Carbon::parse($last, 'UTC') : now());
        // Never fill a gap in a new result with a previously fetched day.
        $days = ! $last ? collect() : DB::table('growth_discover_daily')
            ->where(['site_key' => $site, 'fetched_at' => $last])->whereBetween('day', [$from, $to])
            ->orderByDesc('day')->get(['day', 'clicks', 'impressions']);
        $clicks = $days->isEmpty() ? null : $days->sum('clicks');
        $impressions = $days->isEmpty() ? null : $days->sum('impressions');
        $ctr = $impressions ? 100 * $clicks / $impressions : null;
        $status = match (true) {
            ! $sync => 'discover_off',
            $sync->last_issue !== null || ! $last || $snapshot !== now('America/Los_Angeles')->toDateString()
                || ! SearchConsoleClient::enabled('search_discover') || ! $this->client->configured() => 'discover_unavailable',
            $days->isEmpty() => 'discover_empty',
            $days->count() < 28 => 'discover_partial',
            default => null,
        };

        return compact('from', 'to', 'status', 'last', 'days', 'clicks', 'impressions', 'ctr');
    }
}
