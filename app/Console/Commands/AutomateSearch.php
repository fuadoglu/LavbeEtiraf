<?php

namespace App\Console\Commands;

use App\Models\Confession;
use App\Support\Analytics\JobStatus;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Search\SearchConsoleClient;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use Throwable;

final class AutomateSearch extends Command
{
    protected $signature = 'lavbe:search-automation {task : sitemap, reports or inspect}';

    protected $description = 'Run one bounded Search Console work unit on an authorized production site.';

    public function handle(SearchConsoleClient $client, LocaleRegistry $languages): int
    {
        $job = match ($this->argument('task')) {
            'reports' => 'search_console',
            'inspect' => 'search_inspect',
            'sitemap' => 'search_sitemap',
            default => null,
        };

        if (! $job || ! SearchConsoleClient::enabled($job)) {
            $this->warn('Search automation is disabled for this task or environment.');

            return self::INVALID;
        }

        $lock = Cache::lock('search-automation:'.$client->siteKey().':'.$job, 300);
        if (! $lock->get()) {
            return self::SUCCESS;
        }

        try {
            if (! $client->configured()) {
                throw new RuntimeException;
            }
            $result = match ($job) {
                'search_sitemap' => $this->submit($client),
                'search_inspect' => $this->inspect($client, $languages),
                'search_console' => $this->reports($client, $languages),
            };
            if ($result !== null) {
                JobStatus::record($job, $result);
            }

            return $result === false ? self::FAILURE : self::SUCCESS;
        } catch (Throwable) {
            // Transport exceptions can include private headers, URLs or response bodies.
            JobStatus::record($job, false);
            $this->error('Search task failed. Check credentials, property, permissions and quota.');

            return self::FAILURE;
        } finally {
            $lock->release();
        }
    }

    private function submit(SearchConsoleClient $client): bool
    {
        $key = ['site_key' => $client->siteKey(), 'task' => 'sitemap'];
        if (! DB::table('search_sync_state')->where($key)->whereNotNull('completed_at')->exists()) {
            $client->submitSitemap();
            DB::table('search_sync_state')->updateOrInsert($key, ['completed_at' => now()]);
        }

        return true;
    }

    // Refresh one language per tick. Final data may arrive after a month boundary.
    private function reports(SearchConsoleClient $client, LocaleRegistry $languages): ?bool
    {
        $today = now('America/Los_Angeles');
        $date = $today->toDateString();
        $site = $client->siteKey();
        $states = DB::table('search_sync_state')->where('site_key', $site)
            ->where('work_day', $date)->where('task', 'like', 'report:%')->get()->keyBy('task');
        $months = ['current' => $today->format('Y-m')];
        if ($today->day <= 7) {
            $months['previous'] = $today->copy()->subMonthNoOverflow()->format('Y-m');
        }

        $pending = [];
        foreach ($months as $period => $month) {
            foreach ($languages->all() as $language) {
                $locale = $language['code'];
                $task = 'report:'.$period.':'.$locale;
                $state = $states->get($task);
                if (! $state?->completed_at) {
                    $pending[$task] = [$locale, $month, $state];
                }
            }
        }
        if (! $pending) {
            // Preserve the actual completion time through idle ticks.
            return null;
        }
        foreach ($pending as $task => [$locale, $month, $state]) {
            if ($state?->attempted_at && $state->attempted_at > now()->subHour()->toDateTimeString()) {
                continue;
            }
            $key = ['site_key' => $site, 'task' => $task];
            DB::table('search_sync_state')->updateOrInsert($key, [
                'work_day' => $date, 'attempted_at' => now(), 'completed_at' => null,
            ]);
            $status = $this->callSilent('lavbe:search-console', [
                'month' => $month, '--locale' => $locale, '--countries' => true,
            ]);
            if ($status !== self::SUCCESS) {
                return false;
            }
            DB::table('search_sync_state')->where($key)->update(['completed_at' => now()]);

            return count($pending) === 1 ? true : null;
        }

        return null;
    }

    // This is a rolling sample of the current versions, never a full monthly index count.
    private function inspect(SearchConsoleClient $client, LocaleRegistry $languages): ?bool
    {
        $limit = min(2000, (int) config('services.search_console.inspection_limit'));
        $day = now('America/Los_Angeles')->toDateString();
        $site = $client->siteKey();
        $key = ['site_key' => $site, 'task' => 'inspect'];
        $state = DB::table('search_sync_state')->where($key)->first();
        $used = $state?->work_day === $day ? $state->attempts : 0;
        if ($used >= $limit) {
            return null;
        }
        $batch = min($limit - $used, (int) ceil($limit / 288));
        // A single unreadable URL must not consume every subsequent inspection slot.
        $deferKey = 'search-inspection-deferred:'.$site;
        $waiting = array_filter(Cache::get($deferKey, []), fn ($until) => $until > now()->timestamp);
        $items = Confession::query()->public()
            ->whereNotIn('confessions.id', array_keys($waiting))
            ->leftJoin('search_url_checks as checks', function ($join) use ($site): void {
                $join->on('checks.confession_id', '=', 'confessions.id')
                    ->on('checks.visibility_version', '=', 'confessions.visibility_version')
                    ->where('checks.site_key', $site);
            })
            ->where(fn ($query) => $query->whereNull('checks.checked_at')->orWhere('checks.checked_at', '<', now()->subDays(7)))
            ->orderBy('checks.checked_at')->orderBy('confessions.id')
            ->limit($batch)->get(['confessions.id', 'confessions.visibility_version']);
        if ($items->isEmpty()) {
            return $waiting ? null : true;
        }

        $token = $client->accessToken();
        foreach ($items as $item) {
            // A moderator may have removed or replaced this story while earlier calls ran.
            $story = Confession::query()->public()->whereKey($item->id)
                ->where('visibility_version', $item->visibility_version)
                ->first(['locale', 'public_id']);
            if (! $story) {
                continue;
            }
            $url = $client->origin().'/'.$languages->urlSegment($story->locale).'/confession/'.rawurlencode($story->public_id);
            // Reserve before the request. Failed requests also consume quota.
            DB::table('search_sync_state')->updateOrInsert($key, [
                'work_day' => $day, 'attempts' => ++$used, 'attempted_at' => now(),
            ]);
            try {
                $result = $client->inspect($url, $token);
            } catch (Throwable $error) {
                $waiting[$item->id] = now()->addHour()->timestamp;
                Cache::put($deferKey, $waiting, now()->addHour());
                throw $error;
            }
            DB::table('search_url_checks')->updateOrInsert(['confession_id' => $item->id, 'site_key' => $site], [
                'visibility_version' => $item->visibility_version,
                'indexed' => $result === 'PASS', 'checked_at' => now(),
            ]);
        }

        return true;
    }
}
