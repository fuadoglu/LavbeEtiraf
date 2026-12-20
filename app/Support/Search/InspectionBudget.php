<?php

namespace App\Support\Search;

use Illuminate\Support\Facades\DB;

final class InspectionBudget
{
    public static function limit(): int
    {
        return min(2000, max(0, (int) config('services.search_console.inspection_limit')));
    }

    public static function day(): string
    {
        return now('America/Los_Angeles')->toDateString();
    }

    public static function remaining(string $site): int
    {
        $used = DB::table('search_sync_state')->where(['site_key' => $site, 'task' => 'inspect', 'work_day' => self::day()])->first(['attempts', 'last_issue']);

        return $used?->last_issue === 'quota' ? 0 : max(0, self::limit() - (int) $used?->attempts);
    }

    // The shared row is the serialization point for cron, retries and manual commands.
    // Never hold the lock during a network request. Reservation survives transport errors.
    public static function reserve(string $site, ?int $window = null): bool
    {
        return DB::transaction(function () use ($site, $window) {
            $key = ['site_key' => $site, 'task' => 'inspect'];
            DB::table('search_sync_state')->insertOrIgnore($key);
            $state = DB::table('search_sync_state')->where($key)->lockForUpdate()->first();
            $today = self::day();
            $used = $state->work_day === $today ? (int) $state->attempts : 0;
            if ($used >= self::limit() || ($state->work_day === $today && $state->last_issue === 'quota')) {
                return false;
            }
            if ($window !== null) {
                $bucket = ['site_key' => $site, 'task' => 'sample:'.$window];
                $n = (int) DB::table('search_sync_state')->where($bucket)->where('work_day', $today)->value('attempts');
                if ($n >= self::share()) {
                    return false;
                }
                DB::table('search_sync_state')->updateOrInsert($bucket, ['work_day' => $today, 'attempts' => $n + 1, 'attempted_at' => now()]);
            }
            DB::table('search_sync_state')->where($key)->update(['last_issue' => $state->work_day === $today ? $state->last_issue : null, 'work_day' => $today, 'attempts' => $used + 1, 'attempted_at' => now()]);

            return true;
        }, (int) config('database.transaction_retries'));
    }

    public static function share(): int
    {
        return intdiv(self::limit() * 9, 10 * count(InspectionWindows::hours()));
    }

    public static function outcome(string $site, ?string $issue, ?string $day = null): void
    {
        $values = ['last_issue' => $issue];
        if ($issue === null) {
            $values['completed_at'] = now();
        }
        $query = DB::table('search_sync_state')->where(['site_key' => $site, 'task' => 'inspect']);
        // A slow response can finish after a different worker has opened the
        // next provider day. Only amend the row for the original reservation.
        if ($day !== null) {
            $query->where('work_day', $day);
        }
        if ($issue !== 'quota') {
            $query->where(fn ($q) => $q->whereNull('last_issue')->orWhere('last_issue', '!=', 'quota')->orWhere('work_day', '!=', self::day()));
        }
        $query->update($values);
    }

    public static function status(SearchConsoleClient $client): array
    {
        $site = $client->siteKey();
        $state = DB::table('search_sync_state')->where(['site_key' => $site, 'task' => 'inspect'])->first();
        $left = self::remaining($site);
        $ready = $client->configured();
        $last = $state?->completed_at;
        $code = match (true) {
            ! config('services.search_console.automation') || self::limit() === 0 => 'off',
            ! $ready => 'unconfigured',
            $state?->last_issue === 'denied' => 'denied',
            $left === 0 || ($state?->work_day === self::day() && $state?->last_issue === 'quota') => 'quota',
            $state?->last_issue === 'failed' => 'failed',
            ! $last => 'unknown',
            $last < now()->subMinutes((int) config('growth.job_tolerance_minutes.search_inspect'))->toDateTimeString() => 'late',
            default => 'ok',
        };

        return ['code' => $code, 'last' => $last, 'remaining' => $ready && $code !== 'off' ? $left : null];
    }

    public static function slots(string $site): array
    {
        $used = DB::table('search_sync_state')->where('site_key', $site)->where('work_day', self::day())
            ->where('task', 'like', 'sample:%')->pluck('attempts', 'task');
        $result = [];
        foreach (InspectionWindows::hours() as $h) {
            $n = (int) ($used['sample:'.$h] ?? 0);
            if ($n < self::share()) {
                $result[$h] = $n;
            }
        }
        asort($result);

        return $result;
    }
}
