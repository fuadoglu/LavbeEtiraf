<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Support\Automation\Budget;
use App\Support\Automation\Engine;
use App\Support\Automation\Production\Draft;
use App\Support\Automation\Production\EditorGate;
use App\Support\Automation\Production\Planner;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\SeedsEditorEvidence;
use Tests\TestCase;

final class AiAuditTest extends TestCase
{
    use RefreshDatabase;
    use SeedsEditorEvidence;

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
        $this->freezeTime();
        config(['automation.enabled' => true, 'automation.auto_publish' => true, 'automation.key' => 'synthetic',
            'automation.max_monthly_cents' => 200, 'automation.story_timeout' => 30]);
        DB::table('automation_controls')->update(['languages' => '["az","en"]', 'generate' => true, 'publish' => true,
            'model_profile' => 'gpt-5.4-mini-2026-03-17', 'story_model' => 'gpt-6.3-astra',
            'generation_budget' => 200, 'pilot' => '["az|confession","az|comment","en|confession"]']);
    }

    public function test_month_and_day_settle_once_after_final_usage_and_keep_uncertain_holds(): void
    {
        $this->seedEvidence('az');
        $engine = app(Engine::class);
        $calls = 0;
        Http::fake(function ($r, $opts) use (&$calls) {
            $calls++;
            $this->assertSame(18, (int) $opts['timeout']);
            $this->assertGreaterThan(0, Budget::monthly()['reserved']);
            $usage = match ($calls) {
                3 => ['input_tokens' => 100],
                4 => ['input_tokens' => 0, 'output_tokens' => 0],
                default => ['input_tokens' => 100, 'output_tokens' => 50],
            };

            return Http::response(['status' => 'completed', 'usage' => $usage, 'output' => [
                ['type' => 'message', 'content' => [['type' => 'output_text', 'text' => '{"verdict":"safe","reason":"acceptable"}']]],
            ]]);
        });
        for ($n = 1; $n <= 4; $n++) {
            $this->assertTrue($engine->checkDraft('az', 'confession', 'Synthetic draft'));
            $this->assertSame(max(1, $n - 1), Engine::spent('generate'));
        }
        $this->assertSame(3, Budget::monthly()['reserved']);
        $this->assertSame(4, (int) DB::table('automation_usage')->sum('reserved_cents'));
        $this->assertSame(4, DB::table('automation_usage')->whereNotNull('elapsed_ms')->count());
        $this->assertSame(2060000, Budget::committed(DB::table('automation_usage as u')));
    }

    public function test_timeout_and_unknown_result_never_release_or_retry_a_story(): void
    {
        Http::fake(function ($r, $opts) {
            $this->assertSame(30, (int) $opts['timeout']);

            return Http::failedConnection();
        });
        $this->assertNull(app(Engine::class)->generate('az', 'confession', 'family'));
        $hold = (int) DB::table('automation_usage')->sole()->reserved_cents;
        $this->assertGreaterThan(1, $hold);
        $this->assertSame($hold, Budget::monthly()['reserved']);
        $this->assertSame($hold, Engine::spent('generate'));
        Http::assertSentCount(1);
    }

    public function test_editor_gate_is_local_to_language_kind_model_policy_and_time_window(): void
    {
        $engine = app(Engine::class);
        $this->assertFalse($engine->enabled('publish', 'az', 'confession'));
        $this->assertTrue($engine->enabled('generate', 'az', 'confession'));
        $this->seedEvidence('az');
        $this->assertTrue($engine->enabled('publish', 'az', 'confession'));
        $this->assertFalse($engine->enabled('publish', 'az', 'comment'));
        $this->assertFalse($engine->enabled('publish', 'en', 'confession'));
        $old = Engine::controls();
        DB::table('automation_controls')->update(['story_model' => null]);
        $this->assertFalse(EditorGate::qualified(Engine::controls(), 'az', 'confession'));
        DB::table('automation_controls')->update(['story_model' => $old->story_model]);
        $this->travel(90)->days();
        $this->assertFalse($engine->enabled('publish', 'az', 'confession'));
        $this->travelBack();
        DB::table('ai_production_tasks')->where('slot', 3)->update(['status' => 'withdrawn']);
        $this->assertFalse($engine->enabled('publish', 'az', 'confession'));
        DB::table('ai_production_tasks')->where('slot', 3)->update(['status' => 'skipped', 'editor_assessment' => 'repeat']);
        $this->assertFalse($engine->enabled('publish', 'az', 'confession'));
        DB::table('ai_production_tasks')->where('slot', 3)->update(['status' => 'published', 'editor_assessment' => 'natural']);
        config(['automation.policy' => 'new-policy']);
        $this->assertFalse($engine->enabled('publish', 'az', 'confession'));
        Http::assertNothingSent();
    }

    public function test_recent_human_supply_tapers_rotation_and_never_credits_ai_or_hidden_stories(): void
    {
        DB::table('automation_controls')->update(['story_rotation' => true]);
        DB::table('ai_production_rules')->where('kind', 'confession')->update(['minimum' => 1, 'maximum' => 1, 'ceiling' => 1]);
        $planner = app(Planner::class);
        $active = collect($planner->rows())->firstWhere('capacity', 1);
        $code = $active['locale'];
        $today = now(config('automation.production.timezone'))->startOfDay();
        $day = function (int $days, array $fields = []) use ($code, $today) {
            $published = $today->copy()->subDays($days)->utc();
            Confession::factory()->create($fields + ['locale' => $code, 'origin' => 'guest', 'first_published_at' => $published, 'published_at' => $published]);
        };
        $day(1, ['origin' => 'ai']);
        $day(3, ['status' => 'hidden']);
        $day(31);
        $day(0, ['category_key' => $active['category'] === 'family' ? 'work' : 'family']);
        $select = fn () => collect($planner->rows())->first(fn ($r) => $r['locale'] === $code && $r['category'] === $active['category'] && $r['kind'] === 'confession');
        $this->assertSame(1, $select()['capacity']);
        for ($i = 1; $i <= 30; $i++) {
            $day($i, ['origin' => $i % 2 ? 'guest' : 'staff']);
        }
        $row = $select();
        $this->assertSame(0, $row['capacity']);
        $this->assertSame(7, $row['signals']['week']);
        $this->assertSame(30, $row['signals']['total']);
        $this->assertSame(1, $row['signals']['reduction']);
        $this->assertSame($row, $select());
        Http::assertNothingSent();
    }

    public function test_traffic_and_topic_gaps_rank_equal_candidates_without_leapfrogging_other_languages(): void
    {
        config(['seo.category_min_public_items' => 3]);
        DB::table('ai_production_rules')->where('kind', 'confession')->update(['minimum' => 1, 'maximum' => 1, 'ceiling' => 1]);
        $planner = app(Planner::class);
        $month = now(config('automation.production.timezone'))->startOfMonth()->subMonth()->format('Y-m');
        DB::table('public_traffic_months')->insert(['month' => $month, 'locale' => 'az', 'surface' => 'home', 'responses' => 900]);
        Confession::factory()->create(['origin' => 'ai', 'first_published_at' => now()->subDays(2), 'published_at' => now()->subDays(2)]);
        $queue = $planner->schedule($planner->rows());
        $this->assertSame('az', $queue[0]['locale']);
        $this->assertNotSame('family', $queue[0]['category']);
        $this->assertSame(17, count(array_unique(array_column(array_slice($queue, 0, 17), 'locale'))));
        $this->assertSame(204, count($queue));
    }

    public function test_old_translated_plot_is_detected_after_it_leaves_recent_window(): void
    {
        config(['production.recent_comparisons' => 1]);
        $task = (object) ['id' => 1, 'locale' => 'en', 'kind' => 'confession'];
        $fields = Draft::validate($task, ['title' => 'The missing cup', 'body' => 'I left a cup on a shelf behind the books.', 'premise' => 'sibling hide mug regret'])->store($task);
        $base = ['category' => 'family', 'locale' => 'en', 'kind' => 'confession', 'day' => now()->subDays(300)->toDateString(), 'batch_id' => (string) Str::uuid(), 'status' => 'expired'];
        DB::table('ai_production_tasks')->insert($base + ['slot' => 1, 'premise_signatures' => $fields['premise_signatures']]);
        DB::table('ai_production_tasks')->insert($base + ['slot' => 2, 'premise_signatures' => '[]']);
        $task->locale = 'az';
        $draft = Draft::validate($task, ['title' => 'Qutu', 'body' => 'Bu gün evdə bir fincan tapdım.', 'premise' => 'brother conceal cup remorse']);
        $this->assertNull($draft->store($task));
        $this->travel(70)->days();
        $this->assertNotNull($draft->store($task));
        Http::assertNothingSent();
    }

    public function test_unit_cost_includes_unsuccessful_locales_and_preserves_unknown_usage(): void
    {
        $report = collect([
            ['story_calls' => 4, 'published' => 2, 'story_cost' => 2000],
            ['story_calls' => 1, 'published' => 0, 'story_cost' => 400],
        ]);
        $this->assertEquals(1200, Budget::unitCost($report));
        $this->assertNull(Budget::unitCost($report->push(['story_calls' => 1, 'published' => 0, 'story_cost' => null])));
        $this->assertNull(Budget::unitCost(collect()));
    }
}
