<?php

namespace Tests\Feature;

use App\Support\Automation\Engine;
use App\Support\Automation\Production\Draft;
use App\Support\Automation\Production\EditorialBrief;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\Subtopics;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\SeedsEditorEvidence;
use Tests\TestCase;

final class EditorialBriefTest extends TestCase
{
    use RefreshDatabase;
    use SeedsEditorEvidence;

    private const DAY = '2026-12-01';

    public function test_subjects_rotate_through_each_localized_category_without_immediate_repeats(): void
    {
        Http::preventStrayRequests();
        $catalog = app(LocaleRegistry::class);
        $topics = app(Subtopics::class);
        foreach (array_column($catalog->all(), 'code') as $locale) {
            foreach (array_column($catalog->catalog()['categories'], 'key') as $category) {
                $keys = $topics->keys($category);
                $labels = array_map(fn ($key) => $topics->label($category, $key, $locale), $keys);
                $count = count($labels);
                $briefs = array_map(fn ($slot) => EditorialBrief::for($locale, 'confession', $category, self::DAY, $slot), range(1, 2 * $count));
                $subjects = array_column($briefs, 'subject');
                $this->assertEqualsCanonicalizing($labels, array_slice($subjects, 0, $count));
                $this->assertEqualsCanonicalizing($labels, array_slice($subjects, $count));
                $this->assertNotSame($subjects[$count - 1], $subjects[$count], "$locale/$category");
                $this->assertSame($briefs[$count], EditorialBrief::for($locale, 'confession', $category, self::DAY, $count + 1));
                $this->assertArrayNotHasKey('subject', EditorialBrief::for($locale, 'comment', $category, self::DAY, 1));
            }
        }
        Http::assertNothingSent();
    }

    public function test_every_language_has_a_reproducible_varied_brief_and_local_reference(): void
    {
        Http::preventStrayRequests();
        $catalog = app(LocaleRegistry::class);
        $locales = array_column($catalog->all(), 'code');
        $this->assertEqualsCanonicalizing($locales, array_keys(config('editorial')));
        foreach ($locales as $locale) {
            $briefs = array_map(fn ($slot) => EditorialBrief::for($locale, 'confession', 'grief', self::DAY, $slot), range(1, 6));
            $this->assertSame($briefs[0], EditorialBrief::for($locale, 'confession', 'grief', self::DAY, 1));
            $this->assertSame($catalog->categoryLabel($locale, 'grief'), $briefs[0]['topic']);
            $this->assertNotEmpty($briefs[0]['context']);
            $this->assertNotEmpty($briefs[0]['register']);
            $this->assertNotEmpty($briefs[0]['dialogue']);
            $second = array_map(fn ($slot) => EditorialBrief::for($locale, 'confession', 'grief', self::DAY, $slot), range(7, 12));
            $dailyScenes = collect([...$briefs, ...$second])->whereNull('reference')->pluck('setting')->unique();
            $this->assertCount(10, $dailyScenes);
            foreach (['voice', 'form', 'perspective', 'opening', 'ending', 'setting', 'tension', 'min_chars'] as $axis) {
                $this->assertCount(6, array_unique(array_column($briefs, $axis)), $locale.' '.$axis);
            }
            $references = array_map(fn ($set) => collect($set)->whereNotNull('reference')->sole(), [$briefs, $second]);
            $this->assertCount(2, array_unique(array_column($references, 'reference')));
            $this->assertCount(12, array_unique(array_column([...$briefs, ...$second], 'setting')));
            foreach ($references as $reference) {
                $this->assertSame('https', parse_url($reference['reference'], PHP_URL_SCHEME));
                $this->assertTrue(EditorialBrief::instructions($reference)['sourced_detail']);
                $this->assertArrayNotHasKey('reference', EditorialBrief::instructions($reference));
            }
            $this->assertSame(match ($locale) {
                'ja' => 653, 'ko' => 943, default => 1450,
            }, max(array_column($briefs, 'max_chars')));
            $question = EditorialBrief::for($locale, 'comment', 'grief', self::DAY, 1);
            $this->assertNotEmpty($question['focus']);
            $this->assertNull($question['setting']);
            $this->assertLessThanOrEqual(170, $question['max_chars']);
        }
        Http::assertNothingSent();
    }

