<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\User;
use App\Support\Automation\Engine;
use App\Support\Automation\Production\EditorialBrief;
use App\Support\Automation\Production\Planner;
use App\Support\Lavbe\LocaleRegistry;
use Carbon\CarbonInterface;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\TestCase;

class AutomationPanelTest extends TestCase
{
    use RefreshDatabase;

    private const URL = '/az/moderation/automation';

    private function staff(bool $admin = true): User
    {
        $user = User::factory()->create();
        ModeratorGrant::query()->create(['user_id' => $user->id, 'role' => $admin ? 'admin' : 'moderator', 'locale' => $admin ? '*' : 'az', 'reason' => 'Synthetic test']);
        ModeratorMfa::query()->create(['user_id' => $user->id, 'confirmed_at' => now()]);
        $this->actingAs($user)->withSession(['moderator.mfa_user_id' => $user->id, 'moderator.mfa_verified_at' => time()]);

        return $user;
    }

    public function test_admin_workspace_is_localized_private_and_read_only_until_confirmed(): void
    {
        Http::preventStrayRequests();
        $this->staff();
        foreach (app(LocaleRegistry::class)->all() as $l) {
            foreach (['plan', 'review', 'drafts', 'settings'] as $tab) {
                $view = $this->get('/'.$l['segment'].'/moderation/automation?section='.$tab)->assertOk()
                    ->assertDontSee('automation.')->assertDontSee('moderation.')->assertSee(__('automation.'.$tab, [], $l['code']));
                $this->assertStringContainsString('no-store', $view->headers->get('cache-control'));
            }
        }
        $this->assertDatabaseCount('ai_production_days', 0);
        $this->assertDatabaseCount('automation_usage', 0);
        Http::assertNothingSent();
    }

    public function test_only_staff_can_read_and_moderator_sees_only_authorized_rechecks(): void
    {
        $this->get(self::URL)->assertRedirect();
        $this->staff(false);
        $this->get(self::URL)->assertOk()->assertViewHas('section', 'review')->assertDontSee('name="generation_budget"', false);
        $this->get(self::URL.'?section=review&language=en')->assertNotFound();
        foreach (['drafts', 'settings', 'plan'] as $section) {
            $this->get(self::URL.'?section='.$section)->assertNotFound();
        }
        foreach (['drafts', 'settings', 'rule'] as $action) {
            $this->post(self::URL.'/'.$action)->assertNotFound();
        }
        $this->assertSame(1, (int) Engine::controls()->version);
    }

    public function test_confirmed_plans_are_scoped_signed_stale_safe_and_audited(): void
    {
        $this->staff();
        $input = ['language' => 'az', 'topic' => 'family', 'kind' => 'confession', 'scope' => 'language', 'minimum' => 1, 'maximum' => 8, 'ceiling' => 3, 'version' => 1];
        $url = self::URL.'/rule';
        $preview = $this->post($url, $input + ['action' => 'preview'])->assertOk()->viewData('preview');
        $this->assertSame(12, $preview['impact']['affected']);
        $this->assertSame(1, (int) Engine::controls()->version);
        $data = $input + ['action' => 'apply', 'signature' => $preview['signature']];
        $this->post($url, array_replace($data, ['maximum' => 9]))->assertStatus(409);
        $this->post($url, $data)->assertStatus(303);
        $this->post($url, $data)->assertStatus(409);
        $this->assertDatabaseHas('ai_production_rules', ['locale' => 'az', 'category' => '*', 'maximum' => 8, 'ceiling' => 3]);
        $this->assertDatabaseHas('moderation_audits', ['decision' => 'production_rule']);
        $this->get('/az/moderation/audit?type=production_rule')->assertOk()->assertSee(__('automation.rules'));
    }

