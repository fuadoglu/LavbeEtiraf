<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Support\Lavbe\SubtopicIndex;
use App\Support\Search\DiscoveryUrls;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class SitemapScaleTest extends TestCase
{
    use RefreshDatabase;

    public function test_feed_alternates_probe_only_live_approved_languages_in_one_query(): void
    {
        $active = Confession::factory()->create(['locale' => 'pt-BR']);
        $scheduled = Confession::factory()->create(['locale' => 'az', 'published_at' => now()->addHour()]);
        $unapproved = Confession::factory()->create(['locale' => 'fr']);
        DB::table('confession_revisions')->where('id', $unapproved->public_revision_id)->update(['status' => 'pending']);
        $foreign = Confession::factory()->create(['locale' => 'de']);
        DB::table('confessions')->where('id', $foreign->id)->update(['public_revision_id' => $active->public_revision_id]);
        $urls = app(DiscoveryUrls::class);

        DB::enableQueryLog();
        $links = $urls->alternates();
        $queries = DB::getQueryLog();
        DB::disableQueryLog();
        $this->assertCount(1, $queries);
        $this->assertStringContainsString('exists', strtolower($queries[0]['query']));
        $this->assertSame(['pt-BR' => 'http://localhost/pt-br'], $links);

        $active->update(['status' => 'withdrawn']);
        $scheduled->update(['published_at' => now()->subMinute()]);
        $this->assertSame(['az' => 'http://localhost/az'], $urls->alternates());
    }

    public function test_sitemap_threshold_stops_at_distinct_approved_texts_and_rechecks_the_current_revision(): void
    {
        config(['seo.subtopic_min_public_items' => 2]);
        $index = app(SubtopicIndex::class);
        // Exercise the large-catalogue plan without inserting a production-sized fixture.
        $dense = ['en' => ['family' => 100_000], 'pt-BR' => ['family' => 100_000]];
        $qualified = function () use ($dense): array {
            DB::enableQueryLog();
            $landings = app(DiscoveryUrls::class)->sitemapLandings($dense);
            $queries = DB::getQueryLog();
            DB::disableQueryLog();
            DB::flushQueryLog();
            $this->assertCount(1, $queries);
            $plan = DB::connection()->getDriverName() === 'sqlite' ? 'offset 1' : 'count(distinct st.content_hash)';
            $this->assertStringContainsString($plan, strtolower($queries[0]['query']));

            return array_values(array_filter($landings['pt-BR'], fn ($links) => str_ends_with($links['pt-BR'], '/family/mother')));
        };
        foreach (['Other first', 'Other second'] as $body) {
            $other = Confession::factory()->create(['locale' => 'pt-BR', 'body' => $body]);
            $index->override($other->id, $other->public_revision_id, 'mother');
        }
        foreach (['First', 'First', 'Second'] as $body) {
            $story = Confession::factory()->create(['locale' => 'en', 'body' => $body]);
            $index->override($story->id, $story->public_revision_id, 'mother');
        }

        $entry = '<loc>http://localhost/en/topics/family/mother</loc>';
        $xml = fn () => $this->get('/sitemap-en-1.xml')->assertOk()->streamedContent();
        $this->assertStringContainsString($entry, $xml());
        $this->assertSame(['en', 'pt-BR', 'x-default'], array_keys($qualified()[0]));

        // Bypass the model hook so the projection still points to the old text.
        $queued = $this->get('/sitemap-en-1.xml')->assertOk();
        DB::table('confession_revisions')->where('id', $story->public_revision_id)->update(['category_key' => 'work']);
        $this->assertStringNotContainsString($entry, $queued->streamedContent());
        $this->assertSame(['pt-BR'], array_keys($qualified()[0]));
        DB::table('confession_revisions')->where('id', $story->public_revision_id)->update(['category_key' => 'family']);
        $this->assertStringContainsString($entry, $xml());
        $this->assertSame(['en', 'pt-BR', 'x-default'], array_keys($qualified()[0]));
        DB::table('confessions')->where('id', $story->id)->update(['deleted_at' => now()]);
        $this->assertStringNotContainsString($entry, $xml());
        $this->assertSame(['pt-BR'], array_keys($qualified()[0]));
    }

    public function test_category_counts_are_grouped_and_story_reads_are_bounded(): void
    {
        config(['seo.category_min_public_items' => 1, 'seo.sitemap_read_batch' => 2]);
        foreach (['az', 'en', 'pt-BR'] as $locale) {
            foreach (['family', 'friends'] as $category) {
                Confession::factory()->count(3)->create(['locale' => $locale, 'category_key' => $category]);
            }
        }
        DB::enableQueryLog();
        $xml = $this->get('/az/sitemap-1.xml')->assertOk()->streamedContent();
        $queries = collect(DB::getQueryLog())->pluck('query');
        DB::disableQueryLog();
        $this->assertSame(6, substr_count($xml, '<loc>http://localhost/az/confession/'));
        $this->assertStringContainsString('hreflang="pt-BR" href="http://localhost/pt-br/topics/family"', $xml);
        $counts = $queries->filter(fn ($sql) => str_contains(strtolower($sql), 'count(*)'));
        $this->assertCount(1, $counts); // One grouped query supplies page and category counts.
        $reads = $queries->filter(fn ($sql) => str_contains($sql, 'public_id'));
        $this->assertCount(3, $reads); // The grouped count eliminates the empty end probe.
        $this->assertStringContainsString('count(distinct st.content_hash)', strtolower($counts->first()));
        $this->assertCount(1, $queries->filter(fn ($sql) => str_contains($sql, 'confession_subtopics')
            && ! str_contains(strtolower($sql), 'count(*)'))); // One further grouped read for all subtopics.
        foreach ($reads as $sql) {
            $this->assertStringContainsString('limit 2', $sql);
        }
    }

    public function test_sitemap_index_uses_one_grouped_query_for_all_locale_page_counts(): void
    {
        Confession::factory()->count(3)->create(['locale' => 'az', 'category_key' => 'family']);
        Confession::factory()->count(2)->create(['locale' => 'en', 'category_key' => 'work']);
        DB::enableQueryLog();
        $xml = $this->get('/sitemap.xml')->assertOk()->streamedContent();
        $queries = collect(DB::getQueryLog())->pluck('query');
        DB::disableQueryLog();

        $counts = $queries->filter(fn ($sql) => str_contains(strtolower($sql), 'count(*)'));
        $this->assertCount(1, $counts);
        $this->assertSame(2, substr_count($xml, '<sitemap>'));
    }

    public function test_sitemap_parts_do_not_repeat_or_exceed_their_story_range(): void
    {
        config(['seo.sitemap_max_urls' => 35, 'seo.sitemap_read_batch' => 2]);
        $stories = Confession::factory()->count(7)->create();
        foreach ([1 => 3, 2 => 3, 3 => 1] as $page => $count) {
            $xml = $this->get('/az/sitemap-'.$page.'.xml')->assertOk()->streamedContent();
            $this->assertSame($count, substr_count($xml, '<loc>http://localhost/az/confession/'));
            foreach ($stories as $index => $story) {
                $this->assertSame(intdiv($index, 3) + 1 === $page, str_contains($xml, $story->public_id));
            }
        }
    }
}