    public function test_global_normalized_titles_and_cross_language_premises_and_recent_phrases_block_reuse(): void
    {
        $task = (object) ['id' => 1, 'kind' => 'confession', 'locale' => 'en'];
        $story = [
            'title' => 'The missing mug',
            'body' => 'I packed up the whole kitchen and thought about that chipped mug. After the move I still set out a spare cup every morning.',
            'premise' => 'sibling hide mug regret',
        ];
        $first = Draft::validate($task, $story)->store($task);
        $this->assertNotNull($first);
        DB::table('ai_production_tasks')->insert($first + (array) $task + [
            'day' => self::DAY, 'slot' => 1, 'category' => 'family', 'status' => 'draft', 'batch_id' => (string) Str::uuid(),
        ]);
        $this->assertStringNotContainsString($story['premise'], json_encode($first));
        $this->assertSame($story['body'], Draft::read(DB::table('ai_production_tasks')->sole())->body);

        $other = [
            'title' => 'An empty bus seat',
            'body' => 'We took the long way to work yesterday and spoke about the old route. I changed seats as soon as the bus turned the corner.',
            'premise' => 'colleague avoid conversation embarrassment',
        ];
        $this->assertNotNull(Draft::validate($task, $other)->store($task));
        foreach ([
            ['title' => 'ＴＨＥ missing... MUG!'],
            ['body' => strtoupper($story['body'])],
            ['body' => 'I packed up the whole kitchen. '.$other['body']],
            ['body' => $other['body'].' I set out a spare cup every morning.'],
        ] as $changed) {
            $this->assertNull(Draft::validate($task, $changed + $other)->store($task));
        }
        $task->locale = 'az';
        $translated = ['title' => 'Fincan', 'body' => 'Köhnə fincanı qutuda gizlətdim.', 'premise' => 'regret mug hide sibling'];
        $this->assertNull(Draft::validate($task, $translated)->store($task));
        foreach (['sibling hide cup regret', 'sibling hide mug regret box',
            'brother conceal cup remorse', 'sister stash teacup guilt kitchen move'] as $premise) {
            $this->assertNull(Draft::validate($task, ['premise' => $premise] + $translated)->store($task));
        }
        $this->assertNotNull(Draft::validate($task, ['premise' => 'sibling hide letter fear'] + $translated)->store($task));
        $this->assertNotNull(Draft::validate($task, ['premise' => 'brother conceal letter anxiety'] + $translated)->store($task));
        $this->assertNotNull(Draft::validate($task, ['premise' => 'brother conceal cup remorse kitchen move friend'] + $translated)->store($task));
        $this->assertStringNotContainsString('sibling', $first['premise_signatures']);
    }

    public function test_concept_terms_are_distinct_and_fit_the_existing_premise_contract(): void
    {
        $terms = array_merge(...config('premise.concepts'));
        $this->assertSame(array_unique($terms), $terms);
        foreach ($terms as $term) {
            $this->assertMatchesRegularExpression('/^[a-z]{2,24}$/D', $term);
        }
    }

    public function test_language_mismatch_and_repeated_filler_are_not_stored(): void
    {
        $task = (object) ['id' => 1, 'kind' => 'confession', 'locale' => 'ja'];
        $this->assertNull(Draft::validate($task, ['title' => '忘れ物', 'body' => 'This is a test with one character あ.']));
        $task->locale = 'en';
        foreach (['A very long synthetic sentence. A VERY long synthetic sentence!', str_repeat('a', 30)] as $body) {
            $this->assertNull(Draft::validate($task, ['title' => 'A test', 'body' => $body])->store($task));
        }
    }

