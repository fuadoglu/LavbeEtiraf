<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class ReaderDiscoveryTest extends TestCase
{
    use RefreshDatabase;

    public function test_header_heart_opens_only_the_current_private_supported_list(): void
    {
        $story = Confession::factory()->create(['public_id' => (string) Str::uuid(), 'locale' => 'az', 'title' => 'AZ supported story']);
        $other = Confession::factory()->create(['public_id' => (string) Str::uuid(), 'locale' => 'en', 'title' => 'EN supported story']);
        $this->withSession(['lavbe_supported' => [$story->public_id, $other->public_id]])
            ->get('/az/supported')->assertOk()->assertSessionHas('lavbe_supported', [$story->public_id, $other->public_id])->assertSee($story->publicRevision->title)->assertSee($other->publicRevision->title)
            ->assertHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
        $this->get('/az')->assertOk()->assertSee('header-supported')->assertSee('/az/supported')
            ->assertSee('/az/legal/terms')->assertSee('/az/legal/community')->assertSee('/az/legal/privacy');
    }

    public function test_support_and_unsupport_update_the_private_list(): void
    {
        $story = Confession::factory()->create(['public_id' => (string) Str::uuid(), 'locale' => 'az', 'title' => 'Toggle support story']);
        $this->post('/az/confession/'.$story->public_id.'/support', ['action' => 'support', 'idempotency_key' => str_repeat('a', 32)])
            ->assertRedirect('/az/confession/'.$story->public_id);
        $this->withCookie(config('session.cookie'), session()->getId());
        $this->get('/az/supported')->assertOk()->assertSee('Toggle support story');
        $this->get('/az/confession/'.$story->public_id)->assertOk()
            ->assertSee('aria-describedby="story-support-count"', false)
            ->assertSee('data-count="1"', false)
            ->assertSee('aria-label="'.__('participation.unsupport').'"', false);

        $this->post('/az/confession/'.$story->public_id.'/support', ['action' => 'unsupport', 'idempotency_key' => str_repeat('b', 32)])
            ->assertRedirect('/az/confession/'.$story->public_id);
        $this->get('/az/supported')->assertOk()->assertSee(__('participation.supported_empty'));
    }

    public function test_replaying_an_old_support_request_keeps_the_newer_state_in_the_list(): void
    {
        $story = Confession::factory()->create(['title' => 'Synthetic replay support story']);
        $url = '/az/confession/'.$story->public_id.'/support';
        $support = ['action' => 'support', 'idempotency_key' => str_repeat('a', 32)];
        $unsupport = ['action' => 'unsupport', 'idempotency_key' => str_repeat('b', 32)];

        $this->post($url, $support)->assertRedirect();
        $this->withCookie(config('session.cookie'), session()->getId());
        $this->post($url, $unsupport)->assertRedirect();
        $this->post($url, $support)->assertRedirect();
        $this->get('/az/supported')->assertOk()->assertViewHas('confessions', fn ($confessions) => $confessions->isEmpty());
        $this->assertSame(0, (int) $story->fresh()->support_count);

        $this->post($url, ['action' => 'support', 'idempotency_key' => str_repeat('c', 32)])->assertRedirect();
        $this->post($url, $unsupport)->assertRedirect();
        $this->get('/az/supported')->assertOk()->assertSee($story->title);
        $this->assertSame(1, (int) $story->fresh()->support_count);
    }

    public function test_reader_can_undo_guest_support_after_attempting_a_retired_reader_login(): void
    {
        $story = Confession::factory()->create(['title' => 'Synthetic guest support story', 'locale' => 'en']);
        $reader = User::factory()->create();
        $storyUrl = '/en/confession/'.$story->public_id;
        $sessionCookie = config('session.cookie');

        $this->post($storyUrl.'/support', ['action' => 'support', 'idempotency_key' => str_repeat('a', 32)])->assertRedirect();
        $this->withCookie($sessionCookie, session()->getId());
        $this->post('/az/account/login', ['email' => $reader->email, 'password' => 'password'])->assertNotFound();
        $this->withCookie($sessionCookie, session()->getId());
        $this->get('/az/supported')->assertOk()->assertSee($story->title)->assertSee($storyUrl);
        $this->get($storyUrl)->assertOk()->assertSee('name="action" value="unsupport"', false);

        $this->post($storyUrl.'/support', ['action' => 'unsupport', 'idempotency_key' => str_repeat('b', 32)])->assertRedirect();
        $this->get('/az/supported')->assertOk()->assertDontSee($story->title);
        $this->assertSame(0, (int) $story->fresh()->support_count);
    }

    public function test_supported_list_pages_in_support_order_and_excludes_hidden_stories(): void
    {
        config(['lavbe.pagination.supported' => 1]);
        $newer = Confession::factory()->create(['title' => 'Synthetic first support', 'published_at' => now()]);
        $older = Confession::factory()->create(['title' => 'Synthetic latest support', 'published_at' => now()->subDay()]);
        $hidden = Confession::factory()->create(['title' => 'Synthetic hidden support', 'status' => 'hidden']);

        $this->withSession(['lavbe_supported' => [$newer->public_id, $older->public_id, $hidden->public_id]]);
        $this->get('/az/supported')->assertOk()->assertSee($older->title)
            ->assertDontSee($newer->title)->assertDontSee($hidden->title)
            ->assertHeader('Cache-Control', 'max-age=0, no-store, private');
        $this->get('/az/supported?page=2')->assertOk()->assertSee($newer->title)
            ->assertDontSee($older->title);
        $this->get('/az/supported?page=3')->assertNotFound();
    }

    public function test_share_control_copy_is_available_in_all_supported_locales(): void
    {
        foreach (['en', 'de', 'fr', 'nl', 'sv', 'nb', 'da', 'fi', 'ja', 'ko', 'es', 'it', 'pt-BR', 'pl', 'tr', 'az', 'ru'] as $locale) {
            app()->setLocale($locale);

            foreach (['share_confession', 'share_copied', 'share_copy_hint'] as $key) {
                $this->assertNotSame('participation.'.$key, __('participation.'.$key), "Missing {$key} translation for {$locale}.");
                $this->assertNotSame('', trim(__('participation.'.$key)));
            }
            $this->assertNotSame('reports.report_action', __('reports.report_action'), "Missing report action translation for {$locale}.");
        }
    }

    public function test_public_story_shows_distinct_category_recommendations_in_same_locale_and_approved_optional_name(): void
    {
        $story = Confession::factory()->create(['public_id' => (string) Str::uuid(), 'locale' => 'az', 'category_key' => 'family']);
        $revision = $story->revisions()->create(['revision' => 2, 'title' => $story->title, 'author_display_name' => 'Nigar Məmmədova', 'body' => $story->body, 'category_key' => 'family', 'status' => 'approved']);
        $story->forceFill(['public_revision_id' => $revision->id])->save();
        Confession::factory()->create(['public_id' => (string) Str::uuid(), 'locale' => 'az', 'category_key' => 'family', 'title' => 'AZ same-category story']);
        $workStories = collect(['AZ lower-ranked work story', 'AZ leading work story', 'AZ another work story', 'AZ fourth work story', 'AZ fifth work story'])
            ->map(fn (string $title, int $index) => Confession::factory()->create([
                'public_id' => (string) Str::uuid(), 'locale' => 'az', 'category_key' => 'work', 'title' => $title,
                'excerpt' => $index === 1 ? 'Recommendation excerpt must stay hidden.' : null,
                'support_count' => $index === 1 ? 12 : max(1, 5 - $index),
            ]));
        $moneyStory = Confession::factory()->create(['public_id' => (string) Str::uuid(), 'locale' => 'az', 'category_key' => 'money', 'title' => 'AZ money story']);
        $valuesStory = Confession::factory()->create(['public_id' => (string) Str::uuid(), 'locale' => 'az', 'category_key' => 'values', 'title' => 'AZ values story']);
        Confession::factory()->create(['public_id' => (string) Str::uuid(), 'locale' => 'en', 'category_key' => 'education', 'title' => 'EN synthetic recommendation']);

        $eligible = $workStories->concat([$moneyStory, $valuesStory])->keyBy('public_id');
        $observedOrders = collect();

        for ($attempt = 0; $attempt < 2; $attempt++) {
            $response = $this->get('/az/confession/'.$story->public_id);
            $response->assertOk()
                ->assertSee('Nigar Məmmədova')
                ->assertSee('Başqa etirafları oxu')
                ->assertSee(__('participation.share_confession'))
                ->assertSee('data-share-button', false)
                ->assertSee('share-2.svg', false)
                ->assertSee('<noscript>', false)
                ->assertSee('data-share-url="'.rtrim((string) config('app.url'), '/').'/az/confession/'.$story->public_id.'"', false)
                ->assertSee(__('reports.report_action'))
                ->assertSee('data-dialog-open="confession-report-options-dialog"', false)
                ->assertDontSee('AZ same-category story')
                ->assertDontSee('EN synthetic recommendation')
                ->assertDontSee('Recommendation excerpt must stay hidden.')
                ->assertSee('class="recommended-story-link"', false);

            $document = new \DOMDocument;
            @$document->loadHTML('<?xml encoding="UTF-8">'.$response->getContent());
            $xpath = new \DOMXPath($document);
            $recommendationSection = $xpath->query('//section[@aria-labelledby="recommended-heading"]')->item(0);
            $this->assertNotNull($recommendationSection);
            $links = $xpath->query('.//a[@class="recommended-story-link"]', $recommendationSection);
            $this->assertSame(3, $links->length);
            $this->assertSame(0, $xpath->query('.//*[@class="story-meta" or @class="story-excerpt" or @class="story-author" or @class="unique-read-count"]', $recommendationSection)->length);

            $publicIds = collect();
            $categories = collect();
            $titles = collect();
            foreach ($links as $link) {
                preg_match('~/confession/([0-9a-f-]{36})$~', $link->getAttribute('href'), $matches);
                $this->assertNotEmpty($matches[1] ?? null);
                $publicIds->push($matches[1]);
                $storyCandidate = $eligible->get($matches[1]);
                $this->assertNotNull($storyCandidate);
                $categories->push($storyCandidate->category_key);
                $titles->push(trim($link->textContent));
            }

            $this->assertCount(3, $publicIds->unique());
            $this->assertCount(3, $categories->unique());
            $this->assertNotContains('family', $categories->all());
            if ($attempt === 0) {
                $actions = $xpath->query('//div[contains(concat(" ", normalize-space(@class), " "), " confession-actions ")]')->item(0);
                $this->assertNotNull($actions);
                $this->assertSame(3, $xpath->query('./form[contains(@class, "support-action")] | ./button[@data-share-button] | ./a[contains(@class, "confession-report-button")]', $actions)->length);
                $this->assertSame(1, $xpath->query('./form[contains(@class, "support-action")]/button//span[@class="support-count"]', $actions)->length);
                $this->assertSame(1, $xpath->query('./following-sibling::label[@data-share-fallback]', $actions)->length);
                $this->assertSame(0, $xpath->query('./a[contains(@href, "/account/login")]', $actions)->length);
                $this->assertSame(0, $xpath->query('//div[@class="confession-report-links"]')->length);
                $optionsDialog = $xpath->query('//dialog[@id="confession-report-options-dialog"]')->item(0);
                $this->assertNotNull($optionsDialog);
                $this->assertSame(2, $xpath->query('.//nav[@class="report-choice-actions"]/a[@data-dialog-open]', $optionsDialog)->length);
                $this->assertSame(1, $xpath->query('.//nav[@class="report-choice-actions"]/a[contains(@href, "/legal/report/confession/")]', $optionsDialog)->length);
                $css = file_get_contents(resource_path('css/app.css'));
                $this->assertStringContainsString('grid-auto-rows: 1fr', $css);
                $this->assertStringContainsString('min-height: 3rem; height: 100%', $css);
            }
            $observedOrders->push($titles->implode('|'));
        }

        $this->assertCount(1, $observedOrders->unique(), 'Recommendations stay stable in the same session.');
        $this->assertLessThan(strpos($response->getContent(), 'id="comments"'), strpos($response->getContent(), 'id="recommended-heading"'));
        $response->assertSee('href="#comment-body-new"', false);

        $reader = User::factory()->create(['email_verified_at' => now()]);
        $response = $this->actingAs($reader)->get('/az/confession/'.$story->public_id)->assertOk()->assertDontSee('follow-action');
        $document = new \DOMDocument;
        @$document->loadHTML('<?xml encoding="UTF-8">'.$response->getContent());
        $xpath = new \DOMXPath($document);
        $actions = $xpath->query('//div[contains(concat(" ", normalize-space(@class), " "), " confession-actions ")]')->item(0);
        $this->assertNotNull($actions);
        $this->assertSame(3, $xpath->query('./form[contains(@class, "support-action")] | ./form[contains(@class, "follow-action")] | ./button[@data-share-button] | ./a[contains(@class, "confession-report-button")]', $actions)->length);
        $this->assertSame(0, $xpath->query('./form[contains(@class, "follow-action")]/button', $actions)->length);
    }

    public function test_recommendations_put_related_categories_first_and_keep_a_discovery_slot(): void
    {
        $story = Confession::factory()->create(['public_id' => (string) Str::uuid(), 'locale' => 'az', 'category_key' => 'family']);
        $titles = [
            'relationships' => 'Yaxın mövzu A',
            'grief' => 'Yaxın mövzu B',
            'life-changes' => 'Yaxın mövzu C',
            'work' => 'Kəşf mövzusu',
        ];
        foreach ($titles as $category => $title) {
            Confession::factory()->create(['public_id' => (string) Str::uuid(), 'locale' => 'az', 'category_key' => $category, 'title' => $title]);
        }

        $response = $this->get('/az/confession/'.$story->public_id)->assertOk();
        $document = new \DOMDocument;
        @$document->loadHTML('<?xml encoding="UTF-8">'.$response->getContent());
        $links = (new \DOMXPath($document))->query('//section[@aria-labelledby="recommended-heading"]//a');

        $this->assertSame(3, $links->length);
        $this->assertContains(trim($links->item(0)->textContent), array_slice($titles, 0, 3));
        $this->assertContains(trim($links->item(1)->textContent), array_slice($titles, 0, 3));
        $this->assertNotSame($links->item(0)->textContent, $links->item(1)->textContent);
        $this->assertSame($titles['work'], trim($links->item(2)->textContent));
    }

    public function test_recommendations_prefer_matching_titles_and_replace_only_the_read_story(): void
    {
        $source = Confession::factory()->create([
            'public_id' => (string) Str::uuid(), 'locale' => 'az', 'category_key' => 'family', 'title' => 'Köhnə məktub',
        ]);
        $matching = Confession::factory()->create([
            'public_id' => (string) Str::uuid(), 'locale' => 'az', 'category_key' => 'relationships', 'title' => 'Məktub tapdım',
        ]);
        $alternative = Confession::factory()->create([
            'public_id' => (string) Str::uuid(), 'locale' => 'az', 'category_key' => 'relationships', 'title' => 'İlk görüş', 'unique_read_count' => 1500, 'support_count' => 15,
        ]);
        foreach (['grief', 'work'] as $category) {
            Confession::factory()->create(['public_id' => (string) Str::uuid(), 'locale' => 'az', 'category_key' => $category]);
        }

        $path = '/az/confession/'.$source->public_id;
        $this->get($path)->assertOk()->assertSee($matching->title)->assertDontSee($alternative->title);
        $saved = session('confession_recommendations')[$source->id];

        $this->get('/az/confession/'.$matching->public_id)->assertOk();
        $this->get($path)->assertOk()->assertSee($alternative->title)->assertDontSee($matching->title);
        $new = session('confession_recommendations')[$source->id];

        $this->assertSame(array_values(array_diff($saved, [$matching->id])), array_slice($new, 0, 2));
        $this->assertSame($alternative->id, $new[2]);
        $this->get($path)->assertOk();
        $this->assertSame($new, session('confession_recommendations')[$source->id]);
    }

    public function test_recommendations_respect_saved_choices_across_origins(): void
    {
        $reader = Confession::factory()->create(['origin' => 'guest']);
        $fiction = Confession::factory()->create(['origin' => 'ai']);
        $humanOption = Confession::factory()->create(['origin' => 'staff', 'category_key' => 'work', 'title' => 'Synthetic human option']);
        $aiOption = Confession::factory()->create(['origin' => 'ai', 'category_key' => 'work', 'title' => 'Synthetic fiction option']);
        $this->withSession(['confession_recommendations' => [
            $reader->id => [$aiOption->id], $fiction->id => [$humanOption->id],
        ]]);
        $this->get('/az/confession/'.$reader->public_id)->assertOk()->assertSee($aiOption->title)->assertDontSee($humanOption->title);
        $this->get('/az/confession/'.$fiction->public_id)->assertOk()->assertSee($humanOption->title)->assertDontSee($aiOption->title);
    }

    public function test_recommendations_use_bounded_aggregates_on_title_ties_and_preserve_unread_priority(): void
    {
        $story = Confession::factory()->create();
        $options = ['category_key' => 'work', 'origin' => 'guest'];
        $first = Confession::factory()->create($options + ['title' => 'Synthetic option A', 'support_count' => 1]);
        $second = Confession::factory()->create($options + ['title' => 'Synthetic option B', 'support_count' => 1, 'unique_read_count' => 70]);
        $third = Confession::factory()->create($options + ['title' => 'Synthetic option C', 'support_count' => 10]);
        $path = '/az/confession/'.$story->public_id;
        $this->get($path, ['Sec-Purpose' => 'prefetch'])->assertOk()->assertSessionMissing('confession_recommendations');
        $this->get($path)->assertOk()->assertSee($third->title)->assertDontSee($second->title)->assertDontSee($first->title);
        $this->get('/az/confession/'.$third->public_id)->assertOk();
        $this->get($path)->assertOk()->assertSee($second->title)->assertDontSee($third->title)->assertDontSee($first->title);
        $first->update(['support_count' => 50]);
        $this->get($path)->assertOk()->assertSee($second->title)->assertDontSee($first->title);
    }

    public function test_pool_reserves_recent_slots_then_fills_with_supported_stories_within_the_limit(): void
    {
        config(['cache.default' => 'array', 'lavbe.recommendation_pool_per_category' => 4]);
        Cache::flush();
        $source = Confession::factory()->create();
        $ids = [];
        for ($i = 0; $i < 12; $i++) {
            $candidate = Confession::factory()->create([
                'category_key' => 'work', 'published_at' => now()->subDays($i), 'support_count' => $i,
            ]);
            $ids[] = $candidate->id;
        }
        $this->get('/az/confession/'.$source->public_id)->assertOk();
        $pool = Cache::get('lavbe:recommendations:v4:az:4');
        $this->assertSame([$ids[0], $ids[1], $ids[11], $ids[10]], $pool['work']);
        $this->assertSame([$ids[11]], session('confession_recommendations')[$source->id]);
    }

    public function test_recommendation_pool_is_cached_but_hidden_candidates_are_rechecked(): void
    {
        config(['cache.default' => 'array']);
        Cache::flush();
        $story = Confession::factory()->create([
            'public_id' => (string) Str::uuid(), 'locale' => 'az', 'category_key' => 'family', 'title' => 'Cache target story',
        ]);
        $candidate = Confession::factory()->create([
            'public_id' => (string) Str::uuid(), 'locale' => 'az', 'category_key' => 'work', 'title' => 'Cached candidate story',
        ]);
        $rankingQueries = 0;
        DB::listen(function ($query) use (&$rankingQueries): void {
            if (str_contains($query->sql, 'recommendation_candidates')) {
                $this->assertStringNotContainsString('row_number()', strtolower($query->sql));
                $this->assertSame(2 * count(config('lavbe.recommendation_related_categories')), substr_count(strtolower($query->sql), 'limit '));
                $rankingQueries++;
            }
        });

        $this->get('/az/confession/'.$story->public_id)->assertOk()->assertSee('Cached candidate story');
        $this->assertSame(1, $rankingQueries);

        $candidate->forceFill(['status' => 'hidden'])->save();
        $this->get('/az/confession/'.$story->public_id)->assertOk()->assertDontSee('Cached candidate story');
        $this->assertSame(1, $rankingQueries, 'The category ranking should be served from cache on the second detail request.');
    }

    public function test_feed_sort_tabs_have_distinct_icons_and_equal_grid_columns(): void
    {
        $response = $this->get('/az')->assertOk()
            ->assertSee('icons/lucide/sparkles.svg')
            ->assertSee('icons/lucide/calendar-days.svg')
            ->assertSee('icons/lucide/flame.svg')
            ->assertSee(__('lavbe.sort_new'))
            ->assertSee(__('lavbe.sort_weekly'))
            ->assertSee(__('lavbe.sort_popular'));

        $document = new \DOMDocument;
        @$document->loadHTML('<?xml encoding="UTF-8">'.$response->getContent());
        $xpath = new \DOMXPath($document);
        $tabs = $xpath->query('//a[contains(concat(" ", normalize-space(@class), " "), " sort-link ")]');
        $this->assertSame(3, $tabs->length);
        foreach ($tabs as $tab) {
            $this->assertSame(1, $xpath->query('./span[1][contains(concat(" ", normalize-space(@class), " "), " icon ")]', $tab)->length);
            $this->assertSame(1, $xpath->query('./span[2]', $tab)->length);
        }
        $this->assertSame(3, substr_count($response->getContent(), 'class="sort-link'));
        $this->assertStringContainsString('grid-template-columns: repeat(3, minmax(0, 1fr))', file_get_contents(resource_path('css/app.css')));
        $this->assertStringContainsString('flex-direction: row', file_get_contents(resource_path('css/app.css')));
    }
}
