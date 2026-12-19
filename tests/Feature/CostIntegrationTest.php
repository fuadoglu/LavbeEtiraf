<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class CostIntegrationTest extends TestCase
{
    use RefreshDatabase;

    public function test_reconciliation_is_cli_only_uses_closed_utc_month_and_preserves_prior_data_on_truncation(): void
    {
        $this->travelTo(now('UTC')->setDate(2026, 4, 15));
        $start = now('UTC')->setDate(2026, 2, 1)->startOfDay();
        $days = [];
        foreach (range(0, 27) as $n) {
            $day = $start->copy()->addDays($n);
            $days[] = ['start_time' => $day->timestamp, 'end_time' => $day->copy()->addDay()->timestamp,
                'results' => $n ? [] : [['project_id' => 'proj_sample', 'amount' => ['value' => 2.5, 'currency' => 'usd']]]];
        }
        Http::preventStrayRequests();
        Http::fake(['api.openai.com/*' => Http::sequence()
            ->push(['object' => 'page', 'has_more' => false, 'data' => $days])
            ->push(['object' => 'page', 'has_more' => true, 'data' => $days])
            ->push(['object' => 'page', 'has_more' => false, 'data' => array_slice($days, 1)])]);
        config(['app.debug' => false, 'operations.costs_enabled' => true, 'operations.cost_project' => 'proj_sample']);
        $previous = getenv('LAVBE_COSTS_ADMIN_KEY');
        putenv('LAVBE_COSTS_ADMIN_KEY=synthetic');
        try {
            $this->artisan('lavbe:costs 2026-02')->assertExitCode(2);
            app()->instance('env', 'production');
            $this->artisan('lavbe:costs 2026-04')->assertExitCode(2);
            Http::assertNothingSent();
            $this->artisan('lavbe:costs 2026-02')->assertSuccessful();
            $this->artisan('lavbe:costs 2026-02')->assertFailed();
            $this->artisan('lavbe:costs 2026-02')->assertFailed();
            $this->assertDatabaseCount('provider_costs', 1);
            $this->assertSame(250000000, (int) DB::table('provider_costs')->value('reported_microcents'));
            Http::assertSent(fn ($request) => $request['project_ids'] === 'proj_sample' && $request['group_by'] === 'project_id');
        } finally {
            putenv($previous === false ? 'LAVBE_COSTS_ADMIN_KEY' : 'LAVBE_COSTS_ADMIN_KEY='.$previous);
        }
    }
}
