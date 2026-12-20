<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\SiteIntegrationSetting;
use App\Support\Analytics\ExternalTags;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\SubtopicIndex;
use App\Support\Lavbe\Subtopics;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class SubtopicDiscoveryTest extends TestCase
{
    use RefreshDatabase;

    private int $serial = 0;

    private const PATH = '/en/topics/family/mother';

    protected function setUp(): void
    {
        parent::setUp();
        config(['seo.category_min_public_items' => 2, 'seo.subtopic_min_public_items' => 2]);
    }

    private function story(string $locale = 'en', string $key = 'mother', ?string $body = null): Confession
    {
        $number = ++$this->serial;
        $story = Confession::factory()->create([
            'locale' => $locale, 'category_key' => 'family',
            'title' => "Synthetic title $number", 'body' => $body ?? "Synthetic body $number",
        ]);
        app(SubtopicIndex::class)->override($story->id, $story->public_revision_id, $key);

        return $story;
    }

    public function test_first_story_unlocks_reading_but_only_distinct_public_stories_unlock_indexing(): void
    {
        $family = app(LocaleRegistry::class)->category('family');
        $topics = app(Subtopics::class);
        $first = $this->story();
        $duplicate = $this->story(body: $first->body.'!');
        $sibling = $this->story(key: 'father');
        $detail = '/en/confession/'.$first->public_id;
        $url = 'http://localhost'.self::PATH;
        $this->get(self::PATH)->assertOk()->assertSee('noindex,follow')
            ->assertSee('data-category-art="family"', false)
            ->assertDontSee('hreflang=')->assertDontSee('CollectionPage');
        $this->get('/en/topics/family')->assertOk()->assertSee($topics->title('family', 'en'))
            ->assertSee($family['labels']['en'])->assertSee(self::PATH);
        $this->get($detail)->assertOk()->assertSee(self::PATH);
        $this->assertStringNotContainsString(self::PATH, $this->get('/en/sitemap-1.xml')->streamedContent());

        $second = $this->story();
        $this->get('/en/topics/family')->assertOk()->assertSee('href="'.$url.'"', false)
            ->assertSee($topics->label('family', 'mother', 'en'))->assertSee('/en/topics/family/father');
        $this->get($detail)->assertOk()->assertSee('href="'.$url.'"', false)->assertSee('"item":"'.$url.'"', false);
        $archive = $this->get(self::PATH)->assertOk()->assertSee($topics->pageTitle('family', 'mother', 'en'))
            ->assertSee($topics->description('family', 'mother', 'en'))
            ->assertSee('icons/category-favicons/'.$family['icon'].'.png')
            ->assertSee('"@type":"CollectionPage"', false)->assertSee('"item":"'.$url.'"', false)
            ->assertSee('href="http://localhost/en/topics/family"', false)
            ->assertSee($first->public_id)->assertSee($second->public_id)
            ->assertDontSee($duplicate->public_id)->assertDontSee($sibling->public_id)
            ->assertDontSee('noindex');
        $this->assertSame(2, $archive->viewData('confessions')->total());
        $this->assertStringContainsString('no-store', $archive->headers->get('Cache-Control'));
        $this->assertStringContainsString('<loc>'.$url.'</loc>', $this->get('/en/sitemap-1.xml')->streamedContent());

        // Simulate a stale index row without invoking the model's cleanup hook.
        DB::table('confessions')->where('id', $second->id)->update(['status' => 'withdrawn']);
        $this->get(self::PATH)->assertOk()->assertSee('noindex,follow')
            ->assertDontSee('hreflang=')->assertDontSee('CollectionPage');
        $this->get($detail)->assertOk()->assertSee(self::PATH);
        $this->get('/en/topics/family')->assertOk()->assertSee(self::PATH);
        DB::table('confessions')->whereIn('id', [$first->id, $duplicate->id])->update(['status' => 'hidden']);
        $this->get(self::PATH)->assertNotFound();
        $this->get('/en/topics/family')->assertOk()->assertDontSee(self::PATH)
            ->assertSee($topics->label('family', 'mother', 'en'));
        $this->assertStringNotContainsString(self::PATH, $this->get('/en/sitemap-1.xml')->streamedContent());
    }

    public function test_every_language_shows_all_topics_as_ideas_on_empty_categories_and_in_the_writing_guide(): void
    {
        $topics = app(Subtopics::class);
        $catalogue = app(LocaleRegistry::class);
        foreach ($catalogue->all() as $language) {
            $root = '/'.$language['segment'];
            $guide = $this->get($root.'/write')->assertOk();
            $seen = 0;
            foreach ($catalogue->catalog()['categories'] as $category) {
                $key = $category['key'];
                $path = $root.'/topics/'.$key;
                $this->get($path.'?sort=new')->assertStatus(301)->assertRedirect($path);
                $page = $this->get($path)->assertOk()->assertSee('noindex,follow')
                    ->assertSee('data-category-art="'.$key.'"', false)
                    ->assertSee($root.'/write?category='.$key)->assertDontSee($path.'/')
                    ->assertSee(trans('topics.ideas', [], $language['code']));
                foreach ($topics->labels($key, $language['code']) as $child => $label) {
                    $this->assertSame($key, $topics->categoryFor($child));
                    $page->assertSee($label)->assertSee($root.'/write?category='.$key.'&subtopic='.$child);
                    $guide->assertSee($label)->assertSee('value="'.$child.'"', false);
                    $seen++;
                }
            }
            $this->assertSame(72, $seen);
        }
    }

    public function test_reading_and_writing_links_preserve_their_context(): void
    {
        $this->story();
        $this->get('/en/topics/family?sort=popular')->assertOk()
            ->assertSee(self::PATH.'?sort=popular')->assertSee('/en/write?category=family');
        $this->get('/en/write?category=family')->assertOk()
            ->assertSee('value="family" selected', false);
        $this->get('/en/write?category=family&subtopic=mother')->assertOk()
            ->assertSee('value="mother" selected', false);
        $this->post('/en/language', ['locale' => 'az', 'return_to' => '/en/write?category=family&subtopic=mother'])
            ->assertRedirect('/az/write?category=family&subtopic=mother');
        $this->post('/en/language', ['locale' => 'az', 'return_to' => '/en/write?category=family&subtopic=divorce'])
            ->assertRedirect('/az/write?category=family');
        $this->get('/en/write?category=unknown')->assertOk()->assertDontSee('value="unknown"', false);
        $this->post('/en/language', ['locale' => 'az', 'return_to' => '/en/write?category=family&extra=1'])
            ->assertRedirect('/az/write?category=family');
        $this->post('/en/language', ['locale' => 'az', 'return_to' => '/en/write?category=unknown'])
            ->assertRedirect('/az/write');
    }

    public function test_stale_assignments_cannot_publish_pending_private_or_mismatched_stories(): void
    {
        $first = $this->story();
        $second = $this->story();
        foreach ([
            ['locale' => 'de'], ['category_key' => 'work'], ['deleted_at' => now()],
            ['published_at' => now()->addDay()], ['public_revision_id' => $first->public_revision_id],
        ] as $change) {
            $story = $this->story();
            DB::table('confessions')->where('id', $story->id)->update($change);
        }
        $pending = $this->story();
        DB::table('confession_revisions')->where('id', $pending->public_revision_id)->update(['status' => 'pending']);
        $this->get(self::PATH)->assertOk()->assertDontSee($pending->public_id)
            ->assertViewHas('confessions', fn ($rows) => $rows->total() === 2
                && $rows->pluck('id')->sort()->values()->all() === [$first->id, $second->id]);
        $this->assertSame(['en' => ['family' => ['mother' => 2]]], app(Subtopics::class)->eligible());
    }

    public function test_hreflang_pagination_sort_and_language_selection_keep_the_correct_scope(): void
    {
        config(['feed.page_size' => 1]);
        foreach (['en', 'pt-BR', 'en', 'pt-BR', 'de'] as $code) {
            $this->story($code);
        }

        $paths = ['en' => self::PATH, 'pt-BR' => '/pt-br/topics/family/mother'];
        foreach ($paths as $path) {
            $base = 'http://localhost'.$path;
            $response = $this->get($path.'?tracking=ignored')->assertOk()
                ->assertSee('rel="canonical" href="'.$base.'"', false)
                ->assertSee('property="og:url" content="'.$base.'"', false)
                ->assertSee('rel="next" href="'.$base.'?page=2"', false)
                ->assertSee('href="'.$base.'?sort=popular"', false)
                ->assertDontSee('hreflang="de"', false);
            $xml = $this->get('/sitemap-'.explode('/', $path)[1].'-1.xml')->assertOk()->streamedContent();
            foreach ($paths + ['x-default' => self::PATH] as $lang => $target) {
                $alternate = 'hreflang="'.$lang.'" href="http://localhost'.$target.'"';
                $response->assertSee($alternate, false);
                $this->assertStringContainsString($alternate, $xml);
            }
            $this->assertStringNotContainsString('/de/topics/family/mother', $xml);
            $this->get($path.'?page=2')->assertOk()->assertDontSee('hreflang=')
                ->assertSee('rel="canonical" href="'.$base.'?page=2"', false)->assertDontSee('noindex');
            $this->get($path.'?sort=popular')->assertOk()->assertSee('noindex,follow')->assertDontSee('hreflang=')
                ->assertSee('rel="canonical" href="'.$base.'"', false)->assertSee('?sort=popular&amp;page=2', false);
        }

        $return = self::PATH.'?sort=popular&page=2&ignore=x';
        foreach (['pt-br' => $paths['pt-BR'].'?sort=popular', 'de' => '/de/topics/family/mother?sort=popular', 'tr' => '/tr'] as $locale => $destination) {
            $this->post('/en/language', ['locale' => $locale, 'return_to' => $return])
                ->assertStatus(303)->assertRedirect($destination);
        }
        $this->post('/en/reader-consent', ['choice' => 'decline', 'return_to' => $return])
            ->assertStatus(303)->assertRedirect(self::PATH.'?sort=popular&page=2');
        $this->get(self::PATH.'?page=1')->assertStatus(301)->assertRedirect(self::PATH);
        foreach (['/en/topics/family/loans', '/en/topics/unknown/mother', '/en/topics/family/other', '/de/topics/family/father',
            self::PATH.'?page=0', self::PATH.'?page=3', self::PATH.'?sort=invalid'] as $bad) {
            $this->get($bad)->assertNotFound();
        }
    }

    public function test_subtopics_never_load_analytics_or_ad_scripts_even_when_the_category_can(): void
    {
        config(['external_tags.ready' => true, 'external_tags.cookiebot_domain_group' => '40000000-0000-4000-8000-000000000001']);
        SiteIntegrationSetting::current()->update([
            'ga4_enabled' => true, 'ga4_measurement_id' => 'G-EXAMPLE',
            'ads_enabled' => true, 'ads_txt_enabled' => true, 'adsense_client_id' => 'ca-pub-1234567890123456',
            'topic_slot_enabled' => true, 'topic_slot_id' => '22222222',
        ]);
        for ($i = 0; $i < 6; $i++) {
            $this->story();
        }
        DB::table('confessions')->update(['ad_review_visibility_version' => DB::raw('visibility_version')]);
        $this->withCookie(ExternalTags::ANALYTICS_COOKIE, 'accepted')->withCookie(ExternalTags::ADS_COOKIE, 'accepted');
        $this->get('/en/topics/family')->assertOk()->assertSee('googletagmanager.com')->assertSee('adsbygoogle');
        $this->get(self::PATH)->assertOk()->assertDontSee('googletagmanager.com')
            ->assertDontSee('adsbygoogle')->assertDontSee('consent.cookiebot.com');
    }

    public function test_localized_qualified_archives_have_reciprocal_html_and_xml_alternates(): void
    {
        config(['seo.category_min_public_items' => 1, 'seo.subtopic_min_public_items' => 1]);
        $topics = app(Subtopics::class);
        $locales = app(LocaleRegistry::class)->all();
        $links = [];
        foreach ($locales as $language) {
            $this->story($language['code']);
            $links[$language['code']] = 'http://localhost/'.$language['segment'].'/topics/family/mother';
        }
        $links['x-default'] = $links['en'];

        foreach ($locales as ['code' => $code, 'segment' => $segment]) {
            $this->get('/'.$segment.'/topics/family')->assertOk()->assertSee($topics->title('family', $code))
                ->assertSee('href="'.$links[$code].'"', false);
            $page = $this->get('/'.$segment.'/topics/family/mother')->assertOk()
                ->assertSee($topics->label('family', 'mother', $code))
                ->assertSee($topics->pageTitle('family', 'mother', $code))
                ->assertSee($topics->description('family', 'mother', $code))
                ->assertSee('rel="canonical" href="'.$links[$code].'"', false);
            $xml = $this->get('/sitemap-'.$segment.'-1.xml')->assertOk()->streamedContent();
            $this->assertStringContainsString('<loc>'.$links[$code].'</loc>', $xml);
            foreach ($links as $lang => $href) {
                $alternate = 'hreflang="'.$lang.'" href="'.$href.'"';
                $page->assertSee($alternate, false);
                $this->assertStringContainsString($alternate, $xml);
            }
        }
    }

    public function test_sitemap_spills_landing_urls_across_parts_without_duplicates_or_missing_stories(): void
    {
        config(['seo.sitemap_max_urls' => 4, 'seo.sitemap_reserved_urls' => 1,
            'seo.category_min_public_items' => 1, 'seo.subtopic_min_public_items' => 1]);
        $expected = ['http://localhost/en', 'http://localhost/en/topics/family'];
        foreach (app(Subtopics::class)->keys('family') as $key) {
            $story = $this->story(key: $key);
            $expected[] = 'http://localhost/en/confession/'.$story->public_id;
            $expected[] = 'http://localhost/en/topics/family/'.$key;
        }
        $index = $this->get('/sitemap.xml')->assertOk()->streamedContent();
        $this->assertSame(4, substr_count($index, '<sitemap>'));
        $actual = [];
        for ($page = 1; $page <= 4; $page++) {
            $xml = $this->get('/sitemap-en-'.$page.'.xml')->assertOk()->streamedContent();
            preg_match_all('#<loc>([^<]+)</loc>#', $xml, $matches);
            $this->assertLessThanOrEqual(4, count($matches[1]));
            array_push($actual, ...$matches[1]);
        }
        $this->assertEqualsCanonicalizing($expected, $actual);
        $this->get('/sitemap-en-5.xml')->assertNotFound();
    }
}