    public function test_weekly_suggestion_uses_only_four_completed_weeks_and_never_changes_the_rule(): void
    {
        $admin = $this->staff();
        app(Planner::class)->setRule($admin, 'az', 'family', 'confession', 1, 1, 1);
        $week = now(config('automation.production.timezone'))->startOfWeek(CarbonInterface::MONDAY);
        foreach (['guest', 'staff'] as $origin) {
            Confession::factory()->count(14)->create(['origin' => $origin, 'first_published_at' => $week->copy()->subDays(28)->utc()]);
        }
        Confession::factory()->create(['origin' => 'guest', 'first_published_at' => $week->copy()->utc()]);
        $this->get(self::URL.'?topic=family')->assertOk()->assertViewHas('suggested', 0)
            ->assertViewHas('recent', ['people' => 28, 'ai' => 0])->assertSee(__('automation.suggested'));
        $this->assertDatabaseHas('ai_production_rules', ['locale' => 'az', 'category' => 'family', 'ceiling' => 1]);
    }

    public function test_admin_can_select_a_priced_snapshot_without_enabling_or_funding_it(): void
    {
        Http::preventStrayRequests();
        $this->staff();
        $url = self::URL.'/settings';
        $model = 'gpt-5.4-mini-2026-03-17';
        $save = ['action' => 'save', 'version' => 1, 'monthly_budget' => 0, 'generation_budget' => 0, 'review_budget' => 0];
        $this->postJson($url, $save + ['model_profile' => 'arbitrary'])->assertJsonValidationErrors('model_profile');
        $this->post($url, $save + ['model_profile' => $model, 'input' => 1, 'output' => 1])->assertStatus(303);
        $this->assertSame(['model' => $model, 'input' => 75, 'output' => 450], Engine::profile());
        $this->assertFalse(Engine::ready());
        $this->assertDatabaseHas('automation_controls', ['model_profile' => $model, 'monthly_budget' => 0,
            'generation_budget' => 0, 'review_budget' => 0, 'publish' => false, 'generate' => false, 'approve' => false, 'review' => false]);
        $this->get(self::URL.'?section=settings')->assertOk()->assertSee('value="'.$model.'" selected', false);
        $this->post($url, $save + ['model_profile' => ''])->assertStatus(409);
        $this->post($url, ['action' => 'stop', 'version' => 1])->assertStatus(303);
        $this->assertSame($model, Engine::profile()['model']);
        $this->post($url, ['version' => 3, 'model_profile' => ''] + $save)->assertStatus(303);
        $this->assertNull(Engine::controls()->model_profile);
        Http::assertNothingSent();
    }

    public function test_story_plan_can_be_saved_and_previewed_without_enabling_generation(): void
    {
        Http::preventStrayRequests();
        $this->staff();
        $save = ['version' => 1, 'action' => 'save', 'monthly_budget' => 0, 'generation_budget' => 0, 'review_budget' => 0,
            'model_profile' => 'gpt-5.4-mini-2026-03-17', 'story_rotation' => '1'];
        $this->postJson(self::URL.'/settings', $save + ['story_model' => 'unknown'])->assertJsonValidationErrors('story_model');
        $this->post(self::URL.'/settings', $save + ['story_model' => 'gpt-6.3-astra'])->assertStatus(303);
        $this->get(self::URL.'?section=settings')->assertSee('value="gpt-6.3-astra" selected', false);
        $plan = $this->get(self::URL.'?section=plan&language=az')->assertOk()->assertSee(__('automation.rotation'));
        $this->assertCount(72, $plan->viewData('calendar'));
        $this->assertFalse((bool) Engine::controls()->generate);
        Http::assertNothingSent();
    }

