<?php

namespace App\Support\Analytics;

use App\Support\Automation\Engine;
use App\Support\Search\SearchConsoleClient;
use Illuminate\Console\Scheduling\Event;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

final class JobStatus
{
    public static function track(string $name, Event $task): void
    {
        $task->onSuccess(fn () => self::record($name, true))
            ->onFailure(fn () => self::record($name, false));
    }

    public static function record(string $name, bool $success): void
    {
        $values = $success
            ? ['succeeded_at' => now(), 'failed_at' => null]
            : ['failed_at' => now()];
        DB::table('scheduled_job_statuses')->upsert([['job' => $name] + $values], ['job'], array_keys($values));
    }

    public static function snapshot(bool $indexNowReady): array
    {
        $records = DB::table('scheduled_job_statuses')->get()->keyBy('job');
        $automation = Engine::ready() ? Engine::controls() : null;
        $jobs = [];
        foreach (config('growth.job_tolerance_minutes') as $name => $minutes) {
            $record = $records->get($name);
            $lastSuccess = $record?->succeeded_at;
            $jobs[$name] = [
                'last' => $lastSuccess,
                'state' => match (true) {
                    $name === 'ai_generation' && ! $automation?->generate,
                    $name === 'ai_review' && (! $automation?->review || ! Engine::reviewDisclosed()),
                    $name === 'adsense' && ! config('adsense.enabled'),
                    $name === 'costs' && ! config('operations.costs_enabled'),
                    str_starts_with($name, 'search_') && ! SearchConsoleClient::enabled($name),
                    $name === 'indexnow' && ! $indexNowReady,
                    $name === 'retention' && ! config('retention.scheduled') => 'off',
                    $record?->failed_at !== null => 'failed',
                    $lastSuccess === null => 'unknown',
                    Carbon::parse($lastSuccess)->lt(now()->subMinutes($minutes)) => 'late',
                    default => 'ok',
                },
            ];
        }

        return $jobs;
    }
}
