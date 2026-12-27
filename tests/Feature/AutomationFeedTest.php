<?php

namespace Tests\Feature;

use App\Models\Confession;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

final class AutomationFeedTest extends TestCase
{
    use RefreshDatabase;

    public function test_every_sort_combines_all_origins_without_duplicates_or_missing_rows(): void
    {
        $this->freezeTime();
        $stories = collect();
        foreach (range(1, 27) as $i) {
            $stories->push(Confession::factory()->create(['origin' => ['guest', 'ai', 'staff'][$i % 3]]));
        }
        $this->assertSame(12, config('feed.page_size'));
        foreach (['/az', '/az/topics/family'] as $path) {
            foreach (['new', 'popular', 'weekly'] as $order) {
                $seen = collect();
                foreach ([1, 2, 3] as $page) {
                    $response = $this->get($path.($order === 'new' ? ($page > 1 ? '?page='.$page : '') : '?sort='.$order.($page > 1 ? '&page='.$page : '')))->assertOk()
                        ->assertDontSee('/fiction');
                    $items = $response->viewData('confessions');
                    $this->assertSame(27, $items->total());
                    $this->assertLessThanOrEqual(12, $items->count());
                    foreach ($items as $story) {
                        $response->assertSee($story->author_alias)->assertSee($story->public_id)
                            ->assertSee(__('automation.submission_'.$story->origin));
                    }
                    $seen = $seen->concat($items->pluck('id'));
                }
                $this->assertSame($stories->reverse()->pluck('id')->values()->all(), $seen->all());
                $this->get($path.'?sort='.$order.'&page=4')->assertNotFound();
            }
        }
    }

    public function test_former_archive_urls_permanently_redirect_to_the_canonical_feed(): void
    {
        $this->get('/az/fiction')->assertStatus(301)->assertRedirect('/az');
        $this->get('/pt-br/fiction/family?page=3')->assertStatus(301)->assertRedirect('/pt-br/topics/family');
        $this->get('/az/fiction/not-a-topic')->assertNotFound();
    }

    public function test_shared_feed_enforces_locale_topic_visibility_and_canonical_metadata(): void
    {
        config(['seo.category_min_public_items' => 1]);
        $story = Confession::factory()->create(['origin' => 'ai', 'locale' => 'pt-BR']);
        $other = Confession::factory()->create(['origin' => 'ai', 'locale' => 'pt-BR', 'category_key' => 'work']);
        $pending = Confession::factory()->create(['origin' => 'ai', 'locale' => 'pt-BR', 'status' => 'unpublished']);
        $hidden = Confession::factory()->create(['origin' => 'ai', 'locale' => 'pt-BR']);
        $hidden->publicRevision->forceFill(['status' => 'cancelled'])->save();
        $this->get('/az')->assertOk()->assertDontSee($story->public_id);
        $this->get('/pt-br')->assertOk()->assertSee($story->public_id)->assertSee($other->public_id);
        $this->get('/pt-br/topics/family')->assertOk()->assertDontSee('noindex,follow')->assertSee($story->public_id)
            ->assertDontSee($pending->public_id)->assertDontSee($other->public_id)->assertDontSee($hidden->public_id);
        $this->get('/pt-br/confession/'.$story->public_id)->assertOk()->assertSee($story->author_alias)
            ->assertDontSee('/fiction')->assertSee('"item":"http://localhost/pt-br/topics/family"', false);
        $map = $this->get('/sitemap-pt-br-1.xml')->assertOk()->streamedContent();
        $this->assertStringContainsString($story->public_id, $map);
        $this->assertStringContainsString('/pt-br/topics/family', $map);
        $this->assertStringNotContainsString($hidden->public_id, $map);
        $story->update(['status' => 'withdrawn']);
        $this->get('/pt-br/topics/family')->assertOk()->assertDontSee($story->public_id)->assertSee('noindex,follow');
        $this->get('/pt-br')->assertOk()->assertDontSee($story->public_id);
    }

    public function test_language_and_consent_normalize_legacy_archive_paths(): void
    {
        $path = '/az/fiction/family?page=2';
        $this->post('/az/language', ['return_to' => $path, 'locale' => 'de'])
            ->assertStatus(303)->assertHeader('Location', '/de/topics/family');
        $this->post('/az/language', ['return_to' => '/az/fiction', 'locale' => 'de'])
            ->assertStatus(303)->assertHeader('Location', '/de');
        $this->post('/az/reader-consent', ['choice' => 'decline', 'return_to' => $path.'&sort=new&unsafe=1'])
            ->assertStatus(303)->assertRedirect('/az/topics/family');
    }

    public function test_seo_audit_follows_one_paginated_feed_and_one_sitemap(): void
    {
        config(['app.url' => 'http://localhost', 'growth.seo_delay_ms' => 0, 'feed.page_size' => 1]);
        $posts = collect(['guest', 'ai', 'staff', 'ai'])->map(fn ($origin) => Confession::factory()->create(['origin' => $origin]));
        $fake = [];
        foreach (['/az', '/az?page=2', '/az?page=3', '/az?page=4', ...$posts->map(fn ($p) => '/az/confession/'.$p->public_id)] as $path) {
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