    public function test_stopping_automation_works_with_stale_control_version_and_charges_no_failed_credential(): void
    {
        Http::preventStrayRequests();
        $this->staff();
        $save = ['version' => 1, 'action' => 'save', 'generation_budget' => 10, 'review_budget' => 20, 'languages' => ['az'], 'purposes' => ['generate', 'review', 'approve'], 'pilot' => ['az|comment']];
        $url = self::URL.'/settings';
        $invalid = array_replace($save, ['pilot' => ['en|comment']]);
        $this->postJson($url, $invalid)->assertUnprocessable()->assertJsonValidationErrors('pilot');
        $this->from(self::URL.'?section=settings')->post($url, $invalid)->assertSessionHasErrors('pilot');
        $this->post($url, $save)->assertStatus(303);
        $this->assertFalse(app(Engine::class)->enabled('approve', 'az', 'comment'));
        $this->post($url, $save)->assertStatus(409);
        $this->post($url, ['action' => 'stop', 'version' => 1])->assertStatus(303);
        $this->assertFalse((bool) Engine::controls()->review);
        $this->assertFalse((bool) Engine::controls()->generate);
        $this->assertDatabaseHas('moderation_audits', ['decision' => 'automation_stop']);
        Http::assertNothingSent();
    }

    private function openTestGate(): void
    {
        Http::preventStrayRequests();
        config(['automation.max_monthly_cents' => 1000, 'automation.enabled' => true, 'automation.key' => 'test-only', 'automation.model' => 'stub', 'automation.input_cents_per_million' => 1, 'automation.output_cents_per_million' => 1]);
        DB::table('automation_controls')->update(['languages' => '["az"]', 'generate' => true, 'review' => true, 'generation_budget' => 1, 'review_budget' => 1]);
    }

    public function test_editorial_feedback_and_monthly_limits_are_admin_only_and_version_checked(): void
    {
        $this->staff();
        $this->openTestGate();
        $url = self::URL.'/settings';
        $settings = ['action' => 'save', 'version' => 1, 'monthly_budget' => 1001, 'generation_budget' => 20, 'review_budget' => 10];
        $this->postJson($url, $settings)->assertUnprocessable()->assertJsonValidationErrors('monthly_budget');
        $settings['monthly_budget'] = 10;
        $this->post($url, $settings)->assertStatus(303);
        $this->assertSame(10, (int) Engine::controls()->monthly_budget);
        $this->post($url, ['monthly_budget' => 0] + $settings)->assertConflict();
        $this->assertSame(10, (int) Engine::controls()->monthly_budget);
        $this->get(self::URL.'?section=settings')->assertOk()->assertSee(__('ai_budget.monthly'));
    }

    private function responseFixture(array $data): array
    {
        return ['status' => 'completed', 'output' => [['type' => 'message', 'content' => [['type' => 'output_text', 'text' => json_encode($data)]]]]];
    }

