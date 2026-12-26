<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Support\Lavbe\SubtopicIndex;
use Dom\HTMLDocument;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class TopicCountTest extends TestCase
{
    use RefreshDatabase;

    public function test_home_links_count_the_whole_public_collection_in_both_topic_panels(): void
    {
        config(['feed.week_timezone' => 'Asia/Baku']);
        $this->travelTo(Carbon::parse('2026-12-16 12:00:00', 'UTC'));
        $monday = Carbon::parse('2026-12-14 00:00:00', 'Asia/Baku')->utc();
        // Repeated text still produces separate stories, unlike SEO thresholds.
        Confession::factory()->count(13)->create();
        Confession::factory()->create(['category_key' => 'work', 'published_at' => $monday]);
        Confession::factory()->create(['category_key' => 'work', 'published_at' => $monday->copy()->subSecond()]);
        Confession::factory()->create(['locale' => 'en']);
        Confession::factory()->create(['published_at' => now()->addSecond()]);
        Confession::factory()->create(['status' => 'hidden']);
        Confession::factory()->create(['deleted_at' => now()]);
        Confession::factory()->create()->publicRevision()->update(['status' => 'pending']);

        foreach (['new', 'popular', 'weekly'] as $sort) {
            $work = $sort === 'weekly' ? 1 : 2;
            $suffix = $sort === 'new' ? '' : '?sort='.$sort;
            foreach (['', $suffix ? '&page=2' : '?page=2'] as $page) {
                DB::flushQueryLog();
                DB::enableQueryLog();
                $response = $this->get('/az'.$suffix.$page)->assertOk();
                DB::disableQueryLog();
                $this->assertCount(1, collect(DB::getQueryLog())->filter(
                    fn ($q) => str_contains($q['query'], 'COUNT(*) AS story_count')
                ));
                $this->assertSame(13 + $work, $response->viewData('confessions')->total());
                $doc = HTMLDocument::createFromString($response->getContent(), LIBXML_NOERROR, 'UTF-8');
                $this->assertNull($doc->querySelector('.topic-volume'));
                foreach (['.feed-topic-sidebar', '.feed-topic-picker-mobile'] as $panel) {
                    $links = $doc->querySelectorAll($panel.' .topic-chip[data-topic]');
                    $this->assertCount(12, $links);
                    foreach ($links as $link) {
                        $key = $link->getAttribute('data-topic');
                        $count = ['family' => 13, 'work' => $work][$key] ?? 0;
                        $this->assertSame((string) $count, $link->querySelector('.topic-chip-count')->textContent);
                        $this->assertSame($link->querySelector('.topic-chip-label')->textContent.', '.__('lavbe.topic_count').' '.$count, $link->getAttribute('aria-label'));
                        $this->assertSame("http://localhost/az/topics/$key".$suffix, $link->getAttribute('href'));
                    }
                }
            }
        }
    }

    public function test_category_total_is_not_the_current_page_size_or_the_distinct_text_count(): void
    {
        $this->freezeTime();
        $base = '/pt-br/topics/family';
        $check = function (int $total, string $suffix = '') use ($base): void {
            $html = $this->get($base.$suffix)->assertOk()->assertDontSee('topic-chip-count')->getContent();
            $doc = HTMLDocument::createFromString($html, LIBXML_NOERROR, 'UTF-8');
            $this->assertSame((string) $total, $doc->querySelector('.topic-volume strong')->textContent);
            $link = $doc->querySelector('.topic-volume a');
            if ($total >= 1 && $total <= 4) {
                $this->assertSame('http://localhost/pt-br', $link->getAttribute('href'));
                $this->assertSame(trans('lavbe.all_confessions', [], 'pt-BR'), $link->textContent);
            } else {
                $this->assertNull($link);
            }
        };
        $check(0);
        $story = Confession::factory()->create(['locale' => 'pt-BR']);
        app(SubtopicIndex::class)->override($story->id, $story->public_revision_id, 'mother');
        $check(1, '?sort=popular');
        $this->get($base.'/mother')->assertOk()->assertDontSee('topic-volume')->assertDontSee('topic-chip-count');
        Confession::factory()->count(3)->create(['locale' => 'pt-BR']);
        $check(4);
        $fifth = Confession::factory()->create(['locale' => 'pt-BR', 'published_at' => now()->subWeek()]);
        $check(5);
        $check(4, '?sort=weekly');
        $fifth->update(['status' => 'withdrawn']);
        $check(4);
        Confession::factory()->count(9)->create(['locale' => 'pt-BR']);
        $check(13);
        $check(13, '?page=2');
    }
}
