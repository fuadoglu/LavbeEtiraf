<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Support\Lavbe\LocaleRegistry;
use DOMDocument;
use DOMXPath;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class InternationalDiscoveryTest extends TestCase
{
    use RefreshDatabase;

    public function test_future_and_deleted_public_rows_do_not_leak_to_discovery(): void
    {
        Http::preventStrayRequests();
        $this->freezeTime();
        config(['seo.category_min_public_items' => 1]);
        $live = Confession::factory()->create(['locale' => 'en']);
        $future = Confession::factory()->create(['published_at' => now()->addMinute()]);
        $removed = Confession::factory()->create(['deleted_at' => now()]);
        foreach ([$future, $removed] as $story) {
            $this->get('/az/confession/'.$story->public_id)->assertNotFound();
        }
        $this->get('/az')->assertOk()->assertSee('noindex,follow');
        $this->get('/az/topics/family')->assertOk()->assertSee('noindex,follow');
        $this->get('/en')->assertOk()->assertSee($live->public_id)->assertDontSee('hreflang="az"', false);
        $this->assertStringNotContainsString('sitemap-az-', $this->get('/sitemap.xml')->streamedContent());
        $this->get('/sitemap-az-1.xml')->assertNotFound();

        $this->travel(1)->minute();
        $this->get('/az/confession/'.$future->public_id)->assertOk();
        $this->get('/az')->assertOk()->assertSee($future->public_id)->assertDontSee($removed->public_id);
        $xml = $this->get('/sitemap-az-1.xml')->assertOk()->streamedContent();
        $this->assertStringContainsString($future->public_id, $xml);
        $this->assertStringNotContainsString($removed->public_id, $xml);
        Http::assertNothingSent();
    }

    public function test_all_landing_links_match_the_root_level_sitemaps_and_are_reciprocal(): void
    {
        config(['app.url' => 'https://synthetic.example']);
        $locales = app(LocaleRegistry::class)->all();
        $links = [];
        foreach ($locales as $locale) {
            Confession::factory()->create(['locale' => $locale['code']]);
            $links[$locale['code']] = 'https://synthetic.example/'.$locale['segment'];
        }
        $links['x-default'] = $links['en'];

        $index = $this->get('/sitemap.xml')->assertOk()->streamedContent();
        foreach ($locales as $locale) {
            $path = '/sitemap-'.$locale['segment'].'-1.xml';
            $this->assertStringContainsString('<loc>https://synthetic.example'.$path.'</loc>', $index);
            $this->assertAlternates('/'.$locale['segment'], $links);
            $this->assertSitemapAlternates($path, $links[$locale['code']], $links);
        }
        $this->get('/sitemap-xx-1.xml')->assertNotFound();
        $this->get('/sitemap-en-0.xml')->assertNotFound();
        $this->get('/sitemap-en-2.xml')->assertNotFound();
        $this->get('/sitemap-pt-br-999999999999999999999999.xml')->assertNotFound();
        $this->assertSame($this->get('/sitemap-az-1.xml')->streamedContent(), $this->get('/az/sitemap-1.xml')->streamedContent());
    }

    public function test_a_single_published_story_of_any_origin_enables_the_language_feed(): void
    {
        $az = Confession::factory()->create(['locale' => 'az']);
        $fiction = Confession::factory()->create(['locale' => 'pt-BR', 'origin' => 'ai']);
        Confession::factory()->create(['locale' => 'en', 'status' => 'hidden']);
        Confession::factory()->create(['locale' => 'de'])->publicRevision->update(['status' => 'pending']);
        $links = ['az' => 'http://localhost/az', 'pt-BR' => 'http://localhost/pt-br'];
        $this->assertAlternates('/az', $links);
        $this->assertSitemapAlternates('/sitemap-az-1.xml', $links['az'], $links);
        foreach (['en', 'de'] as $segment) {
            $this->get('/'.$segment)->assertOk()->assertSee('noindex,follow')->assertDontSee('hreflang=', false);
        }
        $this->get('/sitemap-en-1.xml')->assertNotFound();
        $xml = $this->get('/sitemap-pt-br-1.xml')->assertOk()->streamedContent();
        $this->assertStringContainsString('hreflang=', $xml);
        $this->assertStringContainsString('/pt-br/confession/'.$fiction->public_id, $xml);
        $this->assertStringContainsString('<loc>http://localhost/pt-br</loc>', $xml);

        $en = Confession::factory()->create(['locale' => 'en']);
        $links['en'] = $links['x-default'] = 'http://localhost/en';
        $this->assertAlternates('/az', $links);
        $this->assertSitemapAlternates('/sitemap-en-1.xml', $links['en'], $links);
        $en->update(['status' => 'withdrawn']);
        $az->update(['status' => 'withdrawn']);
        $index = $this->get('/sitemap.xml')->assertOk()->streamedContent();
        $this->assertSame(1, substr_count($index, '<sitemap>'));
        $this->assertStringContainsString('/sitemap-pt-br-1.xml', $index);
    }

    public function test_audit_skips_unlisted_empty_maps_but_checks_fiction_only_stories_and_rejects_unreadable_index(): void
    {
        config(['growth.seo_delay_ms' => 0]);
        Http::preventStrayRequests();
        $story = Confession::factory()->create(['locale' => 'az', 'origin' => 'ai']);
        $index = $this->get('/sitemap.xml')->assertOk()->streamedContent();
        $fake = [
            'http://localhost/sitemap.xml' => Http::sequence()->push($index)->push($index)->push('', 503),
            'http://localhost/sitemap-az-1.xml' => Http::response($this->get('/sitemap-az-1.xml')->streamedContent()),
        ];
        foreach (['/en', '/az', '/az/confession/'.$story->public_id] as $path) {
            $fake['http://localhost'.$path] = Http::response($this->get($path)->assertOk()->getContent());
        }
        Http::fake($fake);
        $this->artisan('lavbe:seo-audit --locale=az')->assertSuccessful();
        $this->artisan('lavbe:seo-audit --locale=en')->assertSuccessful();
        $this->assertDatabaseHas('seo_check_results', ['locale' => 'en', 'checked' => 0, 'sitemap_errors' => 0]);
        $this->assertDatabaseHas('seo_check_results', ['locale' => 'az', 'checked' => 1, 'sitemap_errors' => 0]);
        $this->artisan('lavbe:seo-audit --locale=en')->assertFailed();
    }

    public function test_only_equivalent_indexable_topics_have_reciprocal_alternates_in_html_and_xml(): void
    {
        config(['seo.category_min_public_items' => 2, 'feed.page_size' => 1]);
        foreach (['pt-BR', 'tr'] as $locale) {
            foreach (['First text', 'Second text'] as $body) {
                Confession::factory()->create(compact('locale', 'body'));
            }
        }
        Confession::factory()->create(['locale' => 'en']);
        Confession::factory()->create(['locale' => 'en', 'status' => 'hidden']);
        Confession::factory()->create(['locale' => 'en', 'category_key' => 'work']);
        $links = ['pt-BR' => 'http://localhost/pt-br/topics/family', 'tr' => 'http://localhost/tr/topics/family'];
        foreach (['pt-br', 'tr'] as $segment) {
            $this->assertAlternates('/'.$segment.'/topics/family', $links);
            $this->assertSitemapAlternates('/sitemap-'.$segment.'-1.xml', 'http://localhost/'.$segment.'/topics/family', $links);
        }
        $this->get('/en/topics/family')->assertOk()->assertSee('noindex,follow', false)->assertDontSee('hreflang=', false);
        foreach (['/tr?sort=popular', '/tr?page=2', '/tr/topics/family?page=2', '/tr/topics/family?sort=weekly'] as $path) {
            $this->get($path)->assertOk()->assertDontSee('hreflang=', false);
        }

        $story = Confession::factory()->create(['locale' => 'en', 'body' => 'Distinct second text']);
        $links['x-default'] = $links['en'] = 'http://localhost/en/topics/family';
        $this->assertAlternates('/tr/topics/family', $links);
        $this->assertSitemapAlternates('/sitemap-en-1.xml', $links['en'], $links);
        $story->update(['status' => 'withdrawn']);
        unset($links['en'], $links['x-default']);
        $this->assertAlternates('/tr/topics/family', $links);
    }

    public function test_structured_data_uses_only_visible_approved_story_metadata_and_configured_origin(): void
    {
        config(['app.url' => 'https://synthetic.example']);
        $title = 'Synthetic "</script><script>wrong()</script>" & test';
        $story = Confession::factory()->create(['locale' => 'pt-BR', 'title' => $title, 'body' => 'Visible test paragraph']);
        $story->forceFill(['title' => 'Outdated cached title', 'public_updated_at' => now()->addDay()->startOfSecond()])->save();
        $story->revisions()->create(['revision' => 2, 'title' => 'Unapproved title', 'body' => 'Unapproved story', 'status' => 'pending']);
        $path = '/pt-br/confession/'.$story->public_id;
        $url = 'https://synthetic.example'.$path;
        $response = $this->get($path.'?utm_source=example')->assertOk()
            ->assertDontSee('hreflang=', false)->assertDontSee('<script>wrong()', false)->assertDontSee('Unapproved title');
        $xpath = $this->html($response->getContent());
        $scripts = $xpath->query('//head/script[@type="application/ld+json"]');
        $this->assertCount(1, $scripts);
        $json = $scripts->item(0)->textContent;
        $data = json_decode($json, true, flags: JSON_THROW_ON_ERROR);
        $this->assertSame('WebPage', $data['@type']);
        $this->assertSame($url, $data['url']);
        $this->assertSame('pt-BR', $data['inLanguage']);
        $this->assertSame($title, $data['name']);
        $this->assertSame($story->published_at->toAtomString(), $data['datePublished']);
        $this->assertSame($story->public_updated_at->toAtomString(), $data['dateModified']);
        $this->assertSame('BreadcrumbList', $data['breadcrumb']['@type']);
        $items = $data['breadcrumb']['itemListElement'];
        $this->assertSame([1, 2, 3], array_column($items, 'position'));
        $this->assertSame(['https://synthetic.example/pt-br', 'https://synthetic.example/pt-br/topics/family', $url], array_column($items, 'item'));
        $this->assertSame($title, $items[2]['name']);
        foreach (['utm_source', 'Unapproved', 'Outdated', 'Visible test paragraph', $story->author_alias] as $private) {
            $this->assertStringNotContainsString($private, $json);
        }
        $story->update(['status' => 'withdrawn']);
        $this->get($path)->assertNotFound()->assertDontSee('application/ld+json', false);
    }

    public function test_archive_navigation_keeps_sort_and_discards_arbitrary_request_parameters(): void
    {
        config(['feed.page_size' => 1]);
        Confession::factory()->count(3)->create();
        foreach (['/az', '/az/topics/family'] as $path) {
            $this->get($path.'?sort=new&page=2&utm_source=example')->assertStatus(301)->assertRedirect($path.'?page=2&utm_source=example');
            $html = $this->get($path.'?page=2&utm_source=example')->assertOk()->getContent();
            $xpath = $this->html($html);
            $this->assertSame('http://localhost'.$path.'?page=3', $xpath->evaluate('string(//link[@rel="next"]/@href)'));
            $this->assertSame('http://localhost'.$path, $xpath->evaluate('string(//nav[@class="pagination"]//a[1]/@href)'));
            $popular = $this->html($this->get($path.'?sort=popular&utm_source=example')->assertOk()->getContent());
            $this->assertSame('http://localhost'.$path.'?sort=popular&page=2', $popular->evaluate('string(//link[@rel="next"]/@href)'));
        }
    }

    private function assertAlternates(string $path, array $expected): void
    {
        $xpath = $this->html($this->get($path)->assertOk()->getContent());
        $nodes = $xpath->query('//head/link[@rel="alternate" and @hreflang]');
        $this->assertCount(count($expected), $nodes);
        $this->assertLinks($nodes, $expected);
    }

    private function assertSitemapAlternates(string $path, string $url, array $expected): void
    {
        $doc = new DOMDocument;
        $doc->loadXML($this->get($path)->assertOk()->streamedContent(), LIBXML_NONET);
        $xpath = new DOMXPath($doc);
        $xpath->registerNamespace('s', 'http://www.sitemaps.org/schemas/sitemap/0.9');
        $xpath->registerNamespace('x', 'http://www.w3.org/1999/xhtml');
        $nodes = $xpath->query('//s:url[s:loc="'.$url.'"]/x:link[@rel="alternate"]');
        $this->assertCount(count($expected), $nodes);
        $this->assertLinks($nodes, $expected);
    }

    private function assertLinks(iterable $nodes, array $expected): void
    {
        $found = [];
        foreach ($nodes as $node) {
            $found[$node->getAttribute('hreflang')] = $node->getAttribute('href');
        }
        ksort($expected);
        ksort($found);
        $this->assertSame($expected, $found);
    }

    private function html(string $body): DOMXPath
    {
        $doc = new DOMDocument;
        $doc->loadHTML($body, LIBXML_NOERROR | LIBXML_NOWARNING | LIBXML_NONET);

        return new DOMXPath($doc);
    }
}
