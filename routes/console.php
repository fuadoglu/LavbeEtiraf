<?php

use App\Support\Analytics\JobStatus;
use App\Support\Automation\Engine;
use App\Support\Search\IndexNowDispatcher;
use App\Support\Search\SearchConsoleClient;
use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Schedule::call(fn () => JobStatus::record('heartbeat', true))->name('lavbe:heartbeat')->everyMinute();
JobStatus::track('indexnow', Schedule::command('lavbe:indexnow')->everyMinute()
    ->when(fn (): bool => app(IndexNowDispatcher::class)->configurationIsValid())->withoutOverlapping());
Schedule::command('lavbe:search-automation sitemap')->hourlyAt(2)
    ->when(fn (): bool => SearchConsoleClient::enabled('search_sitemap'))->withoutOverlapping(10);
Schedule::command('lavbe:search-automation reports')->everyFiveMinutes()
    ->when(fn (): bool => SearchConsoleClient::enabled('search_console'))->withoutOverlapping(10);
Schedule::command('lavbe:search-automation discover')->hourlyAt(17)
    ->when(fn (): bool => SearchConsoleClient::enabled('search_discover'))->withoutOverlapping(10);
Schedule::command('lavbe:search-automation inspect')->cron('3-59/5 * * * *')
    ->when(fn (): bool => SearchConsoleClient::enabled('search_inspect'))->withoutOverlapping(10);

JobStatus::track('cache', Schedule::command('lavbe:prune-expired-cache')->daily()->withoutOverlapping());
JobStatus::track('readers', Schedule::command('lavbe:prune-confession-readers')->dailyAt(config('analytics.unique_read_cleanup_schedule'))->withoutOverlapping());
JobStatus::track('retention', Schedule::command('lavbe:prune-moderation-data --apply')->daily()
    ->when(fn (): bool => (bool) config('retention.scheduled'))->withoutOverlapping());

Artisan::command('lavbe:prune-confession-readers {--batches=}', function (): int {
    $retentionDays = max(1, (int) config('analytics.unique_read_retention_days'));
    $batchSize = max(1, (int) config('analytics.unique_read_cleanup_batch'));
    $batches = min((int) config('analytics.unique_read_cleanup_max_batches_per_run'), max(1, (int) ($this->option('batches') ?: config('analytics.unique_read_cleanup_batches_per_run'))));
    $cutoff = now()->subDays($retentionDays);
    $deleted = 0;

    for ($batch = 0; $batch < $batches; $batch++) {
        $ids = DB::table('confession_readers')->where(function ($query) use ($cutoff): void {
            $query->whereNull('last_seen_at')->orWhere('last_seen_at', '<', $cutoff);
        })->orderBy('id')->limit($batchSize)->pluck('id');

        if ($ids->isEmpty()) {
            break;
        }

        $deleted += DB::table('confession_readers')->whereIn('id', $ids)->where(function ($query) use ($cutoff): void {
            $query->whereNull('last_seen_at')->orWhere('last_seen_at', '<', $cutoff);
        })->delete();

        if ($ids->count() < $batchSize) {
            break;
        }
    }

    $this->info("Pruned {$deleted} expired reader records.");

    return self::SUCCESS;
})->purpose('Remove expired per-confession unique-reader hashes in bounded batches');

Schedule::command('lavbe:monitor --notify')->everyFiveMinutes()
    ->when(fn (): bool => app()->isProduction() && ! config('app.debug') && filled(config('operations.alert_to')))
    ->withoutOverlapping(5);

JobStatus::track('ai_review', Schedule::command('lavbe:review')->everyMinute()
    ->when(fn (): bool => Engine::ready() && Engine::reviewDisclosed() && Engine::controls()->review)
    ->withoutOverlapping(5));
JobStatus::track('ai_generation', Schedule::command('lavbe:produce')->everyFifteenMinutes()
    ->when(fn (): bool => Engine::ready() && Engine::controls()->generate)
    ->withoutOverlapping(10));

// Expire encrypted drafts even after all outbound services have been turned off.
Schedule::command('lavbe:produce --limit=0')->dailyAt('00:05')
    ->timezone(config('automation.production.timezone'))
    ->when(fn (): bool => DB::table('ai_production_tasks')->whereIn('status', ['draft', 'reserved'])->exists())
    ->withoutOverlapping(10);

JobStatus::track('calendar', Schedule::command('lavbe:publish-scheduled')->everyMinute()
    ->when(fn (): bool => app()->isProduction() && ! config('app.debug')
        && DB::table('editorial_calendar')->where('status', 'scheduled')->where('publish_at', '<=', now())->exists())
    ->withoutOverlapping(5));
