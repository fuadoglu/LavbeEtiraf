<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\SearchSuggestions;
use App\Support\Lavbe\SubtopicIndex;
use App\Support\Lavbe\Subtopics;
use DOMDocument;
use DOMXPath;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class SearchSuggestionsTest extends TestCase
{
    use RefreshDatabase;

    public function test_every_complete_label_matches_its_own_category_across_locales(): void
    {
        $locales = app(LocaleRegistry::class);
        $topics = app(Subtopics::class);
        foreach ($locales->all() as ['code' => $locale]) {
            $categories = array_map(fn (array $topic): array => [
                'key' => $topic['key'],
                'label' => $topic['labels'][$locale],
                'icon' => $topic['icon'],
            ], $locales->catalog()['categories']);
            foreach ($categories as ['key' => $key, 'label' => $label]) {
                foreach ([$label, ...array_values($topics->labels($key, $locale))] as $name) {
                    $result = SearchSuggestions::find($name, $locale, $categories, $topics);
                    $this->assertSame($key, $result['key'] ?? null, $locale.' '.$name);
                }
            }
        }
    }

    public function test_a_miss_offers_a_public_parent_and_an_explicit_private_retry_with_the_filters_intact(): void
    {
        $story = Confession::factory()->create(['category_key' => 'friends', 'body' => 'Dostum mənə kitab verdi.']);
        app(SubtopicIndex::class)->override($story->id, $story->public_revision_id, 'betrayal');
        $filters = ['category' => 'friends', 'subtopic' => 'betrayal'];
        $response = $this->post('/az/search', ['q' => 'DÓSTLUQ'] + $filters)
            ->assertOk()->assertHeaderMissing('Location')->assertHeader('X-Robots-Tag', 'noindex')
            ->assertHeader('Referrer-Policy', 'no-referrer')->assertHeader('Cache-Control', 'no-store, private')
            ->assertSessionMissing('_old_input')->assertDontSee($story->public_id)
            ->assertSeeInOrder(['value="DÓSTLUQ"', 'id="search-empty-title"', 'class="search-suggestions"', 'id="search-topics-title"'], false)
            ->assertDontSee('?q=', false)->assertDontSee('googletagmanager.com')->assertDontSee('adsbygoogle.js');

        $document = new DOMDocument;
        @$document->loadHTML('<?xml encoding="UTF-8">'.$response->getContent());
        $xpath = new DOMXPath($document);
        $box = '//div[@class="search-suggestions"]';
        $this->assertSame(12, $xpath->query('//section[@class="search-topics"]//a[@data-topic]')->length);
        $this->assertSame(route('topic.show', ['locale' => 'az', 'category' => 'friends']),
            $xpath->evaluate('string('.$box.'/a/@href)'));
        $this->assertSame('Dostluq və etibar', $xpath->evaluate('string('.$box.'/a/strong)'));
        $this->assertSame('post', $xpath->evaluate('string('.$box.'/form/@method)'));
        $this->assertSame(route('search', ['locale' => 'az']), $xpath->evaluate('string('.$box.'/form/@action)'));
        $this->assertSame('dost', $xpath->evaluate('string('.$box.'/form/button/strong)'));
        $fields = [];
        foreach ($xpath->query($box.'/form/input') as $field) {
            $fields[$field->getAttribute('name')] = $field->getAttribute('value');
        }
        $this->assertNotEmpty($fields['_token']);
        unset($fields['_token']);
        $this->assertSame(['q' => 'dost'] + $filters, $fields);
        $this->post('/az/search', $fields)->assertOk()->assertSee($story->public_id)
            ->assertDontSee('class="search-suggestions"', false);
    }

    public function test_suggestions_match_localized_names_and_only_link_to_parent_archives(): void
    {
        foreach ([
            ['az', 'aile', 'family', 'ailə'],
            ['az', 'AILE', 'family', 'ailə'],
            ['az', 'Birtərəfli dostluq', 'friends', null],
            ['en', 'Mental health', 'wellbeing', null],
            ['de', 'Korper', 'wellbeing', null],
            ['ja', '友情', 'friends', null],
            ['ja', '罪悪感', 'values', null], // Exact, despite 親としての罪悪感 under parenthood.
            ['ko', '질투', 'relationships', null],
        ] as [$locale, $query, $parent, $retry]) {
            $this->post('/'.$locale.'/search', ['q' => $query])->assertOk()
                ->assertSee('class="search-suggestion-topic" href="'.route('topic.show', ['locale' => $locale, 'category' => $parent]).'"', false)
                ->assertViewHas('suggestion', fn ($suggestion) => $suggestion['retry'] === $retry);
        }
    }

    public function test_unsupported_queries_and_actual_results_never_gain_suggestions(): void
    {
        $story = Confession::factory()->create(['title' => 'Dostluq haqqında']);
        $this->post('/az/search', ['q' => 'dostluq'])->assertOk()->assertSee($story->public_id)
            ->assertDontSee('class="search-suggestions"', false);
        $this->get('/az/search?q=dostluq')->assertOk()->assertDontSee('class="search-suggestions"', false);
        foreach ([
            ['az', ['q' => '']],
            ['az', ['category' => 'friends']],
            ['az', ['q' => 'dostluq <private-input>']],
            ['az', ['q' => 'constructor']],
            ['en', ['q' => 'dostluq']],
            ['ja', ['q' => '秘密']], // Partial matches in several categories.
        ] as [$locale, $fields]) {
            $this->post('/'.$locale.'/search', $fields)->assertOk()
                ->assertDontSee('class="search-suggestions"', false)->assertDontSee('<private-input>', false)
                ->assertSee('id="search-topics-title"', false);
        }
    }
}
