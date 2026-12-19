<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\SiteIntegrationSetting;
use App\Models\User;
use App\Support\Analytics\AdSenseReport;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

final class AdSenseReportTest extends TestCase
{
    use RefreshDatabase;

    private string|false $previousToken;

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
        $this->previousToken = getenv('LAVBE_ADSENSE_READ_TOKEN');
        putenv('LAVBE_ADSENSE_READ_TOKEN=synthetic-credential');
        $this->travelTo(now('UTC')->setDate(2028, 4, 1)->setTime(2, 0));
        $this->app->instance('env', 'production');
        config(['app.debug' => false, 'adsense.enabled' => true, 'adsense.account' => 'pub-1234567890123456',
            'adsense.channels' => 'en=channel:5,pt-BR=channel:7']);
        SiteIntegrationSetting::current()->update(['adsense_client_id' => 'ca-pub-1234567890123456']);
    }

    protected function tearDown(): void
    {
        putenv('LAVBE_ADSENSE_READ_TOKEN'.($this->previousToken === false ? '' : '='.$this->previousToken));
        parent::tearDown();
    }

    private function payload(): array
    {
        return [
            'startDate' => ['year' => 2028, 'month' => 2, 'day' => 1],
            'endDate' => ['year' => 2028, 'month' => 2, 'day' => 29],
            'headers' => [
                ['name' => 'COUNTRY_CODE', 'type' => 'DIMENSION'],
                ['name' => 'URL_CHANNEL_ID', 'type' => 'DIMENSION'],
                ['name' => 'IMPRESSIONS', 'type' => 'METRIC_TALLY'],
                ['name' => 'ESTIMATED_EARNINGS', 'type' => 'METRIC_CURRENCY', 'currencyCode' => 'USD'],
            ],
            'totalMatchedRows' => '3',
            'rows' => array_map(fn ($row) => ['cells' => array_map(fn ($value) => ['value' => $value], $row)], [
                ['US', 'channel:5', '215', '10.321001'],
                ['BR', 'channel:7', '4', '0.6'],
                ['BR', 'channel:5', '0', '0'],
            ]),
        ];
    }

    public function test_previous_complete_pacific_month_only_and_country_language_aggregates(): void
    {
        $data = $this->payload();
        $updated = $data;
        $updated['rows'][0]['cells'][3]['value'] = '1.3';
        Http::fake(['https://adsense.googleapis.com/*' => Http::sequence()->push($data)->push($updated)]);
        $this->artisan('lavbe:adsense-report')->expectsOutput('Imported AdSense estimates for 2028-02.')->assertSuccessful();
        Http::assertSent(function (Request $request) {
            $url = urldecode($request->url());

            return $request->method() === 'GET'
                && str_starts_with($url, 'https://adsense.googleapis.com/v2/accounts/pub-1234567890123456/reports:generate?')
                && $request->hasHeader('Authorization', 'Bearer synthetic-credential')
                && ! str_contains($url, 'synthetic-credential')
                && str_contains($url, 'currencyCode=USD') && str_contains($url, 'reportingTimeZone=GOOGLE_TIME_ZONE')
                && str_contains($url, 'endDate.day=29') && str_contains($url, 'startDate.month=2')
                && str_contains($url, 'filters=URL_CHANNEL_ID==channel:5,URL_CHANNEL_ID==channel:7')
                && str_contains($url, 'dimensions=COUNTRY_CODE&dimensions=URL_CHANNEL_ID&metrics=IMPRESSIONS&metrics=ESTIMATED_EARNINGS');
        });
        $this->assertDatabaseCount('adsense_regions', 3);
        $all = AdSenseReport::summary('2028-02', null, null);
        $this->assertEquals(10921001, $all['total']->micros);
        $this->assertEquals(219, $all['total']->impressions);
        $this->assertEquals('pt-BR', AdSenseReport::summary('2028-02', 'pt-BR', 'BRA')['rows']->first()->locale);
        $this->assertEquals(0, AdSenseReport::summary('2028-02', 'en', 'BRA')['total']->micros);
        $this->assertNull(AdSenseReport::summary('2028-02', 'pt-BR', 'USA')['total']->micros);
        $this->assertNull(AdSenseReport::summary('2028-03', null, null)['total']->impressions);
        $this->artisan('lavbe:adsense-report')->assertSuccessful();
        $this->assertDatabaseCount('adsense_regions', 3);
        $this->assertDatabaseHas('adsense_regions', ['region' => 'US', 'locale' => 'en', 'usd_micros' => 1300000]);
        $this->assertDatabaseHas('scheduled_job_statuses', ['job' => 'adsense', 'failed_at' => null]);
    }

    public function test_incomplete_invalid_and_failed_reports_cannot_replace_the_previous_snapshot(): void
    {
        $data = $this->payload();
        $sequence = Http::sequence()->push($data)->push([], 302, ['Location' => 'https://example.invalid'])
            ->push([], 401)->push([], 429)->push([], 500)->push('invalid')->push(['rows' => [], 'totalMatchedRows' => '0'] + $data);
        $invalid = [
            'warnings' => ['partial'], 'totalMatchedRows' => '4', 'endDate.day' => 28,
            'headers.3.currencyCode' => 'EUR', 'headers.2.name' => 'PAGE_VIEWS', 'headers.2.type' => 'METRIC_RATIO',
            'rows.2.cells.3.value' => '0.0000001', 'rows.2.cells.0.value' => 'BRA', 'rows.2.cells.1.value' => 'unrelated',
            'rows.2.cells.2.value' => '5.3', 'rows.2.cells.3' => [], 'rows.2' => $data['rows'][0],
        ];
        foreach ($invalid as $path => $value) {
            $copy = $data;
            data_set($copy, $path, $value);
            $sequence->push($copy);
        }
        Http::fake(['https://adsense.googleapis.com/*' => $sequence]);
        $this->artisan('lavbe:adsense-report')->assertSuccessful();
        DB::table('adsense_regions')->where('region', 'US')->update(['impressions' => 7]);
        for ($i = 0; $i < 6 + count($invalid); $i++) {
            $this->artisan('lavbe:adsense-report')->doesntExpectOutputToContain('synthetic-credential')->assertExitCode(1);
            $this->assertDatabaseCount('adsense_regions', 3);
            $this->assertDatabaseHas('adsense_regions', ['region' => 'US', 'impressions' => 7]);
        }
        Http::assertSentCount(7 + count($invalid));
        $this->assertNotNull(DB::table('scheduled_job_statuses')->where('job', 'adsense')->value('failed_at'));
    }

    public function test_private_panel_filters_adsense_only_countries_without_credentials_or_extra_requests(): void
    {
        Http::fake(['https://adsense.googleapis.com/*' => Http::response($this->payload())]);
        $this->artisan('lavbe:adsense-report')->assertSuccessful();
        $this->app->instance('env', 'testing');
        $user = User::factory()->create();
        ModeratorGrant::query()->create(['user_id' => $user->id, 'role' => 'admin', 'locale' => '*', 'reason' => 'Synthetic reporting test']);
        ModeratorMfa::query()->create(['user_id' => $user->id, 'confirmed_at' => now()]);
        $this->actingAs($user)->withSession(['moderator.mfa_user_id' => $user->id, 'moderator.mfa_verified_at' => time()]);
        $url = '/en/moderation/growth?month=2028-02';
        $this->get($url)->assertOk()->assertSee('AdSense API')->assertSee('10.921001')
            ->assertSee('value="BRA"', false)->assertDontSee('channel:7')->assertDontSee('synthetic-credential');
        $this->get($url.'&country=BRA&language=pt-BR')->assertOk()
            ->assertSee('0.600000')->assertDontSee('10.321001')->assertDontSee('10.921001');
        Http::assertSentCount(1);
    }

    public function test_unapproved_environments_and_ambiguous_or_unknown_mappings_never_contact_google(): void
    {
        Http::fake();
        $blocked = fn () => $this->artisan('lavbe:adsense-report')->assertExitCode(2);
        $this->app->instance('env', 'staging');
        $blocked();
        $this->app->instance('env', 'production');
        foreach (['adsense.enabled' => false, 'app.debug' => true, 'adsense.account' => 'pub-9999999999999999'] as $key => $value) {
            $original = config($key);
            config([$key => $value]);
            $blocked();
            config([$key => $original]);
        }
        foreach (['', 'en=one,en=two', 'en=one,fr=one', 'pt-br=one', 'en=a&x'] as $mapping) {
            config(['adsense.channels' => $mapping]);
            $blocked();
        }
        config(['adsense.channels' => 'en=one']);
        putenv('LAVBE_ADSENSE_READ_TOKEN');
        $blocked();
        putenv('LAVBE_ADSENSE_READ_TOKEN=synthetic-credential');
        Confession::factory()->create(['submission_key_hash' => hash('sha256', 'lavbe-local-az-demo-v1|family')]);
        $blocked();
        Http::assertNothingSent();
    }
}
