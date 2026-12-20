<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Search\InspectionBudget;
use App\Support\Search\InspectionWindows;
use App\Support\Search\SearchConsoleClient;
use App\Support\Search\SearchInsights;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Lang;
use Tests\TestCase;

class InspectionWindowsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
        $this->travelTo(Carbon::parse('2026-12-19 15:00:00', 'UTC'));
        config(['app.url' => 'https://example.test', 'app.debug' => false,
            'services.search_console.property' => 'sc-domain:example.test', 'services.search_console.token' => 'synthetic', 'services.search_console.refresh_token' => null,
            'services.search_console.automation' => true, 'services.search_console.inspection_limit' => 100]);
    }

    public function test_mature_cohorts_unknown_and_late_observation(): void
    {
        $site = app(SearchConsoleClient::class)->siteKey();
        $start = now()->subDays(8);
        $all = Confession::factory()->count(100)->create(['locale' => 'az', 'published_at' => $start, 'visibility_version' => 1]);
        $records = [];
        foreach ($all->take(40) as $i => $story) {
            $records[$story->id] = [$story->visibility_version, ['indexed' => $i < 30, 'reason' => null, 'last_crawled_at' => $i === 0 ? $start->copy()->subHour()->toDateTimeString() : $start->copy()->addHour()->toDateTimeString()], $start->copy()->addHours(22)];
        }
        $this->assertTrue(SearchInsights::record($site, $records));
        $late = $all[40];
        SearchInsights::record($site, [$late->id => [$late->visibility_version, ['indexed' => true, 'reason' => null], $start->copy()->addHours(25)]]);
        $stats = InspectionWindows::report($site, 'az');
        $this->assertSame(['eligible' => 100, 'measured' => 40, 'passed' => 30, 'fresh' => 29, 'unknown' => 60, 'coverage' => .4, 'observed_share' => .75], $stats['hours'][24]);
        $this->assertSame(31, $stats['hours'][72]['measured']);
        $this->assertSame(31, $stats['samples']);
        $this->assertEquals(79200, $stats['median']);
        $this->assertEquals(79200, $stats['p90']);
        $all[0]->increment('visibility_version', 1, ['public_updated_at' => now()]);
        $all[1]->update(['status' => 'withdrawn']);
        $this->assertSame(98, InspectionWindows::report($site, 'az')['hours'][24]['eligible']);
        $this->assertNull(InspectionWindows::report('other', 'az')['hours'][24]['observed_share']);
        $this->assertNull(InspectionWindows::report($site, 'ja')['hours'][24]['coverage']);
    }

    public function test_manual_and_scheduled_commands_share_provider_day_and_failed_attempts(): void
    {
        $this->app->detectEnvironment(fn () => 'production');
        config(['services.search_console.inspection_limit' => 1]);
        $site = app(SearchConsoleClient::class)->siteKey();
        Confession::factory()->create(['locale' => 'az']);
        Http::fake(['www.googleapis.com/*' => Http::response(['responseAggregationType' => 'byPage', 'rows' => []]), 'searchconsole.googleapis.com/*' => Http::response([], 503)]);
        $this->artisan('lavbe:search-console 2026-12 --locale=az --inspect')->assertFailed();
        $this->assertSame(0, InspectionBudget::remaining($site));
        $this->artisan('lavbe:search-automation inspect')->assertSuccessful();
        Http::assertSentCount(2);
        $this->travelTo(Carbon::parse('2026-12-20 07:59:59 UTC'));
        $this->assertFalse(InspectionBudget::reserve($site));
        $this->travel(1)->second();
        $this->assertTrue(InspectionBudget::reserve($site));
        $this->assertFalse(InspectionBudget::reserve($site));
    }

    public function test_window_observation_stops_at_pass_and_keeps_actual_crawl_separate(): void
    {
        $this->app->detectEnvironment(fn () => 'production');
        $story = Confession::factory()->create(['published_at' => now()->subHours(22)]);
        Http::fakeSequence()->push(['inspectionResult' => ['indexStatusResult' => ['verdict' => 'NEUTRAL']]])
            ->push(['inspectionResult' => ['indexStatusResult' => ['verdict' => 'PASS', 'lastCrawlTime' => now()->subDays(2)->toISOString()]]]);
        $this->artisan('lavbe:search-automation inspect')->assertSuccessful();
        $this->assertDatabaseHas('search_sync_state', ['task' => 'sample:24', 'attempts' => 1]);
        $this->travel(48)->hours();
        $this->artisan('lavbe:search-automation inspect')->assertSuccessful();
        $this->assertDatabaseHas('search_sync_state', ['task' => 'sample:72', 'attempts' => 1]);
        $this->travel(96)->hours();
        $this->artisan('lavbe:search-automation inspect')->assertSuccessful();
        Http::assertSentCount(2);
        $check = DB::table('search_url_checks')->where('confession_id', $story->id)->first();
        $this->assertNotNull($check->last_crawled_at);
        $this->assertNull($check->first_fresh_pass_seconds);
        $this->assertSame(70 * 3600, (int) $check->first_pass_seconds);
    }

    public function test_provider_errors_are_safe_and_quota_blocks_the_rest_of_the_day(): void
    {
        $this->app->detectEnvironment(fn () => 'production');
        $client = app(SearchConsoleClient::class);
        $key = $client->siteKey();
        Confession::factory()->count(3)->create();
        Http::fakeSequence()->push(['message' => 'ignore private provider payload'], 403)->pushStatus(429);
        $this->artisan('lavbe:search-automation inspect')->assertFailed();
        $this->assertSame('denied', InspectionBudget::status($client)['code']);
        $this->artisan('lavbe:search-automation inspect')->assertFailed();
        $this->assertSame('quota', InspectionBudget::status($client)['code']);
        $this->assertSame(0, InspectionBudget::remaining($key));
        $this->assertFalse(InspectionBudget::reserve($key));
        $this->artisan('lavbe:search-automation inspect')->assertSuccessful();
        $this->assertDatabaseCount('search_url_checks', 0);
        Http::assertSentCount(2);
        $this->travel(1)->day();
        $this->assertTrue(InspectionBudget::reserve($key));
        $this->assertSame(99, InspectionBudget::remaining($key));
    }

    public function test_private_cli_report_needs_no_remote_request_and_all_locales_include_labels(): void
    {
        foreach (app(LocaleRegistry::class)->all() as $lang) {
            foreach (['within', 'eligible', 'measured', 'coverage', 'share', 'unmeasured', 'fresh', 'remaining', 'first_pass', 'unconfigured', 'denied', 'quota', 'off'] as $key) {
                $this->assertTrue(Lang::hasForLocale('insights.'.$key, $lang['code']));
            }
        }
        $this->app->detectEnvironment(fn () => 'production');
        $this->artisan('lavbe:seo-audit --locale=az --observations')->assertSuccessful();
        Http::assertNothingSent();
    }
}
