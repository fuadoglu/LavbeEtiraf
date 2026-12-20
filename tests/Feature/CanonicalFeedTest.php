<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\SubtopicIndex;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

final class CanonicalFeedTest extends TestCase
{
    use RefreshDatabase;

    public function test_normalization_validates_before_redirect_and_keeps_attribution_only_on_arrival(): void
    {
        config(['feed.page_size' => 1]);
        Confession::factory()->count(2)->create();
        foreach ([
            '/az?sort=new&page=1' => '/az',
            '/az/?page=1&sort=new' => '/az',
            '/az?sort=popular&page=1' => '/az?sort=popular',
            '/az?category=family&page=2' => '/az/topics/family?page=2',
            '/az/topics/family?utm_source=ad&sort=new&page=2' => '/az/topics/family?page=2&utm_source=ad',
            '/topic/family?sort=new&page=2' => '/az/topics/family?page=2',
        ] as $from => $to) {
            foreach (['GET', 'HEAD'] as $method) {
                $this->call($method, $from, server: ['HTTP_ACCEPT_LANGUAGE' => 'az'])
                    ->assertStatus(301)->assertHeader('Location', 'http://localhost'.$to);
            }
            $page = $this->get($to)->assertOk()->getContent();
            $this->assertDoesNotMatchRegularExpression('/href="[^"]*[?&](?:amp;)?(?:sort=new|page=1(?:&|")|utm_source=)/', $page);
        }
        config(['app.url' => 'https://canonical.example']);
        $this->get('/az?sort=new', ['Host' => 'other.example'])->assertHeader('Location', 'https://canonical.example/az');
        $this->post('/az/language', ['locale' => 'en', 'return_to' => '/az?sort=new&page=1'])->assertHeader('Location', '/en');
    }

    public function test_invalid_navigation_never_redirects(): void
    {
        foreach (['page=0', 'page=01', 'page[]=1', 'page=1&page=2', 'page=1&sort=unknown', 'page=2&sort=new',
            'sort[]=new', 'sort=new&sort=weekly', 'sort=popular&%73ort=new', 'category=unknown&page=1',
            'category[]=family&sort=new', 'page=1&category=family&category=friends'] as $query) {
            $this->get('/az?'.$query)->assertNotFound()->assertHeaderMissing('Location');
        }
        $this->get('/az/topics/family/mother?sort=new')->assertNotFound();
        $this->get('/topic/family?page=2')->assertNotFound();
        $this->get('/az/topics/no-such-topic?page=1')->assertNotFound();
    }

    public function test_category_threshold_is_independent_of_individual_urls_in_all_languages(): void
    {
        foreach (app(LocaleRegistry::class)->all() as ['code' => $code, 'segment' => $segment]) {
            $topic = '/'.$segment.'/topics/family';
            $part = '/sitemap-'.$segment.'-1.xml';
            $stories = collect();
            foreach (['Sample one', 'Sample two', 'Sample three', 'Sample four', 'Sample four!'] as $body) {
                $story = Confession::factory()->create(['locale' => $code, 'body' => $body]);
                app(SubtopicIndex::class)->override($story->id, $story->public_revision_id, 'mother');
                $stories->push($story);
            }
            $this->get($topic.'/mother?sort=new')->assertStatus(301)->assertRedirect($topic.'/mother');
            $this->get($topic.'/mother')->assertOk()->assertSee('noindex,follow');
            $html = $this->get($topic)->assertOk()->assertSee('noindex,follow')->getContent();
            $this->assertMatchesRegularExpression('/<div[^>]*data-nosnippet[^>]*>\s*[^<]*(?:<button.*?<\/button>\s*)+<p data-language-empty/s', $html);
            $xml = $this->get($part)->assertOk()->streamedContent();
            $this->assertStringNotContainsString($topic.'</loc>', $xml);
            foreach ($stories as $story) {
                $this->assertStringContainsString('/confession/'.$story->public_id.'</loc>', $xml);
            }
            $fifth = Confession::factory()->create(['locale' => $code, 'body' => 'Fifth text']);
            app(SubtopicIndex::class)->override($fifth->id, $fifth->public_revision_id, 'mother');
            $this->get($topic.'/mother')->assertOk()->assertDontSee('noindex,follow');
            $this->assertStringContainsString($topic.'/mother</loc>', $this->get($part)->streamedContent());
            $this->get($topic)->assertOk()->assertDontSee('noindex,follow')->assertSee('hreflang="'.$code.'"', false);
            $this->assertStringContainsString($topic.'</loc>', $this->get($part)->streamedContent());
            $fifth->update(['status' => 'hidden']);
            $this->get($topic.'/mother')->assertOk()->assertSee('noindex,follow');
            $this->assertStringNotContainsString($topic.'/mother</loc>', $this->get($part)->streamedContent());
            $this->get($topic)->assertOk()->assertSee('noindex,follow');
            $this->assertStringNotContainsString($topic.'</loc>', $this->get($part)->streamedContent());
        }
    }
}
