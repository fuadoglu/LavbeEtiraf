<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ConfessionContinuation;
use App\Models\User;
use App\Support\Lavbe\LocaleRegistry;
use Dom\HTMLDocument;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Vite;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class UiFoundationTest extends TestCase
{
    use RefreshDatabase;

    public function test_error_pages_keep_the_local_language_status_and_safe_return_link(): void
    {
        foreach ([
            403 => 'ui.forbidden', 405 => 'ui.request_failed', 410 => 'ui.gone',
            419 => 'ui.session_expired', 422 => 'ui.request_failed', 429 => 'guest.write_too_many',
            500 => 'ui.service_unavailable', 503 => 'ui.service_unavailable',
        ] as $code => $key) {
            $path = '/az/test-error-'.$code;
            Route::get($path, fn () => abort($code, 'private exception detail'));
            $this->get($path)->assertStatus($code)
                ->assertSee('lang="az"', false)->assertSee(__('ui.back', [], 'az'))
                ->assertSee(__($key, [], 'az'))->assertSee('noindex,nofollow', false)
                ->assertDontSee('private exception detail');
        }
    }

    public function test_password_and_preference_pages_avoid_redundant_actions(): void
    {
        config(['analytics.unique_read_tracking_enabled' => true]);
        $this->get('/az/account/password/forgot')->assertNotFound();
        $this->get('/az/account/password/reset/example')->assertNotFound();
        $this->get('/az/legal/cookies')->assertOk()
            ->assertSee('reader-consent-settings-title')->assertDontSee('reader-consent-banner-title');
    }

    public function test_page_favicons_follow_reader_navigation_and_keep_the_brand_fallback(): void
    {
        $story = Confession::factory()->create();
        foreach ([
            '/az/search' => 'search',
            '/de/write' => 'pen-line',
            '/pt-br/supported' => 'heart',
            '/az/my/device' => 'user-round',
            '/az/moderation/setup' => 'shield-check',
            '/az/confession/'.$story->public_id.'/comment' => 'message-circle',
            '/az/report/confession/'.$story->public_id => 'message-circle',
            '/az/legal/report/confession/'.$story->public_id => 'triangle-alert',
            '/az/moderation/login' => 'shield-check',
        ] as $path => $icon) {
            $this->assertPageFavicon($this->get($path)->assertOk(), $icon);
        }

        foreach (['/az/', '/de/legal/community'] as $path) {
            $this->get($path)->assertOk()
                ->assertSee('href="http://localhost/icons/lavbe-feather.svg" sizes="any"', false)
                ->assertSee('<link rel="icon" type="image/png" href="http://localhost/icons/lavbe-feather-192.png" sizes="192x192">', false)
                ->assertDontSee('icons/page-favicons/', false);
        }
        $this->get('/az/an-unknown-page')->assertNotFound()->assertSee('icons/lavbe-feather.svg', false);
    }

    public function test_favicons_follow_active_account_and_moderation_sections(): void
    {
        $admin = User::factory()->create();
        $admin->moderatorGrants()->create(['role' => 'admin', 'locale' => '*', 'is_active' => true, 'reason' => 'Synthetic favicon test']);
        $admin->moderatorMfa()->create(['confirmed_at' => now()]);
        $this->actingAs($admin)->withSession(['moderator.mfa_verified_at' => time(), 'moderator.mfa_user_id' => $admin->id]);

        foreach ([
            '/az/my' => 'user-round',
            '/az/my?section=comments' => 'user-round',
            '/az/moderation' => 'book-open',
            '/az/moderation/participation' => 'message-circle',
            '/az/moderation/reports' => 'triangle-alert',
            '/az/moderation/appeals' => 'route',
            '/az/moderation/write' => 'pen-line',
            '/az/moderation/bulk-write' => 'layers',
            '/az/moderation/audit' => 'calendar-days',
            '/az/moderation/grants' => 'users-round',
            '/az/moderation/settings' => 'settings-2',
            '/az/moderation/profile' => 'user-round',
        ] as $path => $icon) {
            $this->assertPageFavicon($this->get($path)->assertOk(), $icon);
        }
    }

    public function test_feed_tab_favicons_preserve_the_home_and_category_icons(): void
    {
        foreach (array_column(app(LocaleRegistry::class)->all(), 'segment') as $locale) {
            $this->post('/az/language', ['locale' => $locale, 'return_to' => '/az'])->assertRedirect('/'.$locale);
            $this->get('/'.$locale)->assertOk()->assertSeeInOrder([
                '<link rel="icon" type="image/png" href="http://localhost/icons/lavbe-feather-192.png" sizes="192x192">',
                '<link rel="icon" type="image/svg+xml" href="http://localhost/icons/lavbe-feather.svg" sizes="any">',
            ], false)->assertDontSee('icons/page-favicons/', false);

            $this->post('/az/language', ['locale' => $locale, 'return_to' => '/az?sort=new'])->assertRedirect('/'.$locale);
            $this->get('/'.$locale.'?sort=new')->assertStatus(301)->assertRedirect('/'.$locale);
            foreach (['weekly' => 'calendar-days', 'popular' => 'flame'] as $sort => $icon) {
                $this->post('/az/language', ['locale' => $locale, 'return_to' => '/az?sort='.$sort])
                    ->assertRedirect('/'.$locale.'?sort='.$sort);
                $this->assertPageFavicon($this->get('/'.$locale.'?sort='.$sort)->assertOk(), $icon);
                $this->get('/'.$locale.'/topics/family?sort='.$sort)->assertOk()
                    ->assertSee('<link rel="icon" type="image/svg+xml" href="http://localhost/icons/lucide/house.svg" sizes="any">', false)
                    ->assertDontSee('icons/page-favicons/', false);
            }
        }
    }

    public function test_category_headings_only_load_their_own_decorative_sketches(): void
    {
        foreach (['/az', '/az/search'] as $path) {
            $this->get($path)->assertOk()->assertDontSee('data-category-art')->assertDontSee('category-sketch');
        }

        $sketches = [];
        foreach (app(LocaleRegistry::class)->catalog()['categories'] as $topic) {
            $key = $topic['key'];
            $pair = [];
            foreach (['left', 'right'] as $side) {
                $path = "images/category-art/{$key}-{$side}.webp";
                $sketches[] = hash_file('sha256', resource_path($path));
                $pair[] = Vite::asset('resources/'.$path);
            }
            $this->get("/az/fiction/{$key}")->assertStatus(301)->assertRedirect("/az/topics/{$key}");
            $page = $this->get("/az/topics/{$key}")->assertOk()
                ->assertSee('data-category-art="'.$key.'"', false)->assertSee($topic['labels']['az']);
            $document = HTMLDocument::createFromString($page->getContent(), LIBXML_NOERROR, 'UTF-8');
            $images = $document->querySelectorAll('[data-category-art] > img');
            $this->assertCount(2, $images);
            foreach ($images as $index => $image) {
                $this->assertSame($pair[$index], $image->getAttribute('src'));
                $this->assertSame('', $image->getAttribute('alt'));
            }
        }
        $this->assertCount(24, array_unique($sketches));
    }

    private function assertPageFavicon(TestResponse $response, string $icon): void
    {
        $png = 'icons/page-favicons/'.$icon.'.png';
        $this->assertSame([32, 32, IMAGETYPE_PNG], array_slice(getimagesize(public_path($png)), 0, 3));
        $this->assertFileExists(public_path('icons/lucide/'.$icon.'.svg'));
        $response->assertSee('<link rel="icon" type="image/png" href="http://localhost/'.$png.'" sizes="32x32">', false)
            ->assertSee('<link rel="icon" type="image/svg+xml" href="http://localhost/icons/lucide/'.$icon.'.svg" sizes="any">', false)
            ->assertDontSee('href="http://localhost/icons/lavbe-feather.svg" sizes="any"', false)
            ->assertSee('rel="apple-touch-icon" href="http://localhost/icons/lavbe-feather-192.png"', false);
    }

    public function test_populated_feed_keeps_the_heading_and_topic_and_sort_controls_before_the_stories(): void
    {
        Confession::factory()->create(['locale' => 'az', 'title' => 'İlk etiraf başlığı']);

        $html = $this->get('/az/')->assertOk()
            ->assertSee('feed-page', false)
            ->assertSee('feed-topic-picker-mobile', false)
            ->assertSee('Mövzular', false)
            ->assertSee('aria-label="Etirafın mövzusu"', false)
            ->getContent();

        $this->assertStringNotContainsString('Başqalarının yazdıqlarını oxu.', $html);
        $this->assertStringContainsString('line-clamp: 3', file_get_contents(resource_path('css/app.css')));
        $this->assertLessThan(strpos($html, 'class="sort-panel"'), strpos($html, 'feed-heading--populated'));
        $this->assertStringContainsString('İlk etiraf başlığı', $html);
        $this->assertSame(26, substr_count($html, '<a class="topic-chip'));
        $this->assertStringContainsString('class="feed-topic-picker feed-topic-picker-mobile"', $html);
        $this->assertStringContainsString('.feed-topic-picker-mobile:not([open]) > .topic-panel { display: none; }', file_get_contents(resource_path('css/app.css')));
        $this->assertStringContainsString('class="sort-label-full"', $html);
        $this->assertStringContainsString('class="sort-label-short"', $html);
        $this->assertStringContainsString('.sort-label-full { display: none; } .sort-label-short { display: inline; }', file_get_contents(resource_path('css/app.css')));
        $this->assertStringNotContainsString('Unikal oxunuş: 0', $html);
    }

    public function test_story_preview_has_separate_read_and_topic_links_and_a_stable_decorative_mark(): void
    {
        $story = Confession::factory()->create(['locale' => 'az', 'category_key' => 'family']);
        $path = '/az/confession/'.$story->public_id;
        $html = $this->get('/az?sort=popular')->assertOk()->getContent();
        $document = new \DOMDocument;
        @$document->loadHTML('<?xml encoding="UTF-8">'.$html);
        $xpath = new \DOMXPath($document);
        $card = $xpath->query('//article[@class="story-card"]')->item(0);
        $this->assertNotNull($card);
        $this->assertSame(2, $xpath->query('.//a', $card)->length);
        $this->assertStringEndsWith($path, $xpath->evaluate('string(.//h2/a/@href)', $card));
        $this->assertStringEndsWith('/az/topics/family?sort=popular', $xpath->evaluate('string(.//a[@class="story-topic"]/@href)', $card));
        $this->assertSame($story->author_alias, $xpath->evaluate('string(.//bdi)', $card));
        $scene = $xpath->evaluate('string(.//span[@aria-hidden="true" and @class="valley-mark"]/@data-scene)', $card);
        $this->assertMatchesRegularExpression('/^[0-8]$/', $scene);
        $this->get($path)->assertOk()->assertSee('data-scene="'.$scene.'"', false);
        $this->get('/az/topics/family?sort=popular')->assertOk()
            ->assertSee($path)->assertDontSee('class="story-topic"', false);
    }

    public function test_confession_writing_starts_with_the_story_and_keeps_public_name_opt_in(): void
    {
        $html = $this->get('/az/write')->assertOk()
            ->assertSee(__('guest.write_anonymous', [], 'az'))
            ->assertSee('autocomplete="off"', false)
            ->getContent();

        $body = strpos($html, 'id="body"');
        $title = strpos($html, 'id="title"');
        $author = strpos($html, 'id="author_display_name"');
        $options = strpos($html, 'class="sharing-options"');
        $this->assertNotFalse($body);
        $this->assertNotFalse($title);
        $this->assertNotFalse($author);
        $this->assertNotFalse($options);
        $this->assertTrue($body < $title && $title < $options && $options < $author);
        $this->assertStringNotContainsString('autocomplete="name"', $html);
        $this->assertStringContainsString('data-character-count', $html);
        $this->assertStringContainsString('>6000</output>', $html);
        $this->assertStringNotContainsString('<details class="sharing-options"', $html);
        $this->assertStringContainsString('<section class="sharing-options"', $html);
        $this->assertStringContainsString('name="age_confirmed"', $html);
        $this->assertStringContainsString('name="remember_device"', $html);
    }

    public function test_feed_hides_empty_zero_read_footer_and_shows_approved_activity(): void
    {
        $empty = Confession::factory()->create(['locale' => 'az', 'title' => 'Sakit etiraf']);
        $active = Confession::factory()->create([
            'public_id' => (string) Str::uuid(), 'locale' => 'az', 'title' => 'Davam edən etiraf',
            'unique_read_count' => 3, 'support_count' => 2,
        ]);
        $comment = $active->comments()->create([
            'public_id' => (string) Str::uuid(), 'status' => 'public', 'author_alias' => 'Lavbe #AABBCCDD',
            'body' => 'Synthetic approved comment.', 'published_at' => now(),
        ]);
        $revision = $comment->revisions()->create(['revision' => 1, 'body' => 'Synthetic approved comment.', 'status' => 'approved']);
        $comment->forceFill(['public_revision_id' => $revision->id])->save();
        $reply = $active->comments()->create([
            'public_id' => (string) Str::uuid(), 'parent_comment_id' => $comment->id,
            'status' => 'public', 'author_alias' => 'Lavbe #AABBCCDE',
            'body' => 'Synthetic public reply.', 'published_at' => now(),
        ]);
        $replyRevision = $reply->revisions()->create(['revision' => 1, 'body' => $reply->body, 'status' => 'approved']);
        $reply->forceFill(['public_revision_id' => $replyRevision->id])->save();
        $hidden = $active->comments()->create([
            'public_id' => (string) Str::uuid(), 'status' => 'hidden', 'author_alias' => 'Lavbe #AABBCCDF',
            'body' => 'Synthetic hidden comment.', 'published_at' => now(),
        ]);
        $hiddenRevision = $hidden->revisions()->create(['revision' => 1, 'body' => $hidden->body, 'status' => 'approved']);
        $hidden->forceFill(['public_revision_id' => $hiddenRevision->id])->save();
        $continuation = ConfessionContinuation::query()->create([
            'confession_id' => $active->id, 'public_id' => (string) Str::uuid(), 'status' => 'public',
            'body' => 'Synthetic continuation.', 'published_at' => now(),
        ]);
        $continuationRevision = $continuation->revisions()->create(['revision' => 1, 'body' => 'Synthetic continuation.', 'status' => 'approved']);
        $continuation->forceFill(['public_revision_id' => $continuationRevision->id])->save();

        $html = $this->get('/az/')->assertOk()->getContent();
        $this->assertStringNotContainsString('Unikal oxunuş: 0', $html);
        $this->assertStringContainsString('1 rəy', $html);
        $this->assertStringContainsString('aria-label="Dəstək sayı: 2"', $html);
        $this->assertStringContainsString('aria-label="Unikal oxunuş: 3"', $html);
        $this->assertStringNotContainsString('aria-label="2 rəy"', $html);
        $this->assertStringContainsString('Müəllif davamını yazıb', $html);
        $this->assertStringNotContainsString('story-card-footer', substr($html, strpos($html, 'Sakit etiraf'), strpos($html, 'Davam edən etiraf') - strpos($html, 'Sakit etiraf')));

        $this->get('/az/confession/'.$active->public_id)->assertOk()
            ->assertSee('aria-label="Unikal oxunuş: 3"', false)
            ->assertSee('aria-label="1 rəy"', false)
            ->assertSee('aria-label="Dəstək sayı: 2"', false)
            ->assertDontSee('Synthetic hidden comment.');
    }

    public function test_confession_detail_puts_story_before_read_count_and_localizes_its_date(): void
    {
        $confession = Confession::factory()->create([
            'locale' => 'az',
            'public_id' => (string) Str::uuid(),
            'body' => "First paragraph.\r\n   \r\nSecond paragraph with <b>literal text</b>.\nAnother line.",
        ]);
        $continuation = ConfessionContinuation::query()->create([
            'confession_id' => $confession->id,
            'public_id' => (string) Str::uuid(),
            'status' => 'public',
            'body' => 'Approved synthetic author continuation.',
            'published_at' => now(),
        ]);
        $continuationRevision = $continuation->revisions()->create([
            'revision' => 1,
            'body' => 'Approved synthetic author continuation.',
            'status' => 'approved',
        ]);
        $continuation->forceFill(['public_revision_id' => $continuationRevision->id])->save();

        $html = $this->get('/az/confession/'.$confession->public_id)->assertOk()
            ->assertSee($confession->published_at->locale('az')->translatedFormat('j F Y'), false)
            ->assertSee('<p>First paragraph.</p>', false)
            ->assertSee('<p>Second paragraph with &lt;b&gt;literal text&lt;/b&gt;.<br />', false)
            ->assertSee('Approved synthetic author continuation.')
            ->getContent();

        $title = strpos($html, 'id="confession-title"');
        $body = strpos($html, 'class="confession-body"');
        $reads = strpos($html, 'confession-stats');
        $continuation = strpos($html, 'Approved synthetic author continuation.');
        $actions = strpos($html, 'class="confession-actions');
        $this->assertTrue($title < $body && $body < $reads && $reads < $continuation && $continuation < $actions);
        $this->assertStringNotContainsString('story-meta">Ailə', $html);
    }

    public function test_language_menu_precedes_the_three_header_icons(): void
    {
        foreach (['/az', '/az/topics/family', '/az/search'] as $path) {
            $html = $this->get($path)->assertOk()->getContent();
            $this->assertSame(1, substr_count($html, 'class="icon-button header-search"'));
            $this->assertStringNotContainsString('class="button button-secondary feed-search"', $html);
            $this->assertStringContainsString('data-language-search hidden disabled', $html);
            $this->assertSame(17, substr_count($html, 'data-language-option '));
            $language = strpos($html, 'class="language-menu"');
            $search = strpos($html, 'class="icon-button header-search"');
            $supported = strpos($html, 'class="icon-button header-supported"');
            $theme = strpos($html, 'class="icon-button theme-button"');
            $this->assertNotFalse($language);
            $this->assertNotFalse($search);
            $this->assertNotFalse($supported);
            $this->assertNotFalse($theme);
            $this->assertTrue($language < $search && $search < $supported && $supported < $theme);
        }
    }

    public function test_public_form_labels_and_descriptions_reference_existing_controls(): void
    {
        $confession = Confession::factory()->create(['public_id' => (string) Str::uuid()]);
        foreach ([
            '/az/write',
            '/az/my',
            '/az/moderation/setup',
            '/az/moderation/login',
            '/az/my/'.$confession->public_id.'/recover',
            '/az/report/confession/'.$confession->public_id,
            '/az/confession/'.$confession->public_id,
        ] as $path) {
            $response = $this->get($path);
            $this->assertSame(200, $response->status(), $path);
            $html = $response->getContent();
            $document = new \DOMDocument;
            @$document->loadHTML('<?xml encoding="UTF-8">'.$html);
            $xpath = new \DOMXPath($document);
            $ids = [];
            foreach ($xpath->query('//*[@id]') as $element) {
                $id = $element->getAttribute('id');
                $this->assertArrayNotHasKey($id, $ids, $path.' duplicates '.$id);
                $ids[$id] = $element->tagName;
            }
            foreach ($xpath->query('//label[@for]') as $label) {
                $target = $label->getAttribute('for');
                $this->assertContains($ids[$target] ?? null, ['input', 'select', 'textarea'], $path.' label '.$target);
            }
            foreach ($xpath->query('//*[@aria-describedby]') as $element) {
                foreach (explode(' ', $element->getAttribute('aria-describedby')) as $id) {
                    $this->assertArrayHasKey($id, $ids, $path.' missing description '.$id);
                }
            }
        }
    }

    public function test_error_and_shared_component_copy_is_localized_in_every_locale(): void
    {
        foreach (app(LocaleRegistry::class)->all() as $locale) {
            $code = $locale['code'];
            foreach (['forbidden', 'session_expired', 'gone', 'request_failed', 'service_unavailable'] as $key) {
                $this->assertTrue(app('translator')->hasForLocale('ui.'.$key, $code), $code.' ui.'.$key);
            }
            $this->get('/'.$locale['segment'].'/topics/does-not-exist')
                ->assertNotFound()
                ->assertSee(__('ui.missing', [], $code))
                ->assertSee(__('ui.back', [], $code))
                ->assertSee('icons/lavbe-logo.svg')
                ->assertSee('/'.$locale['segment'].'/legal/terms')
                ->assertDontSee('Lavbe · '.__('lavbe.feed_title', [], $code));
            $this->view('components.feed-skeleton')
                ->assertSee(__('ui.loading', [], $code))
                ->assertDontSee('ui.loading');
            $this->view('components.dialog', ['id' => 'synthetic-dialog', 'title' => 'Synthetic title', 'slot' => ''])
                ->assertSee(__('ui.close', [], $code))
                ->assertDontSee('ui.close');
        }
    }

    public function test_feed_pages_normalize_first_page_and_reject_invalid_or_empty_pages(): void
    {
        foreach (['/az/', '/az/topics/family'] as $path) {
            $response = $this->get($path.'?page=1&sort=weekly');
            $response->assertStatus(301);
            $location = $response->headers->get('Location');
            $this->assertStringNotContainsString('page=', $location);
            $this->assertStringContainsString('sort=weekly', $location);
            foreach (['0', '-1', 'abc', '1.5', '999999999999999999999999', '2', 'page[]=1'] as $page) {
                $query = str_contains($page, '=') ? $page : 'page='.$page;
                $this->get($path.'?'.$query)->assertNotFound();
            }
        }
    }

    protected function setUp(): void
    {
        parent::setUp();
        config(['session.driver' => 'array']);
    }

    public function test_home_page_keeps_the_global_empty_feed_message(): void
    {
        $response = $this->get('/');
        $this->assertSame('en', app()->getLocale());
        $response->assertRedirect('/en/');

        $this->get('/az/')
            ->assertOk()
            ->assertSee('Hələ dərc olunmuş etiraf yoxdur');
    }

    public function test_topic_page_uses_the_shared_feed_layout_and_selected_filter(): void
    {
        $this->get('/az/topics/family')
            ->assertOk()
            ->assertSee('Ailə')
            ->assertSee('aria-current="page"', false)
            ->assertSee('Bu mövzuda hələ etiraf yoxdur.')
            ->assertSee('name="viewport"', false);
    }

    public function test_unknown_topic_uses_the_styled_not_found_screen(): void
    {
        $this->get('/az/topics/not-a-category')
            ->assertNotFound()
            ->assertSee('Səhifə tapılmadı')
            ->assertSee('Etiraflara qayıt');
    }

    public function test_unknown_route_keeps_the_localized_404_when_reader_consent_is_enabled(): void
    {
        config(['analytics.unique_read_tracking_enabled' => true]);

        $this->get('/az/missing-route')
            ->assertNotFound()
            ->assertSee('Səhifə tapılmadı')
            ->assertSee('/az/reader-consent', false);
    }

    public function test_search_preserves_supplementary_characters_up_to_the_code_point_limit(): void
    {
        $form = $this->get('/az/search')->assertOk()->getContent();
        $this->assertStringContainsString(__('lavbe.search_limit', ['limit' => config('lavbe.limits.search_query')], 'az'), $form);
        $this->assertStringContainsString('data-search-limit="120"', $form);
        $this->assertDoesNotMatchRegularExpression('/<input[^>]*id="feed-search"[^>]*maxlength=/i', $form);
        foreach ([str_repeat('𠮷', 61), str_repeat('a', 119).'𠮷', str_repeat('𠮷', 120)] as $term) {
            $this->post('/az/search', ['q' => $term])->assertOk()
                ->assertSee('name="q" value="'.$term.'"', false)
                ->assertHeader('Referrer-Policy', 'no-referrer')
                ->assertHeaderMissing('Location');
        }

        $this->post('/az/search', ['q' => str_repeat('𠮷', 121)])->assertStatus(422)
            ->assertHeader('Referrer-Policy', 'no-referrer')
            ->assertHeaderMissing('Location');
    }

    public function test_search_query_limit_is_configurable_on_the_server(): void
    {
        config(['lavbe.limits.search_query' => 5]);

        $this->get('/en/search')->assertOk()->assertSee('pattern="\s*[\s\S]{0,5}\s*"', false);
        $this->post('/en/search', ['q' => str_repeat('𠮷', 5)])->assertOk();
        $this->post('/en/search', ['q' => str_repeat('𠮷', 6)])->assertStatus(422);
        $this->post('/en/search', ['q' => '12345'])->assertOk();
        $this->post('/en/search', ['q' => '123456'])->assertStatus(422);
    }

    public function test_staff_and_reader_load_separate_styles_and_matching_browser_palettes(): void
    {
        $console = Vite::asset('resources/css/staff.css');
        $reader = Vite::asset('resources/css/lavbe.css');

        foreach (['/az/moderation/login', '/de/moderation/login', '/_ui/admin-preview'] as $url) {
            $this->get($url)->assertOk()
                ->assertSee($console)->assertDontSee($reader)
                ->assertSee('data-day="'.config('staff-theme.day.page').'" data-night="'.config('staff-theme.night.page').'"', false)
                ->assertSee('--theme-day-action:'.config('staff-theme.day.action'), false)
                ->assertSee('--theme-night-action:'.config('staff-theme.night.action'), false)
                ->assertDontSee('class="site-footer"', false);
        }

        $this->get('/az')->assertOk()
            ->assertSee($reader)->assertDontSee($console)
            ->assertSee('data-day="'.config('theme.day.page').'" data-night="'.config('theme.night.page').'"', false)
            ->assertSee('class="site-footer"', false)
            ->assertDontSee('class="workspace-account"', false);
    }

    public function test_admin_preview_is_synthetic_and_is_not_exposed_as_an_admin_route(): void
    {
        $this->get('/_ui/admin-preview')
            ->assertOk()
            ->assertSee(__('ui.preview'))
            ->assertSee(__('ui.preview_hint'));

        $this->get('/admin')->assertNotFound();
    }

    public function test_admin_preview_is_not_available_in_production(): void
    {
        app()->detectEnvironment(fn () => 'production');

        $this->get('/_ui/admin-preview')->assertNotFound();
    }

    public function test_explicit_locale_is_not_overridden_and_language_choice_persists(): void
    {
        $this->withHeaders(['Accept-Language' => 'ja,en;q=0.5'])
            ->get('/az/')
            ->assertOk()
            ->assertSee('<html lang="az"', false);

        $this->post('/az/language', ['locale' => 'tr', 'return_to' => '/az/topics/family?sort=weekly'])
            ->assertRedirect('/tr/topics/family?sort=weekly')
            ->assertCookie('lavbe_locale');

        $this->withCookie('lavbe_locale', 'tr')->get('/')
            ->assertRedirect('/tr/');
    }

    public function test_first_visit_uses_language_then_country_then_english(): void
    {
        $this->withHeaders(['Accept-Language' => 'ja;q=0.9,en;q=0.5'])
            ->get('/')
            ->assertRedirect('/ja/');

        $this->withHeaders(['Accept-Language' => '', 'CF-IPCountry' => 'AZ'])
            ->get('/')
            ->assertRedirect('/az/');

        $this->withHeaders(['Accept-Language' => '', 'CF-IPCountry' => 'XX'])
            ->get('/')
            ->assertRedirect('/en/');
    }

    public function test_language_switch_retains_only_defined_legal_documents_in_every_locale(): void
    {
        foreach (app(LocaleRegistry::class)->all() as $language) {
            $from = $language['segment'];
            $to = $from === 'en' ? 'az' : 'en';
            foreach (['terms', 'community', 'privacy', 'cookies', 'illegal_content', 'data_request', 'operator'] as $page) {
                $this->post("/$from/language", ['locale' => $to, 'return_to' => "/$from/legal/$page?ignore=1"])
                    ->assertStatus(303)
                    ->assertRedirect("/$to/legal/$page");
            }
        }
        foreach (['/az/legal/rights', '/az/legal/unknown_page', '/az/legal/data_request/extra', '//outside.example/az/legal/data_request', '/en/legal/data_request'] as $path) {
            $this->post('/az/language', ['locale' => 'en', 'return_to' => $path])->assertRedirect('/en');
        }
    }

    public function test_language_switch_preserves_the_screen_and_only_valid_feed_filters(): void
    {
        foreach ([
            '/az/topics/family?sort=weekly&page=9&extra=private' => '/tr/topics/family?sort=weekly',
            '/az/?sort=bad&page=4' => '/tr',
            '/az/topics/missing' => '/tr',
            '/az/write' => '/tr/write',
            '/az/moderation/write' => '/tr/moderation/write',
            '/az/legal/privacy' => '/tr/legal/privacy',
            '/az/search?q=private' => '/tr/search',
            '/az/account/password/reset/private-token?email=private' => '/tr',
            '/az/confession/00000000-0000-4000-8000-000000000000' => '/tr',
            'https://external.example/az/write' => '/tr',
            '//external.example/az/write' => '/tr',
        ] as $source => $destination) {
            $this->post('/az/language', ['locale' => 'tr', 'return_to' => $source])
                ->assertStatus(303)
                ->assertRedirect($destination);
        }

        $this->post('/az/language', ['locale' => 'az', 'return_to' => '/az/topics/family?sort=weekly&page=2'])
            ->assertStatus(303)
            ->assertRedirect('/az/topics/family?sort=weekly&page=2');
    }

    public function test_feed_renders_only_public_same_locale_records_in_twelve_item_pages(): void
    {
        Confession::factory()->count(13)->create(['locale' => 'az']);
        Confession::factory()->create(['locale' => 'en', 'title' => 'Other locale story']);
        Confession::factory()->create(['locale' => 'az', 'status' => 'draft', 'title' => 'Private draft']);

        $this->get('/az/')
            ->assertOk()
            ->assertDontSee('Other locale story')
            ->assertDontSee('Private draft')
            ->assertSee('Növbəti səhifə')
            ->assertSee('pagination-number', false)
            ->assertSee('Sınaq hekayəsi');

        $this->get('/az/?page=2')
            ->assertOk()
            ->assertDontSee('<link rel="next"', false)
            ->assertDontSee('<meta name="robots" content="noindex,follow">', false);
    }

    public function test_feed_uses_only_numbered_html_pages_and_cursor_path_is_gone(): void
    {
        $stories = Confession::factory()->count(13)->create(['locale' => 'az']);
        $pageOne = $this->get('/az/?sort=popular')->assertOk();
        $pageTwo = $this->get('/az/?sort=popular&page=2')->assertOk();

        $firstIds = $pageOne->viewData('confessions')->getCollection()->modelKeys();
        $secondIds = $pageTwo->viewData('confessions')->getCollection()->modelKeys();

        $this->assertCount(12, $firstIds);
        $this->assertCount(1, $secondIds);
        $this->assertSame([], array_values(array_intersect($firstIds, $secondIds)));
        $this->assertEqualsCanonicalizing($stories->modelKeys(), [...$firstIds, ...$secondIds]);
        $this->assertStringContainsString('sort=popular&amp;page=2', $pageOne->getContent());
        $this->get('/az/feed-fragment')->assertNotFound();
        $this->assertFalse(Schema::hasColumn('confessions', 'publication_sequence'));
        $this->assertFalse(Schema::hasTable('feed_publications'));
    }

    public function test_search_treats_sql_wildcards_and_escape_marker_as_literal_text(): void
    {
        Confession::factory()->create(['locale' => 'az', 'title' => '100% honest story']);
        Confession::factory()->create(['locale' => 'az', 'title' => '1000 honest story']);
        Confession::factory()->create(['locale' => 'az', 'title' => 'under_score story']);
        Confession::factory()->create(['locale' => 'az', 'title' => 'underXscore story']);
        Confession::factory()->create(['locale' => 'az', 'title' => 'wow! path']);
        Confession::factory()->create(['locale' => 'az', 'title' => 'İstanbul səhəri']);
        Confession::factory()->create(['locale' => 'ja', 'title' => '家族のことを話したい']);

        $this->post('/az/search', ['q' => '100%'])->assertOk()
            ->assertSee('100% honest story')->assertDontSee('1000 honest story');
        $this->post('/az/search', ['q' => 'under_'])->assertOk()
            ->assertSee('under_score story')->assertDontSee('underXscore story');
        $this->post('/az/search', ['q' => 'wow!'])->assertOk()->assertSee('wow! path');
        $this->post('/az/search', ['q' => 'İstanbul'])->assertOk()->assertSee('İstanbul səhəri');
        $this->post('/ja/search', ['q' => '家族'])->assertOk()->assertSee('家族のことを話したい');
        $this->post('/az/search', ['q' => ['not', 'a', 'string']])->assertUnprocessable();
    }

    public function test_search_keeps_the_query_and_ranks_title_matches_first(): void
    {
        Confession::factory()->create(['locale' => 'az', 'title' => 'Dostluq haqqında', 'published_at' => now()->subDay()]);
        Confession::factory()->create(['locale' => 'az', 'title' => 'Təzə etiraf', 'body' => 'Bu dostluq barədədir.']);

        $this->get('/az/search')->assertOk()->assertSee('id="search-topics-title"', false);
        $this->post('/az/search', ['q' => 'dostluq'])->assertOk()
            ->assertSee('name="q" value="dostluq"', false)
            ->assertSeeInOrder(['id="search-results-summary"', 'Dostluq haqqında', 'Təzə etiraf'], false)
            ->assertDontSee('id="search-topics-title"', false);
        $this->post('/az/search', ['q' => 'Nəticəsiz sintetik sorğu'])->assertOk()
            ->assertSee('name="q" value="Nəticəsiz sintetik sorğu"', false)
            ->assertSee(__('lavbe.search_retry_hint', [], 'az'))
            ->assertSee('id="search-topics-title"', false);
    }

    public function test_search_previews_body_matches_as_escaped_text(): void
    {
        Confession::factory()->create([
            'locale' => 'az',
            'body' => str_repeat('Uzaq başlanğıc. ', 35).' <b>İşıqlı küçə</b> yaxın kontekst.',
            'excerpt' => 'Earlier excerpt without any match.',
        ]);

        $this->post('/az/search', ['q' => 'İşıqlı küçə'])->assertOk()
            ->assertSee('&lt;b&gt;<mark>İşıqlı küçə</mark>&lt;/b&gt;', false)
            ->assertSee('yaxın kontekst')
            ->assertDontSee('Earlier excerpt without any match.');
        $this->post('/az/search', ['q' => 'küçə', 'category' => 'unknown'])->assertUnprocessable();
    }

    public function test_search_is_same_locale_posted_and_private_from_cache_and_referrers(): void
    {
        Confession::factory()->create(['locale' => 'az', 'title' => 'İstanbul işıqları']);
        Confession::factory()->create(['locale' => 'en', 'title' => 'İstanbul other language']);
        Confession::factory()->create(['locale' => 'ja', 'title' => '家族のことを話したい']);

        $this->post('/az/search', ['q' => 'İstanbul'])
            ->assertOk()
            ->assertSee('İstanbul işıqları')
            ->assertDontSee('İstanbul other language')
            ->assertHeader('X-Robots-Tag', 'noindex')
            ->assertHeader('Cache-Control', 'no-store, private')
            ->assertHeader('Referrer-Policy', 'no-referrer')
            ->assertSee('name="q" value="İstanbul"', false);
        $this->get('/az/search?q=İstanbul')->assertOk()
            ->assertDontSee('name="q" value="İstanbul"', false);

        $this->post('/ja/search', ['q' => '家族'])
            ->assertOk()
            ->assertSee('家族のことを話したい');
    }
}
