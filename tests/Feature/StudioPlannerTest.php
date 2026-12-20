<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\User;
use App\Support\Automation\Engine;
use App\Support\Automation\Production\EditorialBrief;
use App\Support\Automation\Production\Planner;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Search\SearchConsoleClient;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\TestCase;

class StudioPlannerTest extends TestCase
{
    use RefreshDatabase;

    private const URL = '/az/moderation/automation';

    private function staff(): User
    {
        $user = User::factory()->create();
        ModeratorGrant::query()->create(['user_id' => $user->id, 'role' => 'admin', 'locale' => '*', 'reason' => 'Synthetic test']);
        ModeratorMfa::query()->create(['user_id' => $user->id, 'confirmed_at' => now()]);
        $this->actingAs($user)->withSession($this->verifiedStaffSession($user));

        return $user;
    }

    public function test_seven_days_match_the_live_planner_without_side_effects_even_when_clocks_change(): void
    {
        Http::preventStrayRequests();
        config(['automation.production.timezone' => 'Europe/Berlin']);
        $this->travelTo(now('Europe/Berlin')->setDate(2026, 10, 23)->setTime(23, 45));
        $planner = app(Planner::class);
        $planner->setRule($this->staff(), '*', '*', 'confession', 2, 17, 3);
        $screen = $this->get(self::URL.'?topic=family')->assertOk()->assertSee(__('studio.weekly'));
        $week = $screen->viewData('week');
        $this->assertCount(7, $week);
        $this->assertSame($week, $planner->forecast($screen->viewData('row')));
        $this->assertSame(EditorialBrief::for('az', 'confession', 'family', $planner->day(), 1), $screen->viewData('brief'));
        $targets = [];
        foreach ($week as $day) {
            $this->assertSame($day['date'], $planner->day());
            $rows = collect($planner->rows())->where('kind', 'confession');
            $this->assertSame($day['target'], $rows->first(fn ($r) => $r['locale'] === 'az' && $r['category'] === 'family')['target']);
            $targets = array_merge($targets, $rows->pluck('target')->all());
            $this->travelTo(now('Europe/Berlin')->addDay());
        }
        $this->assertGreaterThan(1, count(array_unique($targets)));
        $this->assertGreaterThanOrEqual(2, min($targets));
        $this->assertLessThanOrEqual(17, max($targets));
        $this->assertDatabaseCount('ai_production_tasks', 0);
        Http::assertNothingSent();
    }

    public function test_shared_budget_varies_by_day_and_reduces_instead_of_moving_unused_capacity_to_other_languages(): void
    {
        $this->freezeTime();
        $planner = app(Planner::class);
        config(['automation.production.daily_limit' => 25, 'automation.production.daily_min_percent' => 70]);
        DB::table('automation_controls')->update(['languages' => '["az","en"]']);
        $planner->setRule($this->staff(), '*', '*', 'confession', 2, 2);
        $rows = $planner->rows();
        $draws = [];
        for ($day = 0; $day < 21; $day++) {
            $pool = $planner->pool($rows);
            $this->assertSame($pool, $planner->pool($rows));
            $draws[] = $pool['target'];
            $this->travel(1)->day();
        }
        $this->assertGreaterThan(1, count(array_unique($draws)));
        $this->assertGreaterThanOrEqual(18, min($draws));
        $this->assertLessThanOrEqual(25, max($draws));
        foreach (['az', 'az', 'az', 'de', 'en'] as $locale) {
            Confession::factory()->create(['origin' => 'guest', 'locale' => $locale, 'category_key' => 'family', 'first_published_at' => now()]);
        }
        $pool = $planner->pool($planner->rows());
        $this->assertSame(3, $pool['people']);
        $this->assertSame($pool['target'] - 3, $pool['available']);
        config(['automation.production.daily_limit' => 2, 'automation.production.daily_min_percent' => 100]);
        $this->assertSame(0, $planner->pool($planner->rows())['available']);
        $this->withSession($this->verifiedStaffSession(auth()->user()))
            ->get(self::URL)->assertOk()->assertViewHas('limit', 0);
        config(['automation.production.daily_limit' => 0]);
        $this->assertSame(0, $planner->pool($rows)['target']);
    }

    public function test_rotation_considers_attempts_and_covers_the_languages_before_repeating_a_topic(): void
    {
        $this->freezeTime();
        $planner = app(Planner::class);
        $planner->setRule($this->staff(), '*', '*', 'confession', 2, 2);
        $count = count(app(LocaleRegistry::class)->all());
        $record = ['category' => 'family', 'kind' => 'confession', 'batch_id' => (string) Str::uuid(), 'slot' => 1, 'status' => 'failed'];
        DB::table('ai_production_tasks')->insert($record + ['locale' => 'az', 'day' => now(config('automation.production.timezone'))->subDay()->toDateString()]);
        $queue = $planner->schedule($planner->rows());
        $this->assertSame($queue, $planner->schedule($planner->rows()));
        $firstPass = array_slice($queue, 0, $count);
        $this->assertCount($count, array_unique(array_column($firstPass, 'locale')));
        $this->assertSame('az', $firstPass[$count - 1]['locale']);
        $this->assertNotSame('family', $firstPass[$count - 1]['category']);
        DB::table('ai_production_tasks')->insert($record + ['locale' => 'en', 'day' => $planner->day()]);
        $next = array_slice($planner->schedule($planner->rows()), 0, $count - 1);
        $this->assertNotContains('en', array_column($next, 'locale'));
    }

