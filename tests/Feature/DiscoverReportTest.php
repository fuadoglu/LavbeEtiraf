<?php

namespace Tests\Feature;

use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\User;
use App\Support\Search\DiscoverReport;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

final class DiscoverReportTest extends TestCase
{
    use RefreshDatabase;

    private const TASK = 'lavbe:search-automation discover';

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
        $this->travelTo(Carbon::parse('2027-03-17 06:30:00', 'UTC'));
        $this->app->detectEnvironment(fn () => 'production');
        config(['app.debug' => false, 'app.url' => 'https://example.test',
            'services.search_console.property' => 'https://example.test/',
            'services.search_console.automation' => true, 'services.search_console.daily' => true,
            'services.search_console.refresh_token' => null, 'services.search_console.token' => 'synthetic']);
    }

    public function test_daily_read_is_opt_in_and_rejects_another_property(): void
    {
        Http::fake();
        config(['services.search_console.daily' => false]);
        $this->artisan(self::TASK)->assertExitCode(2);
        config(['services.search_console.daily' => true, 'services.search_console.automation' => false]);
        $this->artisan(self::TASK)->assertExitCode(2);
        config(['services.search_console.automation' => true, 'services.search_console.property' => 'sc-domain:other.test']);
        $this->artisan(self::TASK)->assertFailed();
        Http::assertNothingSent();
        $this->assertDatabaseCount('search_sync_state', 0);
    }

    public function test_report_uses_only_final_pacific_dates_once_per_property_and_never_web_filters_or_position(): void
    {
        Http::fakeSequence()->push(['rows' => [
            ['keys' => ['2027-02-16'], 'clicks' => 2, 'impressions' => 4, 'position' => 999, 'ctr' => 0.33],
            ['keys' => ['2027-03-15'], 'clicks' => 1, 'impressions' => 56, 'page' => 'synthetic-private-url'],
        ]]);
        $this->artisan(self::TASK)->assertSuccessful();
        $this->artisan(self::TASK)->assertSuccessful();
        Http::assertSent(fn (Request $request) => $request->method() === 'POST'
            && $request->url() === 'https://www.googleapis.com/webmasters/v3/sites/https%3A%2F%2Fexample.test%2F/searchAnalytics/query'
            && $request->hasHeader('Authorization', 'Bearer synthetic')
            && $request->data() == ['type' => 'discover', 'dataState' => 'final', 'dimensions' => ['date'],
                'startDate' => '2027-02-16', 'endDate' => '2027-03-15', 'rowLimit' => 28]);
        $this->assertDatabaseCount('growth_search_performance', 0);
        $this->assertDatabaseCount('growth_months', 0);
        $this->assertDatabaseCount('growth_discover_daily', 2);
        $this->assertSame(['site_key', 'day', 'clicks', 'impressions', 'fetched_at'],
            array_keys((array) DB::table('growth_discover_daily')->first()));
        $report = app(DiscoverReport::class)->summary();
        $this->assertSame('discover_partial', $report['status']);
        $this->assertEquals(5, $report['ctr']);
        $this->assertEquals(60, $report['impressions']);

        $this->app->detectEnvironment(fn () => 'testing');
        $user = User::factory()->create();
        ModeratorGrant::query()->create(['user_id' => $user->id, 'role' => 'admin', 'locale' => '*', 'reason' => 'Synthetic Discover test']);
        ModeratorMfa::query()->create(['user_id' => $user->id, 'confirmed_at' => now()]);
        $this->actingAs($user)->withSession($this->verifiedStaffSession($user))
            ->get('/en/moderation/growth?month=2026-01&language=az&country=USA')
            ->assertOk()->assertSee('Google Discover')->assertSee('2027-02-16 – 2027-03-15 PT')
            ->assertSee('2 / 28')->assertSee('5.00%')->assertDontSee('synthetic-private-url')
            ->assertDontSee('growth.');
        Http::assertSentCount(1);
        config(['services.search_console.property' => 'sc-domain:example.test']);
        $this->assertSame('discover_off', app(DiscoverReport::class)->summary()['status']);
    }

    public function test_empty_missing_and_failed_reads_never_relabel_previous_totals_or_invent_zero(): void
    {
        Http::fakeSequence()
            ->push(['rows' => [
                ['keys' => ['2027-03-09'], 'clicks' => 1, 'impressions' => 10],
                ['keys' => ['2027-03-10'], 'clicks' => 5, 'impressions' => 25],
            ]])
            ->push(['error' => 'synthetic-private'], 429)
            ->push(['rows' => [['keys' => ['2027-03-09'], 'clicks' => 0, 'impressions' => 0]]])
            ->push(['rows' => []]);
        $this->artisan(self::TASK)->assertSuccessful();
        $this->travel(1)->hour();
        $this->artisan(self::TASK)->doesntExpectOutputToContain('synthetic-private')->assertFailed();
        $this->artisan(self::TASK)->assertSuccessful();
        Http::assertSentCount(2);
        $failed = app(DiscoverReport::class)->summary();
        $this->assertSame('discover_unavailable', $failed['status']);
        $this->assertEquals(35, $failed['impressions']);
        $this->assertSame('2027-03-15', $failed['to']);
        $this->assertDatabaseMissing('scheduled_job_statuses', ['job' => 'search_console']);
        $this->travel(1)->day();
        $this->artisan(self::TASK)->assertSuccessful();
        $reported = app(DiscoverReport::class)->summary();
        $this->assertSame(0, $reported['impressions']);
        $this->assertNull($reported['ctr']);
        $this->assertCount(1, $reported['days']);
        $this->travel(1)->day();
        $this->artisan(self::TASK)->assertSuccessful();
        $empty = app(DiscoverReport::class)->summary();
        $this->assertSame('discover_empty', $empty['status']);
        $this->assertNull($empty['impressions']);
        $this->assertNull($empty['clicks']);
        $this->assertDatabaseCount('growth_discover_daily', 2);
    }

    public function test_full_window_with_readonly_grant_and_empty_object_on_next_day(): void
    {
        config(['services.search_console.refresh_token' => 'synthetic-refresh',
            'services.search_console.client_id' => 'synthetic-client', 'services.search_console.client_secret' => 'synthetic-secret']);
        $grant = ['access_token' => 'temporary', 'scope' => 'https://www.googleapis.com/auth/webmasters.readonly'];
        $rows = array_map(fn ($i) => [
            'keys' => [now('America/Los_Angeles')->subDays($i)->toDateString()], 'clicks' => 3, 'impressions' => 20,
        ], range(1, 28));
        Http::fakeSequence()->push($grant)->push(['rows' => $rows])->push($grant)->push('{}', 200, ['Content-Type' => 'application/json']);
        $this->artisan(self::TASK)->assertSuccessful();
        $this->artisan(self::TASK)->assertSuccessful();
        Http::assertSentCount(2);
        $report = app(DiscoverReport::class)->summary();
        $this->assertNull($report['status']);
        $this->assertEquals(15, $report['ctr']);
        $this->assertCount(28, $report['days']);
        $this->travel(1)->day();
        $this->artisan(self::TASK)->assertSuccessful();
        $this->assertSame('discover_empty', app(DiscoverReport::class)->summary()['status']);
        $this->assertDatabaseCount('growth_discover_daily', 28);
    }

    #[DataProvider('invalidReports')]
    public function test_bad_report_is_rejected_as_a_whole(mixed $report): void
    {
        Http::fakeSequence()->push($report);
        $this->artisan(self::TASK)->assertFailed();
        $this->assertDatabaseCount('growth_discover_daily', 0);
        $this->assertSame('discover_unavailable', app(DiscoverReport::class)->summary()['status']);
    }

    public static function invalidReports(): iterable
    {
        $row = ['keys' => ['2027-02-20'], 'clicks' => 0, 'impressions' => 1];
        yield 'list' => [[]];
        yield 'wrong rows type' => [['rows' => (object) []]];
        yield 'error with HTTP 200' => [['error' => ['code' => 429]]];
        yield 'null rows' => [['rows' => null]];
        yield 'too many rows' => [['rows' => array_fill(0, 29, $row)]];
        foreach ([
            'duplicate' => $row, 'invalid date' => ['keys' => ['2027-02-29']],
            'extra key' => ['keys' => ['2027-03-11', 'page']], 'future' => ['keys' => ['2027-03-16']],
            'negative' => ['clicks' => -1], 'excess' => ['clicks' => 2], 'fraction' => ['impressions' => 2.5],
            'excess sum' => ['impressions' => 9_007_199_254_740_991],
        ] as $case => $variant) {
            yield $case => [['rows' => [$row, $variant + ['keys' => ['2027-03-11']] + $row]]];
        }
    }
}
