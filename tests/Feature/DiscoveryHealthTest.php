<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Support\Analytics\JobStatus;
use App\Support\Lavbe\SubtopicIndex;
use App\Support\Search\DiscoveryHealth;
use App\Support\Search\InspectionBudget;
use App\Support\Search\SearchConsoleClient;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

final class DiscoveryHealthTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
        $this->travelTo(Carbon::parse('2026-12-17 12:00:00', 'America/Los_Angeles'));
        config(['app.url' => 'http://localhost', 'growth.seo_delay_ms' => 0, 'seo.category_min_public_items' => 4,
            'seo.subtopic_min_public_items' => 3, 'services.search_console.daily' => false]);
    }

    private function console(): void
    {
        $this->app->detectEnvironment(fn () => 'production');
        config(['app.debug' => false, 'app.url' => 'https://example.test',
            'services.search_console.property' => 'sc-domain:example.test', 'services.search_console.token' => 'synthetic',
            'services.search_console.automation' => true, 'services.search_console.refresh_token' => null]);
    }

    public function test_matrix_counts_distinct_bodies_across_current_public_versions_only_in_two_grouped_queries(): void
    {
        $health = app(DiscoveryHealth::class);
        $empty = $health->summary();
        $this->assertCount(17 * 12, $empty['categories']);
        $this->assertCount(17 * 72, $empty['subtopics']);
        $this->assertSame(17 * 12 * 4, $empty['category_gap']);
        $this->assertSame(17 * 72 * 3, $empty['subtopic_gap']);
        $this->assertNull($empty['performance']['clicks']);
        $this->assertNull($empty['daily_summary']['incomplete']);
        $this->assertSame([], $empty['daily']);

        $make = static function (string $body, ?string $topic = 'mother'): Confession {
            $item = Confession::factory()->create(['body' => $body]);
            app(SubtopicIndex::class)->override($item->id, $item->public_revision_id, $topic);

            return $item;
        };
        $make('Synthetic body for one story');
        $make('Synthetic body for one story');
        $make('A second synthetic story');
        $make('Unclassified distinct body', null);
        $stale = $make('Assignment belongs to stale edition');
        $new = $stale->revisions()->create(['revision' => 2, 'title' => 'Synthetic', 'body' => 'Updated fixture',
            'status' => 'approved', 'category_key' => 'family']);
        DB::table('confessions')->where('id', $stale->id)->update(['public_revision_id' => $new->id]);
        $make('Unapproved revision')->publicRevision()->update(['status' => 'pending']);
        $make('Wrong category')->publicRevision()->update(['category_key' => 'work']);
        foreach ([['status' => 'hidden'], ['deleted_at' => now()], ['published_at' => now()->addHour()]] as $change) {
            DB::table('confessions')->where('id', $make('Not public '.array_key_first($change))->id)->update($change);
        }
        Confession::factory()->create(['locale' => 'pt-BR']);
        DB::enableQueryLog();
        $all = $health->summary();
        $queries = collect(DB::getQueryLog())->pluck('query');
        DB::disableQueryLog();
        $this->assertCount(2, $queries->filter(fn ($sql) => str_contains($sql, 'confession_subtopics')));
        $this->assertSame(17 * 12 * 4 - 4, $all['category_gap']);
        $only = $health->summary('az', 'family');
        $this->assertCount(1, $only['categories']);
        $this->assertCount(6, $only['subtopics']);
        $this->assertSame(3, $only['categories'][0]['count']);
        $this->assertSame(1, $only['category_gap']);
        $this->assertSame(16, $only['subtopic_gap']);
        $mother = collect($only['subtopics'])->firstWhere('subtopic', 'mother');
        $this->assertSame(2, $mother['count']);
        $this->assertSame('http://localhost/az/topics/family/mother', $mother['url']);
        $this->assertSame('http://localhost/pt-br/topics/family', $health->summary('pt-br', 'family')['categories'][0]['url']);
        $this->assertNull($health->summary('fi', 'family')['categories'][0]['url']);
        Http::assertNothingSent();
    }

    public function test_audit_priorities_and_sample_urls_never_expose_hidden_or_replaced_versions(): void
    {
        [$broken, $gone, $html] = Confession::factory()->count(3)->create();
        $hidden = Confession::factory()->create(['status' => 'hidden']);
        $base = 'http://localhost/az/confession/';
        $map = '<urlset><url><loc>http://localhost/az</loc></url>';
        foreach ([$hidden, $broken, $gone] as $story) {
            $map .= '<url><loc>'.$base.$story->public_id.'</loc></url>';
        }
        Http::fake([
            'http://localhost/sitemap.xml' => Http::response('<sitemapindex><sitemap><loc>http://localhost/sitemap-az-1.xml</loc></sitemap></sitemapindex>'),
            'http://localhost/sitemap-az-1.xml' => Http::response($map.'</urlset>'),
            'http://localhost/az' => Http::response('<html><a href="/az/confession/'.$hidden->public_id.'">fixture</a></html>'),
            $base.$broken->public_id => Http::response('Synthetic failure', 503),
            $base.$gone->public_id => Http::response('Unavailable', 404),
            $base.$html->public_id => Http::response('<html lang="az"><head><meta name="robots" content="noindex"></head><body><div class="confession-body">Test</div></body></html>'),
        ]);
        $this->artisan('lavbe:seo-audit --locale=az')->doesntExpectOutputToContain($hidden->public_id)->assertFailed();
        Http::assertSentCount(6);
        $this->assertDatabaseHas('seo_check_results', ['locale' => 'az', 'privacy' => 1, 'unavailable' => 1,
            'service_error' => 1, 'missing_link' => 3, 'wrong_canonical' => 1, 'not_indexable' => 1]);
        $this->assertStringNotContainsString('http:', DB::table('seo_check_results')->value('samples'));
        $health = app(DiscoveryHealth::class);
        $issues = collect($health->summary('az')['issues'])->keyBy('type');
        $this->assertSame([1, 2, 2, 3, 3, 4, 5, 8, 8], $issues->pluck('priority')->all());
        $this->assertNull($issues['privacy']['url']);
        $this->assertSame($base.$broken->public_id, $issues['service_error']['url']);
        $this->assertSame($base.$html->public_id, $issues['wrong_canonical']['url']);
        $this->assertStringNotContainsString($hidden->public_id, $issues->toJson());
        $broken->increment('visibility_version');
        $html->update(['status' => 'withdrawn']);
        $updated = collect($health->summary('az')['issues'])->keyBy('type');
        $this->assertNull($updated['service_error']['url']);
        $this->assertNull($updated['not_indexable']['url']);
        $this->assertNull($updated['wrong_canonical']['url']);
        config(['app.url' => 'http://localhost:1234']);
        $this->assertNotContains('privacy', array_column($health->summary()['issues'], 'type'));
        Http::assertSentCount(6);
    }

    public function test_measured_site_jobs_and_quota_issues_clear_on_recovery_and_day_change(): void
    {
        $health = app(DiscoveryHealth::class);
        $site = app(SearchConsoleClient::class)->siteKey();
        config(['services.search_console.inspection_limit' => 1]);
        $this->assertTrue(InspectionBudget::reserve($site));
        JobStatus::record('heartbeat', true);
        JobStatus::record('search_console', false); // Disabled here.
        $this->travel(10)->minutes();
        $issues = collect($health->summary()['issues'])->where('priority', '<', 8);
        $this->assertSame(['stalled_job', 'quota'], $issues->pluck('type')->all());
        $this->assertSame(['heartbeat', 'search_inspect'], $issues->pluck('job')->all());
        $this->travel(1)->day();
        JobStatus::record('heartbeat', true);
        $this->assertEmpty(collect($health->summary()['issues'])->where('priority', '<', 8));
        Http::assertNothingSent();
    }

    public function test_daily_and_final_monthly_measurements_remain_distinct_weighted_and_scoped_to_property(): void
    {
        $this->console();
        $final = ['rows' => [['clicks' => 9, 'impressions' => 100, 'position' => 7]]];
        $daily = ['responseAggregationType' => 'byPage', 'metadata' => ['firstIncompleteDate' => '2026-12-14'], 'rows' => [
            ['keys' => ['2026-12-10'], 'clicks' => 3, 'impressions' => 10, 'position' => 2],
            ['keys' => ['2026-12-14'], 'clicks' => 1, 'impressions' => 90, 'position' => 8],
            ['keys' => ['2026-12-17'], 'clicks' => 0, 'impressions' => 0],
        ]];
        Http::fakeSequence()->push($final)->push($daily)
            ->push(['rows' => [['impressions' => 900, 'clicks' => 1, 'position' => 2.0]]])
            ->push($final)->push($daily)
            ->push($final)->push(['rows' => [$daily['rows'][0]]]);
        $command = 'lavbe:search-console 2026-12 --locale=az --daily';
        $this->artisan($command)->assertSuccessful();
        Http::assertSent(fn ($r) => $r['dataState'] === 'all' && $r['dimensions'] === ['date'] && $r['endDate'] === '2026-12-17');
        $this->artisan('lavbe:search-console 2026-12 --locale=de')->assertSuccessful();
        $this->artisan($command)->assertSuccessful();
        Http::assertSentCount(5);
        $this->assertDatabaseCount('growth_search_performance', 5);
        $health = app(DiscoveryHealth::class);
        $data = $health->summary('az');
        $this->assertCount(3, $data['daily']);
        $this->assertSame(9.0, $data['performance']['ctr']);
        $this->assertSame('search_console', $data['performance']['source']);
        $this->assertSame('2026-12', $data['performance']['period']);
        $this->assertFalse($data['performance']['incomplete']);
        $this->assertFalse($data['performance']['limited']);
        $this->assertSame(4.0, $data['daily_summary']['ctr']);
        $this->assertSame(7.4, $data['daily_summary']['position']);
        $this->assertTrue($data['daily_summary']['limited']);
        $this->assertSame(14, $data['daily_summary']['missing_days']);
        $this->assertTrue($data['daily_summary']['incomplete']);
        $this->assertSame([false, true, false], array_column($data['daily'], 'delayed'));
        $this->assertSame([false, true, true], array_column($data['daily'], 'incomplete'));
        $this->assertNull($data['daily'][2]['ctr']);
        $this->assertNull($data['daily'][2]['position']);
        $this->assertNull($health->summary('az', 'family')['performance']['clicks']);
        $this->assertNull($health->summary('az', null, '2026-11')['performance']['position']);
        $all = $health->summary()['performance'];
        $this->assertSame(1.0, $all['ctr']);
        $this->assertSame(2.5, $all['position']);
        $this->assertTrue($all['limited']);
        $this->assertSame(2, $all['reporting_locales']);
        $this->artisan($command)->assertSuccessful();
        $this->assertCount(1, $health->summary('az')['daily']);
        config(['services.search_console.property' => 'https://example.test/']);
        $this->assertNull($health->summary()['performance']['clicks']);
        $this->assertNull($health->summary()['performance']['limited']);
        Http::assertSentCount(7);
    }

    public function test_missing_position_is_unknown_and_no_daily_data_is_fabricated_from_final_rows(): void
    {
        $this->console();
        Http::fakeSequence()->push(['rows' => [['impressions' => 50, 'clicks' => 0]]]);
        $this->artisan('lavbe:search-console 2026-12 --locale=ko')->assertSuccessful();
        Http::assertSentCount(1);
        $health = app(DiscoveryHealth::class);
        $metrics = $health->summary('ko');
        $this->assertSame(0.0, $metrics['performance']['ctr']);
        $this->assertNull($metrics['performance']['position']);
        $this->assertNull($metrics['daily_summary']['impressions']);
        $this->assertNull($metrics['daily_summary']['missing_days']);
        $this->assertNull($health->aggregatePerformance([
            ['impressions' => 10, 'clicks' => 8, 'position' => 12.5],
            ['impressions' => 10, 'clicks' => 2],
        ])['position']);
    }

    public function test_daily_opt_in_works_before_the_first_finalized_day_in_automation(): void
    {
        $this->console();
        config(['services.search_console.daily' => true]);
        Http::fakeSequence()->push(['responseAggregationType' => 'byPage'])->push([
            'metadata' => ['firstIncompleteDate' => '2026-12-17'],
            'rows' => [['keys' => ['2026-12-17'], 'clicks' => 2, 'impressions' => 30, 'position' => 1.5]],
        ]);
        $this->artisan('lavbe:search-automation reports')->assertSuccessful();
        Http::assertSentCount(2);
        $this->assertDatabaseCount('growth_months', 0);
        $this->assertDatabaseHas('growth_search_performance', ['period' => '2026-12-17', 'incomplete' => true]);
    }

    public static function invalidDaily(): array
    {
        $sample = ['keys' => ['2026-12-01'], 'clicks' => 1, 'impressions' => 2];

        return [
            'duplicate' => [['rows' => [$sample, $sample]]],
            'future' => [['rows' => [array_replace($sample, ['keys' => ['2026-12-18']])]]],
            'wrong month' => [['rows' => [array_replace($sample, ['keys' => ['2026-11-30']])]]],
            'bad position' => [['rows' => [$sample + ['position' => -10]]]],
            'wrong grouping' => [['responseAggregationType' => 'byProperty', 'rows' => [$sample]]],
            'malformed metadata' => [['rows' => [$sample], 'metadata' => ['firstIncompleteDate' => '12/17/2026']]],
        ];
    }

    #[DataProvider('invalidDaily')]
    public function test_malformed_daily_report_does_not_write_partial_results(array $bad): void
    {
        $this->console();
        Http::fakeSequence()->push(['rows' => [['clicks' => 1, 'impressions' => 2]]])->push($bad);
        $this->artisan('lavbe:search-console 2026-12 --locale=en --daily')->assertFailed();
        $this->assertDatabaseCount('growth_months', 0);
        $this->assertDatabaseCount('growth_search_performance', 0);
    }
}