    public function test_scoped_override_can_be_removed_only_after_a_signed_preview_and_never_for_global_rules(): void
    {
        $planner = app(Planner::class);
        $admin = $this->staff();
        $planner->setRule($admin, 'az', '*', 'confession', 1, 3, 2);
        $planner->setRule($admin, 'az', 'family', 'confession', 0, 0);
        $data = ['language' => 'az', 'topic' => 'family', 'kind' => 'confession', 'scope' => 'pair', 'minimum' => 0, 'maximum' => 0, 'ceiling' => 0, 'version' => 1, 'inherit' => 1];
        $path = self::URL.'/rule';
        $this->post($path, ['scope' => 'global', 'action' => 'preview'] + $data)->assertStatus(422);
        $preview = $this->post($path, ['action' => 'preview'] + $data)->assertOk()->viewData('preview');
        $this->assertSame(['affected' => 1, 'maximum' => 36, 'ceiling' => 24], $preview['impact']);
        $apply = ['action' => 'apply', 'signature' => $preview['signature']] + $data;
        $this->post($path, array_diff_key($apply, ['inherit' => 1]))->assertStatus(409);
        $this->post($path, $apply)->assertStatus(303);
        $this->post($path, $apply)->assertStatus(409);
        $this->assertDatabaseMissing('ai_production_rules', ['locale' => 'az', 'category' => 'family']);
        $this->assertSame('language', $this->get(self::URL.'?topic=family')->viewData('row')['source']);
    }

    public function test_safe_usage_counts_and_failure_codes_without_saving_provider_messages_or_credentials(): void
    {
        $this->staff();
        Http::preventStrayRequests();
        $url = self::URL.'?section=settings';
        $this->get($url)->assertOk()->assertSee(__('studio.credential'))->assertSee(__('studio.missing'));
        config(['automation.max_monthly_cents' => 1000, 'automation.enabled' => true, 'automation.privacy_approved' => true, 'automation.notice_since' => now()->subMinute()->format('Y-m-d H:i:s'),
            'automation.key' => 'only-for-fake-requests', 'automation.model' => 'test-model', 'automation.input_cents_per_million' => 1, 'automation.output_cents_per_million' => 1]);
        DB::table('automation_controls')->update(['languages' => '["az"]', 'review' => true, 'review_budget' => 3]);
        Http::fake(['*' => Http::sequence()->push(['status' => 'completed', 'usage' => ['input_tokens' => 421, 'output_tokens' => 62],
            'output' => [['type' => 'message', 'content' => [['type' => 'output_text', 'text' => json_encode(['verdict' => 'safe', 'reason' => 'acceptable'])]]]]])
            ->push(['error' => 'private diagnostic'], 429)->push(['status' => 'incomplete', 'usage' => ['input_tokens' => -1, 'output_tokens' => '123']])]);
        $engine = app(Engine::class);
        $call = fn () => $engine->assess('az', 'comment', 'Süni yoxlama cümləsi');
        $this->assertSame('safe', $call()['verdict']);
        $this->assertNull($call());
        $this->assertNull($call());
        $this->assertNull($call());
        Http::assertSentCount(3);
        $this->assertDatabaseHas('automation_usage', ['status' => 'completed', 'failure_code' => null, 'input_tokens' => 421, 'output_tokens' => 62]);
        $this->assertDatabaseHas('automation_usage', ['status' => 'failed', 'failure_code' => 'invalid', 'input_tokens' => null, 'output_tokens' => null]);
        $this->get($url)->assertOk()->assertSee('HTTP 429')->assertSee(__('studio.input').' 421')->assertSee(__('studio.output').' 62')
            ->assertDontSee('only-for-fake-requests')->assertDontSee('private diagnostic')->assertDontSee('Süni yoxlama cümləsi');
    }

    public function test_localized_briefs_and_server_status_render_in_all_staff_languages_without_external_calls(): void
    {
        $this->staff();
        Http::preventStrayRequests();
        config(['seo.topic_demand_enabled' => true]);
        $month = now(config('automation.production.timezone'))->startOfMonth()->subMonth()->format('Y-m');
        DB::table('growth_search_topics')->insert(['site_key' => app(SearchConsoleClient::class)->siteKey(),
            'month' => $month, 'country' => 'AZE', 'locale' => 'az', 'category_key' => 'family', 'intent' => 'all',
            'impressions' => 101, 'clicks' => 9, 'fetched_at' => now()]);
        DB::table('ai_production_tasks')->insert(['day' => Engine::today(), 'locale' => 'az', 'kind' => 'confession',
            'category' => 'family', 'slot' => 1, 'status' => 'skipped', 'editor_assessment' => 'repeat', 'batch_id' => (string) Str::uuid()]);
        foreach (app(LocaleRegistry::class)->all() as $language) {
            $url = '/'.$language['segment'].'/moderation/automation';
            $plan = $this->get($url.'?topic=family')->assertOk()->assertSee(config('editorial')[$language['code']]['register'])->assertDontSee('studio.weekly');
            $plan->assertSee(trans('topics.label', [], $language['code']))->assertSee($plan->viewData('brief')['subject']);
            $this->get($url.'?kind=comment')->assertOk()->assertSee(__('automation.question_label'))->assertDontSee('studio.chars');
            $this->get($url.'?section=settings')->assertOk()->assertSee('OpenAI')->assertDontSee('studio.credential')
                ->assertSee(trans('ai_budget.flagged', [], $language['code']))->assertDontSee('ai_budget.sample_rule')
                ->assertDontSee('state.rejected');
            $this->assertSame(array_keys(trans('ai_budget', [], 'en')), array_keys(trans('ai_budget', [], $language['code'])));
            if ($language['code'] === 'az') {
                $plan->assertSee('Google Search Console')->assertSee('101');
            }
            $this->assertSame(array_keys(trans('studio', [], 'en')), array_keys(trans('studio', [], $language['code'])));
        }
        Http::assertNothingSent();
    }
}
