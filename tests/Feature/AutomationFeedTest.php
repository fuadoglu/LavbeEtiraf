<?php

namespace Tests\Feature;

use App\Models\Confession;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

final class AutomationFeedTest extends TestCase
{
    use RefreshDatabase;

    public function test_ordinary_feed_and_every_sort_keep_human_page_boundaries_even_with_many_newer_ai_posts(): void
    {
        $this->freezeTime();
        $humans = Confession::factory()->count(13)->create(['origin' => 'guest']);
        $fiction = Confession::factory()->count(26)->create(['origin' => 'ai']);
        $this->assertSame(12, config('feed.page_size'));
        foreach (['/az', '/az/topics/family'] as $path) {
            foreach (['new', 'popular', 'weekly'] as $order) {
                $first = $this->get($path.'?sort='.$order)->assertOk()
                    ->assertSee($path === '/az' ? '/az/fiction"' : '/az/fiction/family"', false)
                    ->assertDontSee($fiction->last()->public_id)->viewData('confessions');
                $this->assertSame(13, $first->total());
                $this->assertSame($humans->reverse()->take(12)->values()->modelKeys(), $first->pluck('id')->all());
                $last = $this->get($path.'?sort='.$order.'&page=2')->assertOk()->viewData('confessions');
                $this->assertSame([$humans->first()->id], $last->pluck('id')->all());
            }
        }
        $pages = collect();
        foreach (['/az/fiction', '/az/fiction?page=2', '/az/fiction?page=3'] as $url) {
            $page = $this->get($url)->assertOk()->assertSee(__('automation.story_label'))
                ->assertDontSee($fiction->last()->author_alias)->assertDontSee($humans->last()->public_id)
                ->assertSee('rel="canonical" href="http://localhost'.$url.'"', false)->viewData('confessions');
            $this->assertLessThanOrEqual(12, $page->count());
            $pages = $pages->concat($page->pluck('id'));
        }
        $this->assertSame($fiction->reverse()->values()->modelKeys(), $pages->all());
        $this->get('/az/fiction?page=4')->assertNotFound();
        $this->get('/az/fiction?page=1')->assertStatus(301);
        $this->get('/az/fiction/not-a-topic')->assertNotFound();
    }

    public function test_fiction_is_scoped_by_language_topic_and_live_revision_without_inflating_topic_eligibility(): void
    {
        config(['seo.category_min_public_items' => 1]);
        $story = Confession::factory()->create(['origin' => 'ai', 'locale' => 'pt-BR']);
        $other = Confession::factory()->create(['origin' => 'ai', 'locale' => 'pt-BR', 'category_key' => 'work']);
        $pending = Confession::factory()->create(['origin' => 'ai', 'locale' => 'pt-BR', 'status' => 'unpublished']);
        $hidden = Confession::factory()->create(['origin' => 'ai', 'locale' => 'pt-BR']);
        $hidden->publicRevision->forceFill(['status' => 'cancelled'])->save();
        $this->get('/az')->assertOk()->assertDontSee('/az/fiction', false);
        $this->get('/az/fiction')->assertOk()->assertDontSee($story->public_id)->assertSee('noindex,follow');
        $this->get('/pt-br')->assertOk()->assertSee('/pt-br/fiction"', false)->assertDontSee($story->public_id);
        $this->get('/pt-br/topics/family')->assertOk()->assertSee('noindex,follow')->assertSee('/pt-br/fiction/family', false);
        $this->get('/pt-br/fiction/family')->assertOk()->assertSee($story->public_id)
            ->assertDontSee($pending->public_id)->assertDontSee($other->public_id)->assertDontSee($hidden->public_id);
        $this->get('/pt-br/confession/'.$story->public_id)->assertOk()
            ->assertSee('"item":"http://localhost/pt-br/fiction/family"', false);
        $map = $this->get('/sitemap-pt-br-1.xml')->assertOk()->streamedContent();
        $this->assertStringContainsString($story->public_id, $map);
        $this->assertStringNotContainsString('/pt-br/topics/family', $map);
        $this->assertStringNotContainsString($hidden->public_id, $map);
        $story->update(['status' => 'withdrawn']);
        $this->get('/pt-br/topics/family')->assertOk()->assertDontSee('/pt-br/fiction/family', false);
        $this->get('/pt-br/fiction')->assertOk()->assertDontSee($story->public_id);
    }

    public function test_language_and_consent_return_to_fiction_with_safe_parameters(): void
    {
        $path = '/az/fiction/family?page=2';
        $this->post('/az/language', ['return_to' => $path, 'locale' => 'de'])
            ->assertStatus(303)->assertHeader('Location', '/de/fiction/family');
        $this->post('/az/language', ['return_to' => '/az/fiction', 'locale' => 'de'])
            ->assertStatus(303)->assertHeader('Location', '/de/fiction');
        $this->post('/az/reader-consent', ['choice' => 'decline', 'return_to' => $path.'&sort=new&unsafe=1'])
            ->assertStatus(303)->assertRedirect($path);
    }

    public function test_seo_audit_follows_both_paginated_feeds_and_one_sitemap(): void
    {
        config(['app.url' => 'http://localhost', 'growth.seo_delay_ms' => 0, 'feed.page_size' => 1]);
        $posts = collect(['guest', 'ai', 'staff', 'ai'])->map(fn ($origin) => Confession::factory()->create(['origin' => $origin]));
        $fake = [];
        foreach (['/az', '/az?page=2', '/az/fiction', '/az/fiction?page=2', ...$posts->map(fn ($p) => '/az/confession/'.$p->public_id)] as $path) {
            $fake['http://localhost'.$path] = Http::response($this->get($path)->assertOk()->getContent());
        }
        foreach (['/sitemap.xml', '/sitemap-az-1.xml'] as $path) {
            $fake['http://localhost'.$path] = Http::response($this->get($path)->assertOk()->streamedContent());
        }
        Http::preventStrayRequests();
        Http::fake($fake);
        $this->artisan('lavbe:seo-audit --locale=az')->assertSuccessful();
        $this->assertDatabaseHas('seo_check_results', ['locale' => 'az', 'checked' => 4, 'missing_link' => 0, 'sitemap_errors' => 0]);
        Http::assertSentCount(10);
    }
}
