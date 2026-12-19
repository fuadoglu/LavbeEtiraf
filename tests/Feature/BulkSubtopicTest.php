<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\User;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\Subtopics;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Tests\TestCase;

final class BulkSubtopicTest extends TestCase
{
    use RefreshDatabase;

    private const PREVIEW = '/az/moderation/bulk-write/preview';

    private const PUBLISH = '/az/moderation/bulk-write/publish';

    private const HEADER = 'locale,category,subtopic,title,body';

    private const PLAN = [
        'import_mode' => 'planned', 'age_confirmed' => '1',
        'languages' => ['az'], 'topics' => ['family'],
        'subtopics' => ['family' => ['father', 'mother']], 'total' => '2',
    ];

    protected function setUp(): void
    {
        parent::setUp();
        $user = User::factory()->create();
        ModeratorGrant::query()->create(['user_id' => $user->id, 'role' => 'admin', 'locale' => '*', 'reason' => 'Synthetic']);
        ModeratorMfa::query()->create(['user_id' => $user->id, 'confirmed_at' => now()]);
        $this->actingAs($user)->withSession(['moderator.mfa_user_id' => $user->id, 'moderator.mfa_verified_at' => time()]);
    }

    public function test_direct_file_round_trip_keeps_author_and_subtopic_and_an_empty_choice_requests_local_classification(): void
    {
        $csv = self::HEADER.",author\naz,family,siblings,A,\"First,\nsecond\",Test\naz,family,,B,Anamın ad gününü qeyd etdik.,";
        $preview = $this->post(self::PREVIEW, [
            'csv_file' => UploadedFile::fake()->createWithContent('sample.csv', "\xEF\xBB\xBF".$csv), 'age_confirmed' => '1',
        ])->assertOk();
        $this->assertSame('siblings', $preview->viewData('rows')[0]['subtopic_key']);
        $this->assertNull($preview->viewData('rows')[1]['subtopic_key']);
        $token = $preview->viewData('token');
        $edited = $this->post(self::PUBLISH, ['preview' => $token, 'intent' => 'edit'])->assertOk();
        $this->assertSame(self::HEADER.',author', $edited->viewData('header'));
        $this->assertCount(2, $edited->viewData('records'));
        $this->assertDatabaseCount('confessions', 0);
        $token = $this->post(self::PREVIEW, ['csv' => $edited->viewData('csv'), 'age_confirmed' => '1'])->assertOk()->viewData('token');
        $this->post(self::PUBLISH, ['preview' => $token, 'subtopic_key' => 'father'])->assertCreated();
        $this->post(self::PUBLISH, ['preview' => $token])->assertOk();
        $this->assertDatabaseCount('confessions', 2);
        $this->assertDatabaseHas('confession_revisions', ['subtopic_key' => 'siblings', 'author_display_name' => 'Test', 'body' => "First,\nsecond"]);
        $this->assertDatabaseHas('confession_subtopics', ['category_key' => 'family', 'subtopic_key' => 'siblings', 'method' => 'author']);
        $this->assertDatabaseHas('confession_subtopics', ['category_key' => 'family', 'subtopic_key' => 'mother', 'method' => 'local']);
        $this->assertSame('siblings', app(Subtopics::class)->publicKey(Confession::where('title', 'A')->sole()));
    }

