<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Support\Automation\Budget;
use App\Support\Automation\Engine;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\SeedsEditorEvidence;
use Tests\TestCase;

final class AutomationBudgetTest extends TestCase
{
    use RefreshDatabase;
    use SeedsEditorEvidence;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(now('UTC')->setDate(2027, 1, 31)->setTime(19, 59, 57));
        Http::preventStrayRequests();
        config([
            'automation.production.timezone' => 'Asia/Baku',
            'automation.max_monthly_cents' => 10,
            'automation.enabled' => true,
            'automation.key' => 'stub',
            'automation.model' => 'fixture',
            'automation.input_cents_per_million' => 2,
            'automation.output_cents_per_million' => 4,
            'automation.privacy_approved' => true,
            'automation.notice_since' => now()->subHour()->toDateTimeString(),
        ]);
        DB::table('automation_controls')->update([
            'languages' => '["en","az"]', 'generate' => true, 'review' => true,
            'generation_budget' => 50, 'review_budget' => 50,
        ]);
    }

    public function test_profile_uses_reserved_tariff_even_when_changed_during_a_request(): void
    {
        $model = 'gpt-5.4-mini-2026-03-17';
        $controls = DB::table('automation_controls');
        $controls->update(['model_profile' => $model, 'monthly_budget' => 0]);
        $engine = app(Engine::class);
        $this->assertNull($engine->assess('az', 'comment', 'Synthetic'));
        $this->assertNull($engine->generate('en', 'confession', 'family'));
        $controls->update(['model_profile' => 'retired', 'monthly_budget' => 10]);
        $this->assertFalse(Engine::ready());
        $this->assertNull($engine->assess('az', 'comment', 'Synthetic'));
        Http::assertNothingSent();
        $this->assertDatabaseCount('automation_usage', 0);

        $controls->update(['model_profile' => $model]);
        Http::fake(function () use ($controls) {
            $controls->update(['model_profile' => 'gpt-5.4-nano-2026-03-17']);

            return Http::response(['status' => 'completed', 'usage' => ['input_tokens' => 40, 'output_tokens' => 20],
                'output' => [['type' => 'message', 'content' => [['type' => 'output_text',
                    'text' => json_encode(['verdict' => 'safe', 'reason' => 'acceptable'])]]]]]);
        });
        $this->assertNull($engine->assess('az', 'comment', 'Synthetic'));
        Http::assertSentCount(1);
        Http::assertSent(fn ($request) => $request['model'] === $model);
        $this->assertDatabaseHas('automation_usage', ['model' => $model, 'estimated_microcents' => 12000, 'failure_code' => 'disabled']);
    }

    public function test_only_story_writing_uses_the_premium_model_and_its_own_rates(): void
    {
        config(['automation.max_monthly_cents' => 500, 'automation.auto_publish' => true]);
        DB::table('automation_controls')->update(['story_model' => 'gpt-6.3-astra', 'model_profile' => 'gpt-5.4-mini-2026-03-17',
            'pilot' => '["az|confession"]', 'publish' => true, 'generation_budget' => 300]);
        $this->seedEvidence('az');
        Http::fake(fn () => Http::response(['status' => 'incomplete', 'usage' => ['input_tokens' => 100, 'output_tokens' => 20]]));
        $engine = app(Engine::class);
        $engine->generate('az', 'confession', 'family');
        $engine->generate('az', 'comment', 'family', 'Synthetic');
        $engine->assess('az', 'comment', 'Synthetic');
        $engine->checkDraft('az', 'confession', 'Synthetic');
        $this->assertSame(['gpt-6.3-astra', ...array_fill(0, 3, 'gpt-5.4-mini-2026-03-17')],
            Http::recorded()->map(fn ($pair) => $pair[0]['model'])->all());
        $this->assertSame([160000, 16500, 16500, 16500], DB::table('automation_usage')->orderBy('id')->pluck('estimated_microcents')->all());
        DB::table('automation_controls')->update(['story_model' => 'retired']);
        $this->assertFalse(Engine::ready());
        $engine->generate('az', 'confession', 'family');
        Http::assertSentCount(4);
    }

    public function test_invalid_prices_and_limits_cannot_enable_or_reserve_operations(): void
    {
        $fields = [
            'LAVBE_AI_INPUT_CENTS_PER_MILLION' => 'input_cents_per_million',
            'LAVBE_AI_OUTPUT_CENTS_PER_MILLION' => 'output_cents_per_million',
            'LAVBE_AI_MAX_DAILY_CENTS' => 'max_daily_cents',
            'LAVBE_AI_MAX_MONTHLY_CENTS' => 'max_monthly_cents',
        ];
        foreach ($fields as $name => $setting) {
            $prior = $_SERVER[$name] ?? null;
            $original = config('automation.'.$setting);
            try {
                foreach (['25 cents', '25.5', '1e3', 'true', '-2', '4294967296', '0'] as $invalid) {
                    $_SERVER[$name] = $invalid;
                    $amount = (require config_path('automation.php'))[$setting];
                    $this->assertSame(0, $amount, $name);
                    config(['automation.'.$setting => $amount]);
                    $this->assertFalse(Engine::ready());
                    $this->assertNull(app(Engine::class)->assess('az', 'comment', 'Synthetic'));
                }
                $_SERVER[$name] = '25';
                $this->assertSame(25, (require config_path('automation.php'))[$setting]);
            } finally {
                config(['automation.'.$setting => $original]);
                if ($prior === null) {
                    unset($_SERVER[$name]);
                } else {
                    $_SERVER[$name] = $prior;
                }
            }
        }
        $this->assertTrue(Engine::ready());
        $this->assertDatabaseCount('automation_usage', 0);
        Http::assertNothingSent();
    }

    public function test_both_channels_share_the_month_limit_and_reset_at_local_midnight(): void
    {
        Http::fake(fn () => Http::response([], 503));
        $engine = app(Engine::class);
        foreach ([0, 0, 0, 0, 50, 50, 50, 80, 80, 100] as $i => $expected) {
            $i % 2 ? $engine->generate('en', 'confession', 'family') : $engine->assess('az', 'comment', 'Synthetic');
            $this->assertSame($expected, Budget::monthly()['threshold']);
        }
        $engine->assess('az', 'comment', 'Synthetic');
        $engine->generate('en', 'confession', 'family');
        Http::assertSentCount(10);
        $this->assertSame(10, Budget::monthly()['reserved']);
        $this->travel(3)->seconds();
        $this->assertSame(['month' => '2027-02', 'cap' => 10, 'reserved' => 0, 'threshold' => 0], Budget::monthly());
        $engine->generate('en', 'confession', 'family');
        Http::assertSentCount(11);
        $this->assertSame(1, Budget::monthly()['reserved']);
    }

    public function test_current_configuration_applies_to_unstarted_requests_only_and_a_second_tick_sees_the_first_reservation(): void
    {
        $engine = app(Engine::class);
        config(['automation.max_monthly_cents' => 0]);
        DB::table('automation_controls')->update(['monthly_budget' => 1]);
        $this->assertSame(0, Budget::monthly()['cap']);
        $this->assertFalse(Engine::ready());
        $this->assertNull($engine->assess('az', 'comment', 'Synthetic'));
        $this->assertDatabaseCount('automation_usage', 0);
        config(['automation.max_monthly_cents' => 10]);
        $this->assertSame(1, Budget::monthly()['cap']);
        Http::fake(function () use ($engine) {
            if (Budget::monthly()['reserved'] === 1) {
                $engine->generate('en', 'confession', 'family');
            }

            return Http::response(['status' => 'incomplete', 'usage' => ['input_tokens' => 40, 'output_tokens' => 20]]);
        });
        $engine->assess('az', 'comment', 'Synthetic');
        Http::assertSentCount(1);
        $this->assertDatabaseHas('automation_usage', ['status' => 'failed', 'estimated_microcents' => 160]);
        config(['automation.output_cents_per_million' => 800]);
        $this->assertSame(160, (int) DB::table('automation_usage')->value('estimated_microcents'));
        DB::table('automation_controls')->update(['monthly_budget' => 0]);
        $this->assertSame(0, Budget::monthly()['cap']);
        $this->assertSame(0, Budget::monthly()['threshold']);
        $this->assertSame(1, Budget::monthly()['reserved']);
    }

    public function test_locale_costs_keep_rejected_work_and_quality_checks_without_double_counting_publications(): void
    {
        $base = ['day' => Engine::today(), 'locale' => 'az', 'kind' => 'confession', 'category' => 'family', 'batch_id' => (string) Str::uuid()];
        $story = Confession::factory()->create(['origin' => 'ai', 'locale' => 'az']);
        $published = DB::table('ai_production_tasks')->insertGetId($base + ['slot' => 1, 'status' => 'published', 'published_id' => $story->id]);
        $discarded = DB::table('ai_production_tasks')->insertGetId($base + ['slot' => 2, 'status' => 'skipped', 'editor_assessment' => 'language']);
        $usage = ['locale' => 'az', 'day' => Engine::today(), 'kind' => 'confession', 'model' => 'stub',
            'created_at' => now(), 'status' => 'completed', 'reserved_cents' => 1, 'estimated_microcents' => 120];
        foreach ([['generate', $published], ['quality', $published], ['generate', $discarded], ['review', null]] as [$purpose, $id]) {
            DB::table('automation_usage')->insert($usage + ['purpose' => $purpose, 'production_task_id' => $id]);
        }
        DB::table('automation_usage')->insert(['locale' => 'de', 'purpose' => 'generate', 'estimated_microcents' => null] + $usage);
        $report = Budget::report('2027-01');
        $this->assertSame(1, $report['az']['published']);
        $this->assertSame(4, $report['az']['reserved']);
        $this->assertSame(480, $report['az']['estimate']);
        $this->assertEquals(360, $report['az']['unit']);
        $this->assertEquals(120, $report['az']['rows']->firstWhere('editor_assessment', 'language')->estimate);
        $this->assertNull($report['de']['estimate']);
        $this->assertNull($report['de']['unit']);
        $this->assertNull(Budget::unitCost($report));

        DB::table('automation_usage')->where('locale', 'de')->update(['estimated_microcents' => 40]);
        foreach ([
            ['public', null, 1],
            ['hidden', null, 0],
            ['public', null, 1],
            ['public', now(), 0],
        ] as [$status, $deletedAt, $visible]) {
            DB::table('confessions')->where('id', $story->id)->update(['status' => $status, 'deleted_at' => $deletedAt]);
            $report = Budget::report('2027-01');
            $this->assertSame($visible, $report['az']['published']);
            $this->assertSame(360, $report['az']['story_cost']);
            $this->assertSame(400, $report->sum('story_cost'));
            $this->assertEquals($visible ? 360 : null, $report['az']['unit']);
            $this->assertSame($visible ? 400.0 : null, Budget::unitCost($report));
        }
    }
}
