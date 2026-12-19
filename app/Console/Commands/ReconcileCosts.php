<?php

namespace App\Console\Commands;

use App\Support\Analytics\JobStatus;
use App\Support\Automation\Budget;
use App\Support\Operations\ReleaseChecks;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Throwable;
use UnexpectedValueException;

final class ReconcileCosts extends Command
{
    protected $signature = 'lavbe:costs {month? : Completed UTC calendar month, YYYY-MM}';

    protected $description = 'Reconcile one completed OpenAI project month with recorded token estimates.';

    public function handle(): int
    {
        // Supply the administrative credential only to the isolated CLI job, never via web config.
        $key = getenv('LAVBE_COSTS_ADMIN_KEY');
        $project = config('operations.cost_project');
        $month = $this->argument('month') ?? now('UTC')->subMonthNoOverflow()->format('Y-m');
        if (! app()->isProduction() || config('app.debug') || ! config('operations.costs_enabled') || ReleaseChecks::hasDemo()
            || ! is_string($key) || trim($key) === '' || ! preg_match('/^proj_[A-Za-z0-9_-]{1,128}$/D', (string) $project)
            || ! preg_match('/^20[0-9]{2}-(0[1-9]|1[0-2])$/D', $month) || $month >= now('UTC')->format('Y-m')) {
            $this->warn('Check the CLI environment, project and completed UTC month.');

            return self::INVALID;
        }
        try {
            $start = Carbon::parse($month.'-01', 'UTC');
            $end = $start->copy()->addMonth();
            $response = Http::acceptJson()->withoutRedirecting()->withToken($key)->connectTimeout(4)->timeout(15)
                ->get('https://api.openai.com/v1/organization/costs', [
                    'start_time' => $start->timestamp, 'end_time' => $end->timestamp, 'bucket_width' => '1d',
                    'limit' => $start->daysInMonth, 'project_ids' => $project, 'group_by' => 'project_id',
                ]);
            $data = $response->json('data');
            if (! $response->ok() || $response->json('object') !== 'page' || $response->json('has_more') !== false
                || $response->json('next_page') !== null || ! is_array($data) || count($data) !== $start->daysInMonth) {
                throw new UnexpectedValueException;
            }
            $sum = 0;
            $seen = [];
            foreach ($data as $day) {
                $time = $day['start_time'] ?? null;
                if (! is_int($time) || $time < $start->timestamp || $time >= $end->timestamp || $time % 86400 !== 0
                    || isset($seen[$time]) || ($day['end_time'] ?? null) !== $time + 86400
                    || ! is_array($day['results'] ?? null) || ! array_is_list($day['results']) || count($day['results']) > 1) {
                    throw new UnexpectedValueException;
                }
                $seen[$time] = true;
                foreach ($day['results'] as $row) {
                    $value = $row['amount']['value'] ?? null;
                    if (($row['project_id'] ?? null) !== $project || ($row['amount']['currency'] ?? null) !== 'usd'
                        || (! is_float($value) && ! is_int($value)) || ! is_finite($value) || abs($value) > 100000000) {
                        throw new UnexpectedValueException;
                    }
                    $sum += (int) round($value * 100 * Budget::MICROCENTS);
                }
            }
            // Do not compare a local-time budget month with provider UTC billing days.
            $estimate = DB::table('automation_usage')->where('created_at', '>=', $start)->where('created_at', '<', $end)
                ->selectRaw('CASE WHEN COUNT(*) = COUNT(estimated_microcents) THEN COALESCE(SUM(estimated_microcents),0) END AS total')->first()->total;
            DB::table('provider_costs')->updateOrInsert(['month' => $month], [
                'project_hash' => hash('sha256', $project), 'reported_microcents' => $sum,
                'estimated_microcents' => $estimate, 'checked_at' => now(),
            ]);
            JobStatus::record('costs', true);
        } catch (Throwable) {
            JobStatus::record('costs', false);
            $this->error('Cost reconciliation failed. Prior results preserved.');

            return self::FAILURE;
        }
        $this->info('Reconciled '.$month.' UTC.');

        return self::SUCCESS;
    }
}
