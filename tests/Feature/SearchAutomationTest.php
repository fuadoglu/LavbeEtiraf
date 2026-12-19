<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Support\Analytics\JobStatus;
use App\Support\Search\SearchConsoleClient;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

final class SearchAutomationTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
        $this->travelTo(Carbon::parse('2026-12-17 12:00:00', 'America/Los_Angeles'));
        config(['app.debug' => false, 'app.url' => 'https://example.test',
            'services.search_console.property' => 'sc-domain:example.test',
            'services.search_console.automation' => true,
            'services.search_console.submit_sitemap' => true,
            'services.search_console.client_id' => 'test-client',
            'services.search_console.client_secret' => 'synthetic-secret',
            'services.search_console.refresh_token' => 'synthetic-refresh',
            'services.search_console.inspection_limit' => 2,
        ]);
    }

    private function production(): void
    {
        $this->app->detectEnvironment(fn () => 'production');
    }

    public function test_schedule_is_inert_without_explicit_production_authorization(): void
    {
        $events = collect(app(Schedule::class)->events())->filter(fn ($event) => str_contains($event->command, 'lavbe:search-automation'));
        $this->assertCount(3, $events);
        foreach ($events as $event) {
            $this->assertFalse($event->filtersPass($this->app));
            $this->assertTrue($event->withoutOverlapping);
        }
        $this->artisan('lavbe:search-automation reports')->assertExitCode(2);
        $this->production();
        config(['app.debug' => true]);
        $this->artisan('lavbe:search-automation inspect')->assertExitCode(2);
        config(['app.debug' => false, 'services.search_console.automation' => false]);
        $this->artisan('lavbe:search-automation reports')->assertExitCode(2);
        config(['services.search_console.automation' => true, 'services.search_console.submit_sitemap' => false]);
        $this->artisan('lavbe:search-automation sitemap')->assertExitCode(2);
        $this->assertSame('off', JobStatus::snapshot(true)['search_sitemap']['state']);
        config(['services.search_console.property' => 'sc-domain:another.test']);
        $this->artisan('lavbe:search-automation reports')->assertFailed();
        $this->assertSame('failed', JobStatus::snapshot(true)['search_console']['state']);
        Http::assertNothingSent();
    }

    public function test_submit_once_per_authorized_origin_and_property_with_fresh_access_token(): void
    {
        $this->production();
        Http::fake([
            'oauth2.googleapis.com/token' => Http::response(['access_token' => 'temporary']),
            'www.googleapis.com/*' => Http::response('', 204),
        ]);
        $this->artisan('lavbe:search-automation sitemap')->assertSuccessful();
        $this->artisan('lavbe:search-automation sitemap')->assertSuccessful();
        Http::assertSentCount(2);
        Http::assertSent(fn (Request $request) => $request->isForm() && $request['grant_type'] === 'refresh_token'
            && $request['refresh_token'] === 'synthetic-refresh');
        Http::assertSent(fn (Request $request) => $request->method() === 'PUT'
            && $request->url() === 'https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Aexample.test/sitemaps/https%3A%2F%2Fexample.test%2Fsitemap.xml'
            && $request->hasHeader('Authorization', 'Bearer temporary') && $request->body() === '');
        $this->assertSame('ok', JobStatus::snapshot(true)['search_sitemap']['state']);
        config(['services.search_console.property' => 'https://example.test/']);
        $this->artisan('lavbe:search-automation sitemap')->assertSuccessful();
        $this->assertDatabaseCount('search_sync_state', 2);
        Http::assertSentCount(4);
    }

    public function test_failed_authorization_and_redirect_do_not_mark_submission_complete(): void
    {
        $this->production();
        Http::fakeSequence()->push(['error_description' => 'sensitive'], 400)
            ->push(['access_token' => 'temporary'])->push('', 302, ['Location' => 'https://another.test/'])
            ->push(['access_token' => 'temporary'])->pushStatus(204);
        foreach ([1, 2] as $attempt) {
            $this->artisan('lavbe:search-automation sitemap')->doesntExpectOutputToContain('sensitive')
                ->doesntExpectOutputToContain('temporary')->assertFailed();
            $this->assertDatabaseCount('search_sync_state', 0);
        }
        $this->artisan('lavbe:search-automation sitemap')->assertSuccessful();
        $this->assertDatabaseCount('search_sync_state', 1);
        Http::assertSentCount(5);
    }

    public function test_daily_reports_rotate_all_languages_and_refresh_previous_month_at_rollover(): void
    {
        $this->production();
        Http::fake([
            'oauth2.googleapis.com/token' => Http::response(['access_token' => 'temporary']),
            'www.googleapis.com/*' => fn (Request $request) => Http::response(['rows' => [
                ['impressions' => 111, 'clicks' => 10] + (isset($request['dimensions']) ? ['keys' => ['mex']] : []),
            ]]),
        ]);
        for ($i = 0; $i < 18; $i++) {
            $this->artisan('lavbe:search-automation reports')->assertSuccessful();
        }
        $this->assertDatabaseCount('growth_months', 17);
        $this->assertDatabaseCount('growth_search_countries', 17);
        $this->assertDatabaseHas('growth_search_countries', ['month' => '2026-12', 'locale' => 'es', 'country' => 'MEX']);
        $this->assertSame('ok', JobStatus::snapshot(true)['search_console']['state']);
        Http::assertSentCount(51);
        $this->travelTo(Carbon::parse('2027-01-02 06:00:00', 'America/Los_Angeles'));
        for ($i = 0; $i < 18; $i++) {
            $this->artisan('lavbe:search-automation reports')->assertSuccessful();
        }
        Http::assertSent(fn (Request $request) => ($request['startDate'] ?? null) === '2026-12-01' && $request['endDate'] === '2026-12-31');
        $this->assertDatabaseCount('growth_months', 34);
    }

    public function test_failures_do_not_block_other_locales_or_cause_immediate_retries(): void
    {
        $this->production();
        config(['services.search_console.refresh_token' => '', 'services.search_console.token' => 'test']);
        Http::fakeSequence()->pushStatus(429)->push(['responseAggregationType' => 'byPage']);
        $this->artisan('lavbe:search-automation reports')->assertFailed();
        $this->artisan('lavbe:search-automation reports')->assertSuccessful();
        $this->assertDatabaseHas('search_sync_state', ['task' => 'report:current:en', 'completed_at' => null]);
        $this->assertNotNull(DB::table('search_sync_state')->where('task', 'report:current:de')->value('completed_at'));
        $this->assertSame('failed', JobStatus::snapshot(true)['search_console']['state']);
    }

    public function test_sample_rotates_only_public_urls_and_keeps_monthly_totals_separate(): void
    {
        $this->production();
        config(['services.search_console.refresh_token' => null, 'services.search_console.token' => 'synthetic']);
        Confession::factory()->create(['status' => 'withdrawn']);
        $first = Confession::factory()->create(['locale' => 'pt-BR']);
        Confession::factory()->create(['locale' => 'tr']);
        Confession::factory()->create(['locale' => 'en']);
        Http::fakeSequence()->push(['inspectionResult' => ['indexStatusResult' => ['verdict' => 'PASS']]])
            ->push(['inspectionResult' => ['indexStatusResult' => ['verdict' => 'NEUTRAL']]])
            ->push(['inspectionResult' => ['indexStatusResult' => ['verdict' => 'FAIL']]]);
        for ($i = 0; $i < 3; $i++) {
            $this->artisan('lavbe:search-automation inspect')->assertSuccessful();
        }
        Http::assertSentCount(2);
        Http::assertSent(fn (Request $request) => $request['inspectionUrl'] === 'https://example.test/pt-br/confession/'.$first->public_id);
        $this->assertDatabaseCount('search_url_checks', 2);
        $this->assertDatabaseHas('search_url_checks', ['confession_id' => $first->id, 'indexed' => true]);
        $this->travel(1)->day();
        $this->artisan('lavbe:search-automation inspect')->assertSuccessful();
        $this->artisan('lavbe:search-automation inspect')->assertSuccessful();
        Http::assertSentCount(3);
        $this->assertDatabaseCount('search_url_checks', 3);
        $this->assertDatabaseCount('growth_months', 0);
    }

    public function test_an_unavailable_url_does_not_starve_the_next_story(): void
    {
        $this->production();
        config(['services.search_console.refresh_token' => null, 'services.search_console.token' => 'synthetic']);
        $first = Confession::factory()->create();
        $other = Confession::factory()->create();
        Http::fakeSequence()->pushStatus(503)->push(['inspectionResult' => ['indexStatusResult' => ['verdict' => 'PASS']]]);
        $this->artisan('lavbe:search-automation inspect')->assertFailed();
        $this->travel(5)->minutes();
        $this->artisan('lavbe:search-automation inspect')->assertSuccessful();
        $this->assertDatabaseMissing('search_url_checks', ['confession_id' => $first->id]);
        $this->assertDatabaseHas('search_url_checks', ['confession_id' => $other->id, 'indexed' => true]);
    }

    public function test_failed_checks_consume_budget_and_never_claim_indexing(): void
    {
        $this->production();
        config(['services.search_console.inspection_limit' => 1, 'services.search_console.refresh_token' => null,
            'services.search_console.token' => 'synthetic']);
        Confession::factory()->create();
        Http::fakeSequence()->pushStatus(429);
        $this->artisan('lavbe:search-automation inspect')->assertFailed();
        $this->artisan('lavbe:search-automation inspect')->assertSuccessful();
        Http::assertSentCount(1);
        $this->assertDatabaseHas('search_sync_state', ['site_key' => app(SearchConsoleClient::class)->siteKey(), 'attempts' => 1]);
        $this->assertDatabaseCount('search_url_checks', 0);
        $this->assertSame('failed', JobStatus::snapshot(true)['search_inspect']['state']);
    }
}
