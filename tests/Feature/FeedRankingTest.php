<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Support\Lavbe\AuthorAlias;
use App\Support\Lavbe\FeedQuery;
use App\Support\Lavbe\SubtopicIndex;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class FeedRankingTest extends TestCase
{
    use RefreshDatabase;

    public function test_weekly_uses_the_local_calendar_week_and_publication_time(): void
    {
        config(['feed.week_timezone' => 'Asia/Baku', 'feed.page_size' => 2]);
        $this->travelTo(Carbon::parse('2026-12-01 01:30:00', 'Asia/Baku')->utc());
        $weekStart = Carbon::parse('2026-11-30 00:00:00', 'Asia/Baku')->utc();

        $previousWeek = Confession::factory()->create([
            'published_at' => $weekStart->copy()->subSecond(),
            'public_updated_at' => now(),
        ]);
        $this->comment($previousWeek, 'Lavbe #A1234567');
        $boundary = Confession::factory()->create([
            'created_at' => $weekStart->copy()->subDay(),
            'published_at' => $weekStart,
        ]);
        $later = Confession::factory()->create(['published_at' => now()->subHour()]);
        $latest = Confession::factory()->create();
        $otherCategory = Confession::factory()->create(['category_key' => 'work']);
        Confession::factory()->create(['published_at' => now()->addSecond()]);
        Confession::factory()->create(['locale' => 'en']);
        Confession::factory()->create(['status' => 'unpublished']);

        $home = $this->get('/az?sort=weekly')->assertOk();
        $homePage = $home->viewData('confessions');
        $this->assertSame([$otherCategory->id, $latest->id], $homePage->pluck('id')->all());
        $this->assertStringContainsString('sort=weekly', $homePage->nextPageUrl());

        $secondPage = $this->get('/az?sort=weekly&page=2')->assertOk()->viewData('confessions');
        $this->assertSame([$later->id, $boundary->id], $secondPage->pluck('id')->all());
        $this->get('/az?sort=weekly&page=3')->assertNotFound();

        $familyPage = $this->get('/az/topics/family?sort=weekly')->assertOk()->viewData('confessions');
        $this->assertSame([$latest->id, $later->id], $familyPage->pluck('id')->all());
        $this->get('/az/topics/relationships?sort=weekly')->assertOk()
            ->assertSeeText(__('lavbe.feed_weekly_empty'))
            ->assertDontSeeText(__('lavbe.feed_empty_description'));
    }

    public function test_popular_counts_unique_live_commenters_and_active_supports_from_any_week(): void
    {
        $this->freezeTime();
        $older = Confession::factory()->create(['published_at' => now()->subMonth()]);
        $newer = Confession::factory()->create();
        $this->comment($older, 'Lavbe #A1234567');
        $this->comment($older, 'Lavbe #A1234567');
        foreach (range(1, 3) as $index) {
            DB::table('confession_support_reactions')->insert([
                'confession_id' => $newer->id, 'participant_hash' => hash('sha256', (string) $index),
                'is_active' => true, 'created_at' => now()->subDays(8), 'updated_at' => now()->subDays(8),
            ]);
        }
        // One unique commenter scores two points, three supports score three.
        $this->assertSame([$newer->id, $older->id], $this->rankPopular());
        DB::table('confession_support_reactions')->where('confession_id', $newer->id)->update(['is_active' => false]);
        $this->comment($newer, 'Lavbe #B1234567', 'hidden');
        $this->comment($newer, 'Lavbe #C1234567', 'public', 'pending');
        $this->assertSame([$older->id, $newer->id], $this->rankPopular());
        config(['feed.commenter_weight' => 0]);
        $this->assertSame([$newer->id, $older->id], $this->rankPopular());
    }

    public function test_popular_aggregates_are_scoped_by_locale_before_grouping(): void
    {
        $sql = str_replace(['`', '"'], '', strtolower(app(FeedQuery::class)->build('az', null, 'popular')->toSql()));
        $this->assertSame(2, substr_count($sql, 'ranked_confessions.locale = ?'));
        $this->assertSame(2, substr_count($sql, 'ranked_revisions.status = ?'));
        $this->assertSame(2, substr_count($sql, 'ranked_confessions.deleted_at is null'));
        $this->assertSame(2, substr_count($sql, 'ranked_confessions.published_at <= ?'));
    }

    public function test_popular_pagination_ranks_once_and_limits_both_aggregates_to_the_category(): void
    {
        config(['feed.page_size' => 1]);
        Confession::factory()->count(2)->create();
        Confession::factory()->create(['category_key' => 'work']);
        Confession::factory()->create(['locale' => 'en']);
        Confession::factory()->create(['origin' => 'ai']);
        Confession::factory()->create(['published_at' => now()->addDay()]);
        Confession::factory()->create(['deleted_at' => now()]);
        Confession::factory()->create()->publicRevision()->update(['status' => 'pending']);

        foreach (['/az' => 4, '/az/topics/family' => 3] as $path => $total) {
            DB::flushQueryLog();
            DB::enableQueryLog();
            $page = $this->get($path.'?sort=popular&page=2')->assertOk()->viewData('confessions');
            DB::disableQueryLog();
            $this->assertSame($total, $page->total());
            $this->assertCount(1, $page);
            $ranked = collect(DB::getQueryLog())->pluck('query')->filter(fn ($sql) => str_contains($sql, 'ranked_confessions'));
            $this->assertCount(1, $ranked);
            $sql = str_replace(['`', '"'], '', $ranked->first());
            $this->assertSame($path === '/az' ? 0 : 2, substr_count($sql, 'ranked_confessions.category_key = ?'));
        }
        $this->get('/az/topics/family?sort=popular&page=4')->assertNotFound();
    }

    public function test_subtopic_totals_reuse_the_distinct_visible_count_except_for_weekly(): void
    {
        $this->freezeTime();
        foreach (['Older', 'Newer', 'Newer'] as $text) {
            $story = Confession::factory()->create(['body' => $text, 'published_at' => $text === 'Older' ? now()->subMonth() : now()]);
            app(SubtopicIndex::class)->override($story->id, $story->public_revision_id, 'mother');
        }
        foreach (['new' => 2, 'popular' => 2, 'weekly' => 1] as $sort => $total) {
            DB::flushQueryLog();
            DB::enableQueryLog();
            $page = $this->get('/az/topics/family/mother'.($sort === 'new' ? '' : '?sort='.$sort))->assertOk()->viewData('confessions');
            DB::disableQueryLog();
            $this->assertSame($total, $page->total());
            $this->assertCount($total, $page);
            $queries = collect(DB::getQueryLog())->pluck('query')->filter(fn ($sql) => str_contains($sql, 'confession_subtopics'));
            $this->assertCount($sort === 'weekly' ? 3 : 2, $queries);
        }
    }

    public function test_counts_and_ranking_include_approved_stories_with_actual_activity(): void
    {
        Confession::factory()->create();
        Confession::factory()->create(['origin' => 'ai', 'published_at' => now()->addDay()]);
        $story = Confession::factory()->create(['origin' => 'ai', 'category_key' => 'work', 'published_at' => now()->subDay()]);
        $this->comment($story, AuthorAlias::generate());
        $this->assertSame($story->id, $this->rankPopular()[0]);
        $feed = app(FeedQuery::class);
        $this->assertSame(2, $feed->countPublished('az', null));
        $this->assertSame(1, $feed->countPublished('az', 'work'));
        $this->assertSame(1, $feed->countPublished('az', 'family'));
        $this->assertSame(0, $feed->countPublished('en', null));
    }

    private function rankPopular(): array
    {
        return app(FeedQuery::class)->build('az', null, 'popular')->get()->modelKeys();
    }

    private function comment(Confession $parent, string $alias, string $status = 'public', string $revisionStatus = 'approved'): void
    {
        $comment = ConfessionComment::query()->create([
            'confession_id' => $parent->id, 'public_id' => (string) Str::uuid(),
            'status' => $status, 'author_alias' => $alias, 'body' => 'Synthetic comment',
            'published_at' => now(),
        ]);
        $revision = $comment->revisions()->create(['revision' => 1, 'body' => 'Synthetic comment', 'status' => $revisionStatus]);
        $comment->forceFill(['public_revision_id' => $revision->id])->save();
    }
}
