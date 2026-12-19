<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\SubtopicIndex;
use App\Support\Lavbe\Subtopics;
use DOMDocument;
use DOMXPath;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class SubtopicSearchTest extends TestCase
{
    use RefreshDatabase;

    private int $serial = 0;

    private function story(string $key = 'patience', array $attributes = []): Confession
    {
        $number = ++$this->serial;
        $story = Confession::factory()->create($attributes + [
            'locale' => 'az', 'category_key' => app(Subtopics::class)->categoryFor($key),
            'title' => "Synthetic title $number", 'body' => "Synthetic fragment $number",
        ]);
        app(SubtopicIndex::class)->override($story->id, $story->public_revision_id, $key);

        return $story;
    }

    public function test_browsing_works_without_text_or_javascript_and_never_needs_an_indexable_archive(): void
    {
        $first = $this->story();
        $second = $this->story('motherhood');
        $other = $this->story('mother');
        $this->assertSame([], app(Subtopics::class)->eligible());
        DB::enableQueryLog();
        $this->post('/az/search', ['category' => 'grief', 'subtopic' => '', 'q' => ' '])
            ->assertOk()->assertViewHas('subtopic', null)
            ->assertSee($first->public_id)->assertSee($second->public_id)->assertDontSee($other->public_id)
            ->assertDontSee('<mark>', false);
        $this->post('/az/search', ['subtopic' => 'patience'])->assertOk()
            ->assertViewHas('category', 'grief')->assertViewHas('subtopic', 'patience')
            ->assertSee('value="grief" selected', false)->assertSee('value="patience" selected', false)
            ->assertSee($first->public_id)->assertDontSee($second->public_id)->assertDontSee($other->public_id);
        $queries = collect(DB::getQueryLog())->pluck('query');
        DB::disableQueryLog();
        $this->assertFalse($queries->contains(fn ($sql) => str_contains($sql, 'confession_search_')));
        $this->post('/az/search', ['category' => 'grief', 'subtopic' => 'fatherhood'])
            ->assertOk()->assertViewHas('results', fn ($results) => $results->isEmpty());
    }

    public function test_partial_matches_stay_inside_the_selected_group_with_title_matches_ranked_first(): void
    {
        $first = $this->story(attributes: ['title' => 'İşıqlı küçədə', 'published_at' => now()->subDay()]);
        $second = $this->story(attributes: ['body' => 'Mənim işıqlı küçəm']);
        $sibling = $this->story('motherhood', ['title' => 'İşıqlı sintetik nümunə']);
        $other = $this->story('mother', ['title' => 'İşıqlı sintetik nümunə']);
        $unmatched = $this->story();
        $this->post('/az/search', ['q' => 'İŞIQL', 'category' => 'grief', 'subtopic' => 'patience'])
            ->assertOk()->assertSeeInOrder([$first->public_id, $second->public_id])
            ->assertSee('<mark>işıql</mark>', false)
            ->assertDontSee($other->public_id)->assertDontSee($sibling->public_id)->assertDontSee($unmatched->public_id);
        $this->post('/az/search', ['q' => 'İŞIQL', 'category' => 'grief'])
            ->assertOk()->assertSee($sibling->public_id)->assertDontSee($other->public_id);
    }

    public function test_each_language_uses_its_content_locale_and_native_subtopic_name(): void
    {
        $stories = [];
        $locales = app(LocaleRegistry::class)->all();
        foreach ($locales as ['code' => $code]) {
            $stories[$code] = $this->story('motherhood', ['locale' => $code]);
        }
        foreach ($locales as ['segment' => $segment, 'code' => $code]) {
            $this->post('/'.$segment.'/search', ['q' => 'fragment', 'subtopic' => 'motherhood'])
                ->assertOk()->assertSee(app(Subtopics::class)->label('grief', 'motherhood', $code))
                ->assertViewHas('results', fn ($rows) => $rows->total() === 1 && $rows->first()->is($stories[$code]));
        }
    }

    public function test_search_rechecks_the_current_public_revision_and_index_even_if_cleanup_has_not_run(): void
    {
        $public = $this->story();
        foreach ([
            ['status' => 'hidden'], ['status' => 'withdrawn'], ['deleted_at' => now()], ['origin' => 'ai'],
            ['published_at' => now()->addHour()], ['public_revision_id' => $public->public_revision_id],
            ['locale' => 'tr'], ['category_key' => 'family'],
        ] as $change) {
            DB::table('confessions')->where('id', $this->story()->id)->update($change);
        }
        $pending = $this->story();
        DB::table('confession_revisions')->where('id', $pending->public_revision_id)->update(['status' => 'pending']);
        $mismatch = $this->story();
        DB::table('confession_revisions')->where('id', $mismatch->public_revision_id)->update(['category_key' => 'work']);
        foreach (['', 'fragment'] as $term) {
            $this->post('/az/search', ['q' => $term, 'category' => 'grief'])->assertOk()
                ->assertViewHas('results', fn ($rows) => $rows->total() === 1 && $rows->first()->is($public));
        }
        foreach ([['locale' => 'tr'], ['category_key' => 'family'], ['revision_id' => $public->public_revision_id]] as $change) {
            DB::table('confession_subtopics')->where('confession_id', $this->story()->id)->update($change);
        }
        foreach (['', 'fragment'] as $term) {
            $this->post('/az/search', ['q' => $term, 'category' => 'grief', 'subtopic' => 'patience'])->assertOk()
                ->assertViewHas('results', fn ($rows) => $rows->total() === 1 && $rows->first()->is($public));
        }
    }

    public function test_filtered_pagination_and_reader_consent_use_only_post_fields(): void
    {
        config(['feed.page_size' => 1, 'analytics.unique_read_tracking_enabled' => true]);
        $older = $this->story(attributes: ['published_at' => now()->subDay()]);
        $newer = $this->story();
        $this->story('motherhood');
        foreach (['', 'fragment'] as $text) {
            $filters = ['q' => $text, 'category' => 'grief', 'subtopic' => 'patience'];
            $response = $this->post('/az/search', $filters)->assertOk()->assertSee($newer->public_id)
                ->assertDontSee($older->public_id)->assertHeader('Referrer-Policy', 'no-referrer')
                ->assertHeader('Cache-Control', 'no-store, private')->assertHeader('X-Robots-Tag', 'noindex')
                ->assertDontSee('?subtopic=', false)->assertDontSee('?category=', false)->assertDontSee('?q=', false);
            $document = new DOMDocument;
            @$document->loadHTML('<?xml encoding="UTF-8">'.$response->getContent());
            $xpath = new DOMXPath($document);
            foreach (['//nav[@class="pagination"]//form', '//form[@class="reader-consent-actions"]'] as $selector) {
                $forms = $xpath->query($selector);
                $this->assertGreaterThan(0, $forms->length);
                foreach ($forms as $form) {
                    $this->assertSame('post', $form->getAttribute('method'));
                    $this->assertSame(route('search', ['locale' => 'az']), $form->getAttribute('action'));
                    foreach ($filters as $name => $value) {
                        $this->assertSame($value, $xpath->query('input[@name="'.$name.'"]', $form)->item(0)?->getAttribute('value'));
                    }
                }
            }
            $this->post('/az/search', $filters + ['page' => 2, 'choice' => 'decline'])->assertOk()
                ->assertSee($older->public_id)->assertDontSee($newer->public_id)->assertSessionMissing('_old_input')
                ->assertCookie(config('analytics.reader_consent_cookie_name'), 'declined');
            $this->post('/az/search', $filters + ['page' => 3])->assertNotFound();
        }
    }

    public function test_empty_malformed_or_cross_category_filters_never_broaden_the_search(): void
    {
        $this->story();
        $url = '/az/search?q=fragment&category=grief&subtopic=patience';
        $this->get($url)->assertOk()->assertViewHas('results', null)->assertDontSee('data-confession-id=');
        $this->post($url)->assertOk()->assertViewHas('results', null)->assertDontSee('data-confession-id=');
        $this->post('/az/search', ['q' => '', 'category' => '', 'subtopic' => ''])->assertOk()
            ->assertDontSee('data-confession-id=');
        foreach ([
            ['category' => 'family', 'subtopic' => 'patience'], ['subtopic' => 'unknown'],
            ['subtopic' => ['patience']], ['category' => ['grief']], ['category' => 'unknown'],
        ] as $bad) {
            $this->post('/az/search', $bad + ['q' => 'fragment'])->assertUnprocessable()
                ->assertHeader('Referrer-Policy', 'no-referrer')->assertSessionMissing('_old_input');
        }
        foreach (['0', '-2', (string) PHP_INT_MAX, ['2']] as $page) {
            $this->post('/az/search', ['category' => 'grief', 'page' => $page])->assertNotFound();
        }
    }
}
