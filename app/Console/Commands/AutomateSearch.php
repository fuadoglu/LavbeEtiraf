<?php

namespace App\Console\Commands;

use App\Models\Confession;
use App\Support\Analytics\JobStatus;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Search\DiscoverReport;
use App\Support\Search\InspectionBudget;
use App\Support\Search\InspectionWindows;
use App\Support\Search\SearchConsoleClient;
use App\Support\Search\SearchInsights;
use Illuminate\Console\Command;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use Throwable;

final class AutomateSearch extends Command
{
    protected $signature = 'lavbe:search-automation {task : sitemap, reports, discover or inspect}';

    protected $description = 'Run one bounded Search Console work unit on an authorized production site.';

    public function handle(SearchConsoleClient $client, LocaleRegistry $languages): int
    {
        $job = match ($this->argument('task')) {
            'reports' => 'search_console',
            'discover' => 'search_discover',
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
                'search_discover' => app(DiscoverReport::class)->sync(),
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
                '--topics' => (bool) config('seo.topic_demand_enabled'),
                '--daily' => (bool) config('services.search_console.daily'),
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
        $site = $client->siteKey();
        $remaining = InspectionBudget::remaining($site);
        if (! $remaining) {
            return null;
        }
        $batch = min($remaining, (int) ceil(InspectionBudget::limit() / 288));
        // A single unreadable URL must not consume every subsequent inspection slot.
        $deferKey = 'search-inspection-deferred:'.$site;
        $waiting = array_filter(Cache::get($deferKey, []), fn ($until) => $until > now()->timestamp);
        $base = Confession::query()->public()
            ->whereNotIn('confessions.id', array_keys($waiting))
            ->leftJoin('search_url_checks as checks', function ($join) use ($site): void {
                $join->on('checks.confession_id', '=', 'confessions.id')
                    ->on('checks.visibility_version', '=', 'confessions.visibility_version')
                    ->where('checks.site_key', $site);
            });
        $columns = ['confessions.id', 'confessions.visibility_version'];
        $items = collect();
        $slots = InspectionBudget::slots($site);
        $codes = array_column($languages->all(), 'code');
        $date = 'COALESCE(confessions.public_updated_at,confessions.published_at)';
        foreach ($slots as $hours => $used) {
            $deadline = now()->subHours($hours);
            $start = $deadline->copy()->addHours(InspectionWindows::grace($hours));
            $turn = (now('America/Los_Angeles')->dayOfYear + $used) % count($codes);
            $order = array_merge(array_slice($codes, $turn), array_slice($codes, 0, $turn));
            $rank = 'CASE confessions.locale '.implode(' ', array_map(fn ($i) => 'WHEN ? THEN '.$i, array_keys($order))).' ELSE 99 END';
            $opening = $hours - InspectionWindows::grace($hours);
            $opensAt = DB::connection()->getDriverName() === 'sqlite' ? "datetime($date, '+$opening hours')" : "DATE_ADD($date, INTERVAL $opening HOUR)";
            $window = (clone $base)->whereNull('checks.first_pass_seconds')
                ->whereRaw($date.' BETWEEN ? AND ?', [$deadline, $start])
                ->where(fn ($q) => $q->whereNull('checks.checked_at')->orWhereRaw('checks.checked_at < '.$opensAt))
                ->whereNotIn('confessions.id', $items->pluck('id'))
                ->orderByRaw($rank, $order)->orderByRaw($date)->orderBy('confessions.id')
                ->limit(1)->first($columns);
            if ($window) {
                $window->sample_window = $hours;
                $items->push($window);
            }
            if ($items->count() >= $batch) {
                break;
            }
        }
        $protected = array_sum(array_map(fn ($n) => InspectionBudget::share() - $n, $slots));
        $spare = min($batch - $items->count(), max(0, $remaining - $protected));
        if ($spare > 0) {
            $period = max(1, (int) config('seo.inspection_refresh_days'));
            $items = $items->concat((clone $base)->whereNotIn('confessions.id', $items->pluck('id'))
                ->where(fn ($query) => $query->whereNull('checks.checked_at')->orWhere('checks.checked_at', '<', now()->subDays($period)))
                ->orderBy('checks.checked_at')->orderBy('confessions.id')->limit($spare)->get($columns));
        }
        if ($items->isEmpty()) {
            return $waiting ? null : true;
        }

        try {
            $token = $client->accessToken();
        } catch (Throwable $error) {
            InspectionBudget::outcome($site, 'failed');
            throw $error;
        }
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
            if (! InspectionBudget::reserve($site, $item->sample_window ?? null)) {
                continue;
            }
            try {
                $result = $client->inspect($url, $token);
            } catch (Throwable $error) {
                if ($error instanceof ConnectionException) {
                    InspectionBudget::outcome($site, 'failed');
                }
                $waiting[$item->id] = now()->addHour()->timestamp;
                Cache::put($deferKey, $waiting, now()->addHour());
                throw $error;
            }
            SearchInsights::record($site, [$item->id => [$item->visibility_version, $result, now()]]);
        }

        return true;
    }
}
