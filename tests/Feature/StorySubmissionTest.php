<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Support\Lavbe\LocaleRegistry;
use Dom\HTMLDocument;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class StorySubmissionTest extends TestCase
{
    use RefreshDatabase;

    public function test_each_locale_discloses_the_submission_channel_separately_from_the_author(): void
    {
        foreach (app(LocaleRegistry::class)->all() as ['code' => $locale, 'segment' => $segment]) {
            $expected = [];
            foreach (['guest', 'staff', 'ai', 'unknown'] as $origin) {
                $key = 'automation.submission_'.$origin;
                $this->assertTrue(app('translator')->hasForLocale($key, $locale));
                $label = trans($key, [], $locale);
                $story = Confession::factory()->create(['locale' => $locale, 'origin' => $origin]);
                $expected[$story->author_alias] = $label;

                $page = $this->get("/$segment/confession/".$story->public_id)->assertOk();
                $doc = HTMLDocument::createFromString($page->getContent(), LIBXML_NOERROR, 'UTF-8');
                $this->assertCount(1, $doc->querySelectorAll('.story-submission'));
                $link = $doc->querySelector('.confession-author-meta [data-nosnippet] a.story-submission');
                $this->assertSame($label, $link?->textContent);
                $this->assertSame("http://localhost/$segment/editorial-policy", $link->getAttribute('href'));
                $this->assertSame($label.' · '.trans('publisher.editorial.title', [], $locale), $link->getAttribute('aria-label'));
                $this->assertSame($story->author_alias, $doc->querySelector('.confession-author-meta bdi')->textContent);
            }

            $this->assertCount(4, array_unique($expected));
            $feed = $this->get('/'.$segment)->assertOk();
            $doc = HTMLDocument::createFromString($feed->getContent(), LIBXML_NOERROR, 'UTF-8');
            $this->assertCount(4, $doc->querySelectorAll('.story-submission'));
            foreach ($doc->querySelectorAll('.story-card .story-byline') as $byline) {
                $alias = $byline->querySelector('.story-author')->textContent;
                $this->assertSame($expected[$alias], $byline->querySelector('span.story-submission[data-nosnippet]')?->textContent);
                $this->assertNull($byline->querySelector('a'));
                unset($expected[$alias]);
            }
            $this->assertSame([], $expected);
        }
    }

    public function test_unknown_internal_value_is_never_printed_or_guessed_from_an_author_name(): void
    {
        $story = Confession::factory()->create(['origin' => 'legacy-test', 'title' => 'Sınaq mətnim']);
        $revision = $story->revisions()->create([
            'revision' => 2, 'title' => $story->title, 'body' => $story->body,
            'author_display_name' => 'Demo & Test', 'category_key' => 'family', 'status' => 'approved',
        ]);
        $story->update(['public_revision_id' => $revision->id]);
        $label = __('automation.submission_unknown', [], 'az');
        $path = '/az/confession/'.$story->public_id;

        $this->get($path)->assertOk()->assertSee('Demo & Test')->assertSee($label)->assertDontSee('legacy-test');
        $this->post('/az/search', ['q' => 'mətnim'])->assertOk()
            ->assertSee($story->author_alias)->assertSee($label)->assertDontSee('Demo & Test')->assertDontSee('legacy-test');

        $revision->update(['status' => 'pending']);
        $this->get($path)->assertNotFound()->assertDontSee($label);
        $this->get('/az')->assertOk()->assertDontSee('class="story-submission"', false);
    }
}
