<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\User;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\SubtopicIndex;
use App\Support\Search\SearchInsights;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class TopicDemandTest extends TestCase
{
    use RefreshDatabase;

    private const COMMAND = 'lavbe:search-console 2026-12 --locale=az --topics';

    private const TOTAL = ['rows' => [['impressions' => 133, 'clicks' => 18]]];

    private const EMPTY = ['responseAggregationType' => 'byPage'];

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
        $this->travelTo(now()->setDate(2026, 12, 17));
        $this->app->detectEnvironment(fn () => 'production');
        config(['app.debug' => false, 'app.url' => 'https://example.test', 'services.search_console.property' => 'sc-domain:example.test',
            'services.search_console.token' => 'synthetic', 'services.search_console.refresh_token' => null,
            'services.search_console.automation' => true, 'seo.topic_demand_enabled' => true]);
    }

    public function test_sampling_requires_explicit_permission_and_one_language(): void
    {
        Http::fake();
        $this->artisan('lavbe:search-console 2026-12 --topics')->assertExitCode(2);
        config(['seo.topic_demand_enabled' => false]);
        $this->artisan(self::COMMAND)->assertExitCode(2);
        Http::assertNothingSent();
        foreach (app(LocaleRegistry::class)->all() as $language) {
            $phrases = config('search_intents.'.$language['code']);
            $this->assertSame(['advice', 'peers'], array_keys($phrases));
            foreach ($phrases as $group) {
                $this->assertNotEmpty($group);
                $this->assertLessThan(4096, strlen(implode('|', $group)));
            }
        }
    }

    public function test_topic_sample_groups_only_current_public_reader_stories_without_storing_urls_or_query_text(): void
    {
        $reader = Confession::factory()->create(['origin' => 'guest']);
        $fiction = Confession::factory()->create(['origin' => 'ai']);
        $hidden = Confession::factory()->create(['status' => 'withdrawn']);
        $wrong = Confession::factory()->create(['locale' => 'en']);
        $page = fn ($path, $country, $impressions, $clicks) => ['keys' => ['https://example.test/az/'.$path, $country],
            'impressions' => $impressions, 'clicks' => $clicks, 'extra' => 'private synthetic text'];
        $topic = 'topics/family';
        for ($i = 0; $i < 5; $i++) {
            $story = Confession::factory()->create(['body' => 'Synthetic '.$i]);
            app(SubtopicIndex::class)->override($story->id, $story->public_revision_id, 'mother');
        }
        Http::fakeSequence()->push(self::TOTAL)
            ->push(self::EMPTY + ['rows' => [
                $page($topic, 'aze', 15, 3),
                $page($topic.'/mother', 'aze', 5, 1),
                $page($topic.'/father', 'aze', 15, 3),
                $page($topic.'/breakup', 'aze', 15, 3),
                $page('confession/'.$reader->public_id, 'aze', 10, 2),
                $page('confession/'.$fiction->public_id, 'aze', 15, 3),
                $page('confession/'.$hidden->public_id, 'aze', 15, 3),
                $page('confession/'.$wrong->public_id, 'aze', 15, 3),
                $page('topics/nonexistent', 'aze', 15, 3),
                $page($topic, 'TUR', 12, 0),
                $page('topics/work', 'aze', 20, 0),
            ]])
            ->push(self::EMPTY + ['rows' => [$page($topic, 'aze', 9, 1)]])
            ->push(self::EMPTY + ['rows' => [$page($topic, 'aze', 4, 1), $page($topic, 'tur', 7, 2)]])
            ->push(self::EMPTY + ['rows' => [['keys' => ['aze'], 'impressions' => 100, 'clicks' => 10]]])
            ->push(self::TOTAL)->push(self::EMPTY)->push(self::EMPTY)->push(self::EMPTY)->push(self::EMPTY);
        $this->artisan(self::COMMAND)->assertSuccessful();
        Http::assertSentCount(5);
        $calls = Http::recorded()->pluck(0)->map(fn ($request) => $request->data());
        $this->assertSame([[], ['page', 'country'], ['page', 'country'], ['page', 'country'], ['country']],
            $calls->map(fn ($payload) => $payload['dimensions'] ?? [])->all());
        $this->assertSame(500, $calls[1]['rowLimit']);
        $condition = $calls[2]['dimensionFilterGroups'][0]['filters'][1];
        $this->assertSame('query', $condition['dimension']);
        $this->assertSame('includingRegex', $condition['operator']);
        $this->assertStringContainsString('nə edim', $condition['expression']);
        $this->assertDatabaseCount('growth_search_topics', 5);
        $this->assertDatabaseHas('growth_search_topics', ['locale' => 'az', 'country' => 'AZE', 'intent' => 'all',
            'category_key' => 'family', 'impressions' => 30, 'clicks' => 6]);
        $this->assertDatabaseHas('growth_months', ['locale' => 'az', 'impressions' => 133]);
        foreach (['growth_search_topics', 'moderation_audits'] as $table) {
            $stored = DB::table($table)->get()->toJson();
            foreach ([$reader->public_id, 'private synthetic text', 'example.test', 'topics/family'] as $value) {
                $this->assertStringNotContainsString($value, $stored);
            }
        }
        $this->artisan(self::COMMAND)->assertSuccessful();
        $this->assertDatabaseCount('growth_search_topics', 5);
        $service = app(SearchInsights::class);
        $coverage = collect(['family' => 5, 'work' => 6]);
        $plan = $service->report('az', '2026-12', 'AZE', $coverage)['topics'];
        $this->assertCount(12, $plan);
        $this->assertSame('family', $plan->keys()->first());
        $this->assertSame('discuss', $plan['family']['suggestion']);
        $this->assertNull($plan['family']['peers']);
        $this->assertSame('review', $plan['work']['suggestion']);
        $this->assertSame(5, $plan['education']['gap']);
        $this->assertSame('invite', $plan['education']['suggestion']);
        $this->assertEquals(42, $service->report('az', '2026-12', null, $coverage)['topics']['family']['impressions']);
        $this->assertNull($service->report('az', '2026-11', null, $coverage)['topics']['family']['impressions']);
        $this->assertNull($service->report('en', '2026-12', null, $coverage)['topics']['family']['impressions']);

        $this->app->detectEnvironment(fn () => 'testing');
        $user = User::factory()->create();
        ModeratorGrant::query()->create(['user_id' => $user->id, 'role' => 'admin', 'locale' => '*', 'reason' => 'Synthetic test']);
        ModeratorMfa::query()->create(['user_id' => $user->id, 'confirmed_at' => now()]);
        $this->actingAs($user)->withSession(['moderator.mfa_user_id' => $user->id, 'moderator.mfa_verified_at' => time()])
            ->get('/en/moderation/growth?month=2026-12&language=az&country=AZE')
            ->assertOk()->assertSee('Topic plan')->assertSee('20.00%')
            ->assertSee('ailə problemləri')->assertSee('Published subtopics')
            ->assertSee('/az/topics/family/mother')->assertDontSee('/az/topics/family/father')->assertDontSee($reader->public_id);
        config(['services.search_console.property' => 'https://example.test/']);
        $this->assertNull($service->report('az', '2026-12', 'AZE', $coverage)['topics']['family']['impressions']);
    }

    public function test_scheduler_refreshes_one_language_and_never_queries_a_month_without_totals(): void
    {
        Http::fakeSequence()->push(self::TOTAL)->push(self::EMPTY + ['rows' => [
            ['keys' => ['https://example.test/en/topics/work', 'usa'], 'impressions' => 25, 'clicks' => 0],
        ]])->push(self::EMPTY)->push(self::EMPTY)->push(self::EMPTY)->push(self::EMPTY);
        $this->artisan('lavbe:search-automation reports')->assertSuccessful();
        $this->assertDatabaseHas('growth_search_topics', ['locale' => 'en', 'category_key' => 'work', 'impressions' => 25]);
        $this->artisan('lavbe:search-automation reports')->assertSuccessful();
        Http::assertSentCount(6);
    }

    #[DataProvider('badReports')]
    public function test_incomplete_sample_blocks_the_entire_snapshot(array $bad): void
    {
        Http::fakeSequence()->push(self::TOTAL)->push(self::EMPTY)->push(self::EMPTY)->push($bad);
        $this->artisan(self::COMMAND)->assertFailed();
        $this->assertDatabaseCount('growth_search_topics', 0);
        $this->assertDatabaseCount('growth_months', 0);
        $this->assertDatabaseCount('moderation_audits', 0);
    }

    public static function badReports(): array
    {
        $valid = ['keys' => ['https://example.test/az/topics/work', 'aze'], 'impressions' => 50, 'clicks' => 12];

        return [
            'private' => [self::EMPTY + ['rows' => [['keys' => ['https://example.test/az/my', 'aze']] + $valid]]],
            'extra dimension' => [self::EMPTY + ['rows' => [['keys' => [...$valid['keys'], 'query']] + $valid]]],
            'duplicate' => [self::EMPTY + ['rows' => [$valid, $valid]]],
            'invalid country' => [self::EMPTY + ['rows' => [['keys' => [$valid['keys'][0], 'zz']] + $valid]]],
            'invalid counts' => [self::EMPTY + ['rows' => [['impressions' => 1] + $valid]]],
            'oversized' => [self::EMPTY + ['rows' => array_fill(0, 501, $valid)]],
            'missing aggregation' => [['rows' => [$valid]]],
            'wrong response' => [['responseAggregationType' => 'byProperty']],
        ];
    }
}
