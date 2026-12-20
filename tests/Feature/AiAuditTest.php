<?php

namespace Tests\Feature;

use App\Support\Automation\Budget;
use App\Support\Automation\Engine;
use App\Support\Automation\Production\EditorGate;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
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
        $this->assertFalse($engine->enabled('publish','az','confession'));
        Http::assertNothingSent();
    }
}