    public function test_planned_distribution_tracks_each_language_and_subtopic_and_can_mix_automatic_categories(): void
    {
        $plan = ['languages' => ['az', 'pt-br'], 'topics' => ['work', 'family'], 'total' => '7'] + self::PLAN;
        $csv = self::HEADER."\npt-br,family,mother,A,One\npt-br,family,mother,B,Two\npt-br,family,father,C,Three\npt-br,work,,D,Four"
            ."\naz,family,mother,E,Five\naz,family,father,F,Six\naz,work,,G,Seven";
        $this->post(self::PREVIEW, ['intent' => 'plan', 'total' => '5'] + $plan)
            ->assertUnprocessable()->assertSee(trans('bulk_plan.count_min', ['min' => 6], 'az'));
        $this->post(self::PREVIEW, ['csv' => str_replace('az,family,father', 'az,family,mother', $csv)] + $plan)
            ->assertUnprocessable()->assertSee('az · family · father')->assertViewMissing('token');
        $this->post(self::PREVIEW, ['csv' => str_replace('pt-br,work,,', 'pt-br,work,boss,', $csv)] + $plan)
            ->assertUnprocessable()->assertSee('pt-br · work · boss')->assertViewMissing('token');
        $preview = $this->post(self::PREVIEW, ['csv' => $csv] + $plan)->assertOk()->assertViewHas('pairs', [
            ['pt-br', 'family', 2, 'mother'], ['pt-br', 'family', 1, 'father'], ['pt-br', 'work', 1, ''],
            ['az', 'family', 1, 'mother'], ['az', 'family', 1, 'father'], ['az', 'work', 1, ''],
        ]);
        $edited = $this->post(self::PUBLISH, ['preview' => $preview->viewData('token'), 'intent' => 'edit'])->assertOk();
        $this->assertSame(['family' => ['mother', 'father']], $edited->viewData('selection')['subtopics']);
        $this->assertSame(self::HEADER, $edited->viewData('header'));
        $this->assertDatabaseCount('confessions', 0);
        $token = $this->post(self::PREVIEW, ['csv' => $edited->viewData('csv')] + $plan)->assertOk()->viewData('token');
        $this->post(self::PUBLISH, ['preview' => $token])->assertCreated();
        $this->assertDatabaseCount('confessions', 7);
        $this->assertDatabaseHas('confession_subtopics', ['locale' => 'pt-BR', 'category_key' => 'family', 'subtopic_key' => 'father', 'method' => 'author']);
    }

    public function test_unknown_or_mismatched_subtopics_are_blocked_and_row_repair_is_revalidated(): void
    {
        $csv = self::HEADER."\naz,family,mother,A,First\naz,family,salary,B,Second";
        $failed = $this->post(self::PREVIEW, ['csv' => $csv] + self::PLAN)->assertUnprocessable()
            ->assertSee(trans('bulk_plan.row_error', ['row' => 2, 'reason' => trans('topics.invalid', [], 'az')], 'az'))
            ->assertSee('type="hidden" name="subtopics[family][]" value="mother"', false)
            ->assertViewMissing('token');
        $records = $failed->viewData('records');
        $this->assertCount(2, $records);
        $repair = ['header' => $failed->viewData('header'), 'records' => $records] + self::PLAN;
        $this->post(self::PREVIEW, ['import_mode' => 'direct'] + $repair)->assertUnprocessable()->assertViewMissing('token');
        $this->post(self::PREVIEW, ['skip' => [0]] + $repair)->assertUnprocessable()->assertViewMissing('token');
        $repair['records'][1] = 'az,family,father,B,Second';
        $this->post(self::PREVIEW, $repair)->assertOk()->assertViewHas('pairs', [['az', 'family', 1, 'mother'], ['az', 'family', 1, 'father']]);
        $token = $this->post(self::PREVIEW, ['skip' => [0]] + $repair)->assertOk()->assertViewHas('pairs', [])->viewData('token');
        $this->post(self::PUBLISH, ['preview' => $token])->assertCreated();
        $this->assertDatabaseCount('confessions', 1);
        $this->assertDatabaseHas('confession_subtopics', ['category_key' => 'family', 'subtopic_key' => 'father']);
    }

    public function test_an_automatic_plan_allows_an_empty_column_but_checks_the_effective_distribution(): void
    {
        $automatic = ['subtopics' => [], 'total' => '1'] + self::PLAN;
        $preview = $this->post(self::PREVIEW, ['csv' => self::HEADER."\naz,family,,A,First"] + $automatic)->assertOk();
        $preview->assertViewHas('pairs', [['az', 'family', 1]]);
        $this->post(self::PREVIEW, ['csv' => self::HEADER."\naz,family,mother,A,First"] + $automatic)
            ->assertUnprocessable()->assertSee('az · family · mother')->assertViewMissing('token');
        $this->post(self::PREVIEW, ['csv' => "locale,category,title,body\naz,family,A,First\naz,family,B,Second"] + self::PLAN)
            ->assertUnprocessable()->assertSee(trans('bulk_plan.header_error', ['header' => self::HEADER], 'az'))->assertViewMissing('token');
    }

