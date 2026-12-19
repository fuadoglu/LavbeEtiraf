<?php

namespace App\Support\Operations;

use App\Support\Analytics\JobStatus;
use App\Support\Automation\Budget;
use App\Support\Search\IndexNowDispatcher;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

final readonly class Monitor
{
    public function __construct(private IndexNowDispatcher $indexNow) {}

    public static function heartbeat(): bool
    {
        return DB::table('scheduled_job_statuses')->where('job', 'heartbeat')
            ->whereBetween('succeeded_at', [now()->subMinutes(config('operations.heartbeat_minutes')), now()])->exists();
    }

    /** All signals are closed-set codes. Never attach a request, URL, message or provider payload. */
    public function signals(): array
    {
        $alerts = [];
        if (Cache::has('operations:http-error')) {
            $alerts[] = 'http_5xx';
        }
        if (! ReleaseChecks::recent('operations.last_backup', 'Y-m-d H:i:s', config('operations.backup_max_hours') * 3600)) {
            $alerts[] = 'backup';
        }
        if (! ReleaseChecks::recent('growth.restore_checked_on', 'Y-m-d', config('operations.restore_max_days') * 86400)) {
            $alerts[] = 'restore';
        }
        $configured = $this->indexNow->configurationIsValid();
        foreach (JobStatus::snapshot($configured) as $key => $info) {
            if (in_array($info['state'], ['failed', 'late', 'unknown'], true)) {
                $alerts[] = $key.'_'.$info['state'];
            }
        }
        if ($configured && $this->indexNow->events()->whereNull('d.delivered_at')
            ->where(fn ($q) => $q->whereNotNull('d.failed_at')->orWhere('o.occurred_at', '<', now()->subMinutes(config('operations.oldest_delivery_minutes'))))->exists()) {
            $alerts[] = 'indexnow_queue';
        }
        foreach (config('moderation.review_hours') as $priority => $hours) {
            if (DB::table('report_groups')->where('status', 'pending')->where('priority', $priority)
                ->whereRaw('COALESCE(review_started_at, first_reported_at) <= ?', [now()->subHours($hours)])->exists()) {
                $alerts[] = 'reports_'.$priority;
            }
        }
        if (DB::table('editorial_calendar')->where('status', 'scheduled')->where('publish_at', '<=', now()->subMinutes(config('operations.heartbeat_minutes')))->exists()
            || DB::table('editorial_calendar')->where('status', 'blocked')->where('updated_at', '>=', now()->subMinutes(config('operations.incident_minutes')))->exists()) {
            $alerts[] = 'calendar';
        }
        if (config('automation.enabled')) {
            $budget = Budget::monthly();
            if ($budget['threshold']) {
                $alerts[] = 'ai_budget_'.$budget['threshold'];
            }
            if (DB::table('automation_usage')->where('status', 'failed')
                ->where('created_at', '>=', now()->subMinutes(config('operations.incident_minutes')))->exists()) {
                $alerts[] = 'ai_failure';
            }
        }

        return $alerts;
    }
}