    public function test_provider_requires_the_assignment_length_and_a_compact_internal_premise(): void
    {
        Http::preventStrayRequests();
        config(['automation.max_monthly_cents' => 1000, 'automation.enabled' => true, 'automation.key' => 'test-only', 'automation.model' => 'stub', 'automation.input_cents_per_million' => 1, 'automation.output_cents_per_million' => 1]);
        DB::table('automation_controls')->update(['languages' => '["ja"]', 'generate' => true, 'generation_budget' => 10]);
        $brief = EditorialBrief::for('ja', 'confession', 'family', self::DAY, 1);
        $valid = [
            'title' => '忘れ物',
            'body' => mb_substr(str_repeat('これはテスト用の文章です。', $brief['min_chars']), 0, $brief['min_chars']),
            'premise' => 'sibling forget lunch worry',
        ];
        $sequence = Http::fakeSequence();
        foreach ([['premise' => 'not valid!'], ['premise' => 'repeat repeat repeat repeat'], ['body' => '短い'], ['body' => str_repeat('あ', $brief['max_chars'] + 1)], []] as $change) {
            $sequence->push(['status' => 'completed', 'output' => [['type' => 'message', 'content' => [['type' => 'output_text', 'text' => json_encode($change + $valid)]]]]]);
        }
        $engine = app(Engine::class);
        for ($i = 0; $i < 4; $i++) {
            $this->assertNull($engine->generate('ja', 'confession', 'family', null, $brief));
        }
        $this->assertSame($valid, $engine->generate('ja', 'confession', 'family', null, $brief));
        Http::assertSent(function ($request) use ($brief) {
            $input = json_decode($request['input'], true);
            $this->assertSame(['title', 'body', 'premise'], $request['text']['format']['schema']['required']);
            $this->assertSame($brief['register'], $input['register']);
            $this->assertSame($brief['context'], $input['context']);
            $this->assertSame($brief['subject'], $input['subject']);
            $this->assertArrayNotHasKey('reference', $input);
            $this->assertNull($input['fiction']);

            return $request['store'] === false;
        });
        $this->assertStringNotContainsString($valid['premise'], json_encode(DB::table('automation_usage')->get()));
    }

    public function test_only_the_editorial_check_gets_the_assignment_and_neither_receives_source_links(): void
    {
        Http::preventStrayRequests();
        config([
            'automation.max_monthly_cents' => 1000, 'automation.enabled' => true, 'automation.key' => 'test-only', 'automation.model' => 'stub',
            'automation.input_cents_per_million' => 1, 'automation.output_cents_per_million' => 1,
            'automation.privacy_approved' => true, 'automation.notice_since' => now()->subMinute()->toDateTimeString(),
            'automation.auto_publish' => true,
            'review.subtopics' => true,
        ]);
        DB::table('automation_controls')->update([
            'languages' => '["en"]', 'generate' => true, 'publish' => true, 'review' => true,
            'pilot' => '["en|confession"]', 'generation_budget' => 10, 'review_budget' => 10,
        ]);
        $this->seedEvidence('en');
        $brief = collect(range(1, 6))->map(fn ($slot) => EditorialBrief::for('en', 'confession', 'family', self::DAY, $slot))
            ->whereNotNull('reference')->sole();
        $result = ['verdict' => 'review', 'reason' => 'language'];
        Http::fake(['*' => Http::response(['status' => 'completed', 'output' => [
            ['type' => 'message', 'content' => [['type' => 'output_text', 'text' => json_encode($result)]]],
        ]])]);
        $engine = app(Engine::class);
        $this->assertFalse($engine->checkDraft('en', 'confession', 'Only a synthetic draft.', 'Example', $brief));
        $this->assertSame($result, $engine->assess('en', 'comment', 'Only a synthetic comment.'));
        Http::assertSentCount(2);
        $this->assertDatabaseHas('automation_usage', ['purpose' => 'quality', 'quality_flagged' => true]);
        $this->assertDatabaseHas('automation_usage', ['purpose' => 'review', 'quality_flagged' => null]);
        [$quality, $review] = Http::recorded()->map(fn ($pair) => json_decode($pair[0]['input'], true))->all();
        $this->assertSame($brief['setting'], $quality['assignment']['setting']);
        $this->assertSame($brief['subject'], $quality['assignment']['subject']);
        $this->assertArrayNotHasKey('allowed_topics', $quality);
        $this->assertTrue($quality['assignment']['sourced_detail']);
        $this->assertArrayNotHasKey('reference', $quality['assignment']);
        $this->assertSame(['locale', 'kind', 'title', 'body'], array_keys($review));
    }
}