    public function test_all_interfaces_have_the_complete_localized_catalog_and_usable_server_generated_csv(): void
    {
        $catalog = app(Subtopics::class);
        $registry = app(LocaleRegistry::class);
        foreach ($registry->all() as $locale) {
            $segment = $locale['segment'];
            $url = '/'.$segment.'/moderation/bulk-write/preview';
            $plan = ['languages' => [$segment], 'topics' => ['family', 'work'], 'total' => '4'] + self::PLAN;
            $response = $this->post($url, ['intent' => 'plan'] + $plan)->assertOk();
            $document = new \DOMDocument;
            @$document->loadHTML('<?xml encoding="UTF-8">'.$response->getContent());
            $xpath = new \DOMXPath($document);
            $this->assertSame(2, $xpath->query('//fieldset[@data-bulk-parent and not(@disabled)]')->length);
            $this->assertSame(72, $xpath->query('//fieldset[@data-bulk-parent]//input')->length);
            foreach ($registry->catalog()['categories'] as $entry) {
                $parent = $entry['key'];
                $options = [];
                foreach ($xpath->query('//fieldset[@data-bulk-parent="'.$parent.'"]//label') as $label) {
                    $options[$label->getElementsByTagName('input')->item(0)->getAttribute('value')] = trim($label->textContent);
                }
                $this->assertSame($catalog->labels($parent, $locale['code']), $options);
            }
            $example = $xpath->query('//pre[@data-csv-example]')->item(0)->textContent;
            $prompt = $xpath->query('//textarea[@data-bulk-prompt]')->item(0)->textContent;
            $this->assertStringContainsString(self::HEADER, $prompt);
            $this->assertStringContainsString($catalog->label('family', 'mother', $locale['code']), $prompt);
            $this->assertStringContainsString(trans('bulk_plan.subtopic_prompt', [], $locale['code']), $prompt);
            $this->assertStringContainsString($segment.',work,,', $example);
            $this->post($url, ['csv' => $example] + $plan)->assertOk()->assertViewHas('exampleBatch', true)
                ->assertViewHas('pairs', [[$segment, 'family', 2, 'mother'], [$segment, 'family', 1, 'father'], [$segment, 'work', 1, '']]);
            $this->travel(1)->minute();
        }
        $this->assertDatabaseCount('confessions', 0);
    }

    public function test_invalid_or_unselected_plan_keys_do_not_silently_fall_back_to_automatic(): void
    {
        $csv = self::HEADER."\naz,family,mother,A,One\naz,family,father,B,Two";
        foreach ([
            ['family' => ['mother', 'mother']], ['family' => ['salary']], ['family' => 'mother'],
            ['family' => [['mother']]], ['money' => ['salary']], ['unknown' => ['mother']], 'invalid',
        ] as $invalid) {
            $this->post(self::PREVIEW, ['csv' => $csv, 'subtopics' => $invalid] + self::PLAN)->assertUnprocessable()
                ->assertSee(trans('topics.invalid', [], 'az'))->assertViewMissing('token');
        }
        $refreshed = $this->post(self::PREVIEW, ['intent' => 'plan', 'topics' => ['money']] + self::PLAN)->assertOk();
        $this->assertSame([], $refreshed->viewData('selection')['subtopics']);
        $this->assertDatabaseCount('confessions', 0);
    }

    public function test_plan_example_is_preview_only_even_when_a_sample_survives_a_direct_row_edit(): void
    {
        $plan = $this->post(self::PREVIEW, ['intent' => 'plan'] + self::PLAN)->assertOk();
        $document = new \DOMDocument;
        @$document->loadHTML('<?xml encoding="UTF-8">'.$plan->getContent());
        $xpath = new \DOMXPath($document);
        $example = $xpath->query('//pre[@data-csv-example]')->item(0)->textContent;
        $prompt = $xpath->query('//textarea[@data-bulk-prompt]')->item(0)->textContent;
        $label = app(Subtopics::class)->label('family', 'mother', 'az');
        $this->assertStringContainsString(self::HEADER, $prompt);
        $this->assertStringContainsString($label, $prompt);
        $this->assertStringStartsWith(self::HEADER."\naz,family,mother,\"$label\",", $example);
        $mixed = self::HEADER."\n".explode("\n", $example)[1]."\naz,family,father,B,Second";
        foreach (['planned' => $example, 'direct' => $mixed] as $mode => $csv) {
            $examples = $mode === 'planned' ? [0 => true, 1 => true] : [0 => true];
            $token = $this->post(self::PREVIEW, ['csv' => $csv, 'import_mode' => $mode] + self::PLAN)
                ->assertOk()->assertViewHas('exampleBatch', true)->assertViewHas('exampleRows', $examples)
                ->assertDontSee('name="confirm_reprint"', false)->viewData('token');
            $this->post(self::PUBLISH, ['preview' => $token])->assertUnprocessable()
                ->assertViewHas('errorsList', [__('panel.example', ['count' => count($examples)])]);
        }
        $this->assertDatabaseCount('confessions', 0);
    }
}
