<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Search\SearchConsoleClient;
use App\Support\Search\SearchInsights;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

final class SearchInsightsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
        $this->freezeSecond();
        $this->app->detectEnvironment(fn () => 'production');
        config(['app.debug' => false, 'app.url' => 'https://example.test',
            'services.search_console.property' => 'sc-domain:example.test',
            'services.search_console.automation' => true, 'services.search_console.refresh_token' => null,
            'services.search_console.token' => 'synthetic']);
    }

    public function test_demo_data_in_production_blocks_every_search_transport(): void
    {
        Http::fake();
        config(['services.indexnow.key' => 'synthetic-key']);
        Confession::factory()->create(['submission_key_hash' => hash('sha256', 'lavbe-local-az-demo-v2|grief')]);
        $this->artisan('lavbe:search-console '.now('America/Los_Angeles')->format('Y-m').' --locale=az')->assertExitCode(2);
        $this->artisan('lavbe:indexnow')->assertExitCode(2);
        $this->artisan('lavbe:search-automation inspect')->assertFailed();
        $this->artisan('lavbe:seo-audit --locale=az')->assertFailed();
        Http::assertNothingSent();
    }

    public function test_first_observed_pass_survives_later_failure_and_resets_for_replaced_versions(): void
    {
        $story = Confession::factory()->create(['published_at' => now()->subHours(10)]);
        Http::fakeSequence()
            ->push(['inspectionResult' => ['indexStatusResult' => ['verdict' => 'PASS']]])
            ->push(['inspectionResult' => ['indexStatusResult' => ['verdict' => 'FAIL', 'indexingState' => 'BLOCKED_BY_META_TAG',
                'coverageState' => 'Do not store provider messages', 'googleCanonical' => 'https://private.example/']]])
            ->push(['inspectionResult' => ['indexStatusResult' => ['verdict' => 'PASS']]]);
        $this->artisan('lavbe:search-automation inspect')->assertSuccessful();
        $this->assertDatabaseHas('search_url_checks', ['first_pass_seconds' => 36000, 'indexed' => true, 'reason' => null]);
        $this->travel(8)->days();
        $this->artisan('lavbe:search-automation inspect')->assertSuccessful();
        $this->assertDatabaseHas('search_url_checks', ['first_pass_seconds' => 36000, 'indexed' => false, 'reason' => 'noindex']);
        $this->assertStringNotContainsString('provider', json_encode(DB::table('search_url_checks')->first()));
        $report = app(SearchInsights::class)->report('az');
        $this->assertEquals(0, $report['windows'][7]->published);
        $this->assertEquals(1, $report['windows'][28]->published);
        $this->assertEquals(36000, $report['windows'][28]->mean_seconds);
        $this->assertEquals(['noindex' => 1], $report['reasons']->all());
        $story->increment('visibility_version', 1, ['public_updated_at' => now()->subHour()]);
        $this->assertEquals(0, app(SearchInsights::class)->report('az')['windows'][28]->checked);
        $this->artisan('lavbe:search-automation inspect')->assertSuccessful();
        $this->assertDatabaseHas('search_url_checks', ['first_pass_seconds' => 3600, 'indexed' => true]);
        $this->assertDatabaseCount('search_url_checks', 1);
    }

    public function test_manual_report_is_atomic_if_any_target_is_withdrawn_during_inspection(): void
    {
        $items = Confession::factory()->count(2)->create();
        Http::fake([
            'www.googleapis.com/*' => Http::response(['rows' => [['clicks' => 1, 'impressions' => 5]]]),
            'searchconsole.googleapis.com/*' => function () use ($items) {
                $items->first()->update(['status' => 'withdrawn']);

                return Http::response(['inspectionResult' => ['indexStatusResult' => ['verdict' => 'PASS']]]);
            },
        ]);
        $this->artisan('lavbe:search-console '.now('America/Los_Angeles')->format('Y-m').' --locale=az --inspect')->assertFailed();
        $this->assertDatabaseCount('search_url_checks', 0);
        $this->assertDatabaseCount('growth_months', 0);
    }

    public function test_report_distinguishes_unknown_from_zero_and_never_mixes_properties_or_languages(): void
    {
        $insights = app(SearchInsights::class);
        $site = app(SearchConsoleClient::class)->siteKey();
        $items = Confession::factory()->count(3)->create();
        $de = Confession::factory()->create(['locale' => 'de']);
        $result = ['indexed' => false, 'reason' => 'robots'];
        $this->assertTrue(SearchInsights::record($site, [
            $items[0]->id => [$items[0]->refresh()->visibility_version, $result, now()],
            $de->id => [$de->refresh()->visibility_version, $result, now()],
        ]));
        $this->assertTrue(SearchInsights::record(str_repeat('a', 64), [
            $items[1]->id => [$items[1]->refresh()->visibility_version, $result, now()],
        ]));
        $report = $insights->report('az');
        $this->assertEquals(3, $report['windows'][7]->published);
        $this->assertEquals(1, $report['windows'][7]->checked);
        $this->assertEquals(0, $report['windows'][7]->indexed_count);
        $this->assertNull($report['windows'][7]->mean_seconds);
        $this->assertEquals(['robots' => 1], $report['reasons']->all());
        $items[0]->update(['status' => 'withdrawn']);
        $report = $insights->report('az');
        $this->assertNull($report['windows'][7]->indexed_count);
        $this->assertEmpty($report['reasons']);
    }

    public function test_all_catalog_locales_have_the_complete_report_vocabulary(): void
    {
        $expected = array_keys(__('insights', [], 'en'));
        foreach (app(LocaleRegistry::class)->all() as $language) {
            $strings = require lang_path($language['code'].'/insights.php');
            $this->assertSame($expected, array_keys($strings));
            $this->assertStringContainsString(':days', $strings['published']);
        }
    }
}