    public function test_manual_draft_preview_publish_withdraw_and_machine_authorship(): void
    {
        $actor = $this->staff();
        $this->openTestGate();
        $brief = EditorialBrief::for('az', 'confession', 'family', app(Planner::class)->day(), 1);
        $body = '';
        for ($i = 1; mb_strlen(trim($body)) < $brief['min_chars']; $i++) {
            $body .= "Yerli sınağın $i nömrəli nümunə cümləsi. ";
        }
        Http::fake(['*' => Http::response($this->responseFixture(['title' => 'Yoxlama sətiri', 'body' => $body, 'premise' => 'sibling borrow book regret']))]);
        app(Planner::class)->setRule($actor, 'az', 'family', 'confession', 2, 2);
        $this->artisan('lavbe:produce')->assertExitCode(0);
        $draft = DB::table('ai_production_tasks')->where('status', 'draft')->sole();
        $metadata = json_decode($draft->brief, true);
        $this->assertEquals($brief, $metadata);
        $this->assertStringNotContainsString('sibling borrow book regret', $draft->brief);
        $this->assertNotNull($draft->premise_hash);
        $this->assertDatabaseCount('confessions', 0);
        $this->get(self::URL.'?section=drafts')->assertOk()->assertSee('Yoxlama sətiri');
        $input = ['id' => $draft->id, 'batch' => $draft->batch_id, 'language' => 'az', 'action' => 'publish'];
        $this->postJson(self::URL.'/drafts', $input + ['confirm' => 1, 'assessment' => 'risk'])->assertUnprocessable();
        $this->postJson(self::URL.'/drafts', $input + ['confirm' => 1, 'assessment' => 'untrusted text'])->assertUnprocessable();
        $input['assessment'] = 'natural';
        $this->post(self::URL.'/drafts', $input)->assertSessionHasErrors('confirm');
        config(['automation.enabled' => false]);
        $this->post(self::URL.'/drafts', $input + ['confirm' => 1])->assertConflict();
        $this->assertDatabaseHas('ai_production_tasks', ['id' => $draft->id, 'status' => 'draft']);
        config(['automation.enabled' => true]);
        $this->post(self::URL.'/drafts', $input + ['confirm' => 1])->assertStatus(303);
        $story = Confession::sole();
        $this->assertDatabaseHas('ai_production_tasks', ['id' => $draft->id, 'editor_assessment' => 'natural']);
        $this->assertDatabaseHas('automation_usage', ['production_task_id' => $draft->id, 'purpose' => 'generate']);
        $this->get(self::URL.'?section=settings')->assertOk()->assertSee(__('ai_budget.natural'))->assertDontSee('Yoxlama sətiri');
        unset($input['assessment']);
        $this->get('/az')->assertDontSee(__('automation.story_label'))->assertSee($story->author_alias);
        $this->get('/az/confession/'.$story->public_id)->assertOk()->assertDontSee(__('automation.story_label'))->assertSee($story->author_alias);
        $this->get(self::URL.'?section=drafts&state=published')->assertOk();
        $this->post(self::URL.'/drafts', array_replace($input, ['action' => 'batch', 'confirm' => 1]))->assertStatus(303);
        $this->assertFalse(Confession::public()->exists());
        Http::assertSentCount(1);
        Http::assertSent(fn ($r) => $r['store'] === false && $r['text']['format']['strict'] === true);
    }

    public function test_public_story_shows_the_ai_question_without_counting_it_as_reader_activity(): void
    {
        $story = Confession::factory()->create(['origin' => 'ai']);
        foreach (['ai' => 0, 'guest' => 1] as $origin => $expected) {
            $comment = ConfessionComment::query()->create([
                'origin' => $origin, 'confession_id' => $story->id, 'public_id' => (string) Str::uuid(),
                'status' => 'unpublished', 'author_alias' => 'Test', 'body' => 'Synthetic question?',
            ]);
            $revision = $comment->revisions()->create(['revision' => 1, 'body' => $comment->body, 'status' => 'approved']);
            $comment->update(['status' => 'public', 'public_revision_id' => $revision->id, 'published_at' => now()]);
            $this->get('/az/confession/'.$story->public_id)->assertOk()
                ->assertSee(__('automation.question_label'))->assertSee('Synthetic question?')
                ->assertViewHas('confession', fn ($item) => (int) $item->public_comment_count === $expected);
        }
    }

    public function test_http_errors_count_against_the_correct_budget_without_leaking_input(): void
    {
        $this->openTestGate();
        Http::fakeSequence()->push('', 302, ['Location' => 'https://example.invalid/'])->push($this->responseFixture(['verdict' => 'safe', 'reason' => 'acceptable']));
        $engine = app(Engine::class);
        $this->assertNull($engine->generate('az', 'confession', 'family'));
        $this->assertNull($engine->generate('az', 'confession', 'family'));
        $this->assertNull($engine->assess('az', 'comment', 'Only a test'));
        Http::assertSentCount(1);
        config(['automation.privacy_approved' => true, 'automation.notice_since' => now()->subMinute()->toDateTimeString()]);
        $this->assertSame('safe', $engine->assess('az', 'comment', 'Only a test')['verdict']);
        $this->assertSame(1, Engine::spent('review'));
        $this->assertSame(1, Engine::spent('generate'));
        $this->assertStringNotContainsString('Only a test', json_encode(DB::table('automation_usage')->get()));
        Http::assertSentCount(2);
    }
}
