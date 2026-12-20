<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Models\ModeratorGrant;
use App\Models\User;
use App\Support\Automation\Engine;
use App\Support\Automation\Production\Planner;
use App\Support\Automation\Production\Studio;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Mockery\MockInterface;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Tests\TestCase;

final class ProductionStudioTest extends TestCase
{
    use RefreshDatabase;

    private User $admin;

    private Planner $planner;

    private const STORY = ['title' => 'Məktub', 'body' => 'Sınaq üçün bir xatirə yazıb üstünü pozdum.'];

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(now()->setTimezone('UTC')->setDate(2026, 12, 5)->setTime(13, 0));
        Http::preventStrayRequests();
        config(['automation.production.daily_limit' => 25, 'automation.production.batch' => 3, 'automation.production.timezone' => 'Asia/Baku']);
        $this->admin = User::factory()->create();
        ModeratorGrant::query()->create(['user_id' => $this->admin->id, 'role' => 'admin', 'locale' => '*', 'reason' => 'Synthetic staff']);
        $this->planner = app(Planner::class);
    }

    private function engine(bool $publish = false): MockInterface
    {
        $mock = $this->mock(Engine::class);
        $mock->shouldReceive('enabled')->andReturnUsing(fn ($purpose) => $purpose === 'generate' || $publish);

        return $mock;
    }

    private function plan(int $target = 1, string $kind = 'confession'): void
    {
        $this->planner->setRule($this->admin, 'az', 'family', $kind, $target, $target);
    }

    private function row(): array
    {
        return collect($this->planner->rows())->firstWhere(fn ($r) => $r['locale'] === 'az' && $r['category'] === 'family' && $r['kind'] === 'confession');
    }

    public function test_all_pairs_rules_specificity_stable_day_boundary_and_dry_run(): void
    {
        $this->assertCount(408, $this->planner->rows());
        $this->assertSame(204, $this->planner->preview('*', '*', 'confession', 1, 2)['affected']);
        $this->planner->setRule($this->admin, '*', '*', 'confession', 1, 3);
        $this->planner->setRule($this->admin, 'az', '*', 'confession', 4, 7, 2);
        $this->assertSame('language', $this->row()['source']);
        $this->assertSame(2, $this->row()['remaining']);
        $this->plan(0);
        $this->assertSame(11, $this->planner->preview('az', '*', 'confession', 1, 1)['affected']);
        $this->assertSame(0, $this->row()['target']);
        $this->assertSame('pair', $this->row()['source']);
        $before = array_column($this->planner->rows(), 'target');
        $this->artisan('lavbe:produce --limit=0')->assertSuccessful();
        $this->artisan('lavbe:produce')->assertSuccessful();
        $this->assertSame($before, array_column($this->planner->rows(), 'target'));
        $this->assertDatabaseCount('ai_production_days', 408);
        $this->assertDatabaseCount('ai_production_tasks', 0);
        $this->travelTo(now()->setTime(20, 0));
        $this->artisan('lavbe:produce --limit=0')->assertSuccessful();
        $this->assertDatabaseCount('ai_production_days', 816);
        $this->assertDatabaseHas('ai_production_days', ['day' => '2026-12-06', 'locale' => 'pt-BR']);
        Http::assertNothingSent();
    }

    public function test_draft_is_private_encrypted_once_and_publication_and_withdrawal_are_audited(): void
    {
        $this->plan();
        $mock = $this->engine();
        $mock->shouldReceive('generate')->once()->andReturn(self::STORY);
        $mock->shouldNotReceive('checkDraft');
        $studio = app(Studio::class);
        $batch = $studio->run()['batch'];
        $this->assertSame(0, $studio->run()['attempted']);
        $draft = $studio->drafts('az', 'draft', $batch)->first();
        $this->assertSame(self::STORY['body'], $draft->body);
        $this->assertStringNotContainsString($draft->title, DB::table('ai_production_tasks')->value('ciphertext'));
        $this->assertDatabaseCount('confessions', 0);
        $this->assertDatabaseCount('moderation_outbox', 0);
        $this->assertTrue($studio->decide($this->admin, $draft->id, 'publish'));
        $this->assertFalse($studio->decide($this->admin, $draft->id, 'publish'));
        $story = Confession::query()->public()->sole();
        $this->assertSame('ai', $story->origin);
        $this->assertNotEmpty($draft->brief['subtopic_key']);
        $this->assertSame($draft->brief['subtopic_key'], $story->publicRevision->subtopic_key);
        $this->assertDatabaseHas('confession_subtopics', ['confession_id' => $story->id, 'subtopic_key' => $draft->brief['subtopic_key']]);
        $this->get('/az/topics/'.$story->category_key.'/'.$draft->brief['subtopic_key'])->assertOk()->assertSee($story->author_alias);
        $this->post('/az/search', ['category' => $story->category_key, 'subtopic' => $draft->brief['subtopic_key']])
            ->assertOk()->assertSee($story->public_id);
        $this->assertNull($story->age_confirmed_at);
        $this->assertNull($story->ownership);
        $this->assertSame(1, $this->row()['ai']);
        $this->assertDatabaseHas('moderation_outbox', ['event_type' => 'publish', 'target_public_id' => $story->public_id]);
        $this->assertDatabaseHas('ai_production_tasks', ['status' => 'published', 'ciphertext' => null]);
        $this->assertSame($story->title, $studio->drafts('az', 'published')->first()->title);
        $this->assertSame(1, $studio->withdrawBatch($this->admin, $batch));
        $this->assertNull($studio->drafts('az', 'withdrawn')->first()->title);
        $this->assertSame(0, $studio->withdrawBatch($this->admin, $batch));
        $this->assertDatabaseHas('moderation_outbox', ['event_type' => 'withdraw', 'target_public_id' => $story->public_id]);
        $this->assertSame(0, Confession::query()->public()->count());
        $this->assertSame(0, $studio->run()['attempted']);
        $this->assertDatabaseCount('confession_search_documents', 0);
    }

    public function test_discarded_draft_records_structured_editor_feedback_without_text_or_false_approval(): void
    {
        $this->plan();
        $this->engine()->shouldReceive('generate')->once()->andReturn(self::STORY);
        $studio = app(Studio::class);
        $studio->run();
        $draft = $studio->drafts('az', 'draft')->first();
        $this->assertTrue($studio->decide($this->admin, $draft->id, 'skip', 'repeat'));
        $this->assertFalse($studio->decide($this->admin, $draft->id, 'skip', 'language'));
        $this->assertDatabaseHas('ai_production_tasks', ['status' => 'skipped', 'editor_assessment' => 'repeat', 'ciphertext' => null]);
        $audit = DB::table('moderation_audits')->where('decision', 'production_skipped')->sole();
        $this->assertSame('repeat', json_decode($audit->grant_snapshot, true)['editor_assessment']);
        $this->assertStringNotContainsString(self::STORY['body'], $audit->grant_snapshot);
        $this->assertDatabaseCount('confessions', 0);
    }

    public function test_sqlite_planner_reserves_the_writer_before_reading_and_releases_it_after_commit(): void
    {
        if (! extension_loaded('pdo_sqlite')) {
            $this->markTestSkipped('SQLite only');
        }
        $file = tempnam(sys_get_temp_dir(), 'lavbe-plan-');
        $original = DB::getDefaultConnection();
        config(['database.connections.plan_test' => ['driver' => 'sqlite', 'database' => $file]]);
        try {
            DB::setDefaultConnection('plan_test');
            DB::statement('CREATE TABLE automation_controls (id INTEGER PRIMARY KEY, version INTEGER NOT NULL)');
            DB::table('automation_controls')->insert(['id' => 1, 'version' => 7]);
            $other = new \PDO('sqlite:'.$file);
            $other->exec('PRAGMA busy_timeout = 0');
            DB::transaction(function () use ($other): void {
                $this->planner->lock();
                try {
                    $other->exec('BEGIN IMMEDIATE');
                    $this->fail('A second planner acquired the same write reservation');
                } catch (\PDOException $e) {
                    $this->assertSame(5, $e->errorInfo[1]); // SQLITE_BUSY
                }
            });
            $other->exec('BEGIN IMMEDIATE');
            $this->assertSame(7, (int) $other->query('SELECT version FROM automation_controls')->fetchColumn());
            $other->exec('ROLLBACK');
        } finally {
            unset($other);
            DB::setDefaultConnection($original);
            DB::purge('plan_test');
            unlink($file);
        }
    }

    public function test_parallel_tick_and_organic_publication_while_provider_is_running(): void
    {
        $this->plan();
        $mock = $this->engine(true);
        $mock->shouldReceive('generate')->once()->andReturnUsing(function () {
            $this->assertSame(0, app(Studio::class)->run()['attempted']);
            Confession::factory()->create(['origin' => 'guest', 'first_published_at' => now()]);

            return self::STORY;
        });
        $mock->shouldNotReceive('checkDraft');
        $this->assertSame(0, app(Studio::class)->run()['errors']);
        $this->assertDatabaseHas('ai_production_tasks', ['status' => 'skipped', 'ciphertext' => null]);
        $this->assertSame(1, $this->row()['guest']);
        $this->assertSame(0, $this->row()['remaining']);
    }

    public function test_only_one_benign_question_on_ai_story_and_no_question_on_guest_story(): void
    {
        $this->plan(3, 'comment');
        Confession::factory()->create(['origin' => 'guest']);
        $mock = $this->engine(true);
        $mock->shouldReceive('generate')->once()->with('az', 'comment', 'family', self::STORY['body'], \Mockery::type('array'), \Mockery::type('int'))
            ->andReturn(['title' => '', 'body' => 'Sən bu məktubda nə yazardın?']);
        $mock->shouldReceive('checkDraft')->once()->andReturnTrue();
        $studio = app(Studio::class);
        $this->assertSame(0, $studio->run()['attempted']);
        $story = Confession::factory()->create(self::STORY + ['origin' => 'ai']);
        $result = $studio->run();
        $this->assertSame(0, $result['errors']);
        $this->assertSame(0, $studio->run()['attempted']);
        $comment = ConfessionComment::query()->publicApproved()->sole();
        $this->assertSame($story->id, $comment->confession_id);
        $this->assertSame('ai', $comment->origin);
        $this->assertNull($comment->ownership);
        $published = $studio->drafts('az', 'published')->first();
        $this->assertSame($comment->body, $published->body);
        $this->assertSame($story->title, $published->title);
        $this->assertDatabaseHas('moderation_audits', ['decision' => 'production_published', 'actor_user_id' => null]);
        $this->assertSame(1, $studio->withdrawBatch($this->admin, $result['batch']));
        $this->assertSame(0, ConfessionComment::query()->publicApproved()->count());
        $this->assertSame(0, $studio->run()['attempted']);
    }

    public function test_person_arrives_or_parent_closes_before_automatic_publication(): void
    {
        $this->plan(1, 'comment');
        $story = Confession::factory()->create(self::STORY + ['origin' => 'ai']);
        $mock = $this->engine(true);
        $mock->shouldReceive('generate')->once()->andReturn(['body' => 'Bu halda sən nə edərdin?']);
        $mock->shouldReceive('checkDraft')->once()->andReturnUsing(function () use ($story) {
            $story->update(['reviews_open' => false]);

            return true;
        });
        $this->assertSame(0, app(Studio::class)->run()['errors']);
        $this->assertDatabaseHas('ai_production_tasks', ['status' => 'skipped']);
        $this->assertDatabaseCount('confession_comments', 0);
    }

    public function test_new_quota_and_revoked_admin_cannot_publish_an_old_draft(): void
    {
        $this->plan();
        $this->engine()->shouldReceive('generate')->once()->andReturn(self::STORY);
        $studio = app(Studio::class);
        $studio->run();
        $task = $studio->drafts('az')->first();
        $this->plan(0);
        $this->assertFalse($studio->decide($this->admin, $task->id, 'publish'));
        $this->assertDatabaseMissing('ai_production_tasks', ['status' => 'published']);
        ModeratorGrant::query()->update(['is_active' => false]);
        $this->expectException(HttpException::class);
        $studio->decide($this->admin, $task->id, 'skip');
    }

    public function test_bad_or_duplicate_text_is_not_automatically_published_and_failed_checks_require_review(): void
    {
        $this->plan(3);
        $mock = $this->engine(true);
        $mock->shouldReceive('generate')->times(3)->andReturn(['title' => 'Test', 'body' => 'https://example.org'], self::STORY, self::STORY);
        $mock->shouldReceive('checkDraft')->once()->andReturnFalse();
        $studio = app(Studio::class);
        foreach (range(1, 3) as $_) {
            $this->assertSame(0, $studio->run()['errors']);
        }
        $this->assertSame(1, $studio->drafts('az', 'draft')->total());
        $this->assertSame(2, $studio->drafts('az', 'failed')->total());
        $this->assertDatabaseCount('confessions', 0);
        $this->travel(1)->day();
        $studio->run(0);
        $this->assertDatabaseHas('ai_production_tasks', ['status' => 'expired', 'ciphertext' => null]);
    }

    public function test_first_publications_hold_slots_once_and_pending_reservation_expires(): void
    {
        $this->plan(4);
        foreach (['guest', 'staff', 'unknown'] as $origin) {
            Confession::factory()->create(['origin' => $origin, 'first_published_at' => now()]);
        }
        $pending = Confession::factory()->create(['status' => 'unpublished', 'origin' => 'guest', 'published_at' => null]);
        $pending->revisions()->create(['status' => 'pending', 'revision' => 1, 'category_key' => 'family', 'body' => 'Synthetic']);
        $row = $this->row();
        $this->assertSame(1, $row['remaining']);
        $this->assertSame(1, $row['pending']);
        $this->assertSame(1, $row['staff']);
        $this->assertSame(1, $row['unknown']);
        $this->travel(config('production.pending_grace_minutes') + 1)->minutes();
        $this->assertSame(2, $this->row()['remaining']);
    }

    public function test_pilot_gate_publishes_only_after_independent_check_and_respects_the_daily_cap(): void
    {
        $this->plan(4);
        config(['automation.production.daily_limit' => 1]);
        $mock = $this->engine(true);
        $mock->shouldReceive('generate')->once()->andReturn(self::STORY);
        $mock->shouldReceive('checkDraft')->once()->with('az', 'confession', self::STORY['body'], self::STORY['title'], \Mockery::type('array'), \Mockery::type('int'))->andReturnTrue();
        $studio = app(Studio::class);
        $this->assertSame(0, $studio->run()['errors']);
        $this->assertSame(0, $studio->run()['attempted']);
        $this->assertDatabaseHas('confessions', ['origin' => 'ai', 'status' => 'public']);
        $this->assertDatabaseHas('ai_production_tasks', ['status' => 'published', 'ciphertext' => null]);
        $this->assertDatabaseCount('moderation_outbox', 1);
    }

    public function test_timeout_never_publishes_and_a_late_provider_response_expires(): void
    {
        $this->plan();
        $mock = $this->engine(true);
        $mock->shouldReceive('generate')->twice()->andReturnUsing(
            fn () => throw new \RuntimeException('Synthetic timeout'),
            function () {
                $this->travel(config('production.lease_minutes') + 1)->minutes();

                return self::STORY;
            },
        );
        $mock->shouldNotReceive('checkDraft');
        $studio = app(Studio::class);
        $this->assertSame(1, $studio->run()['errors']);
        $this->assertSame(0, $studio->run()['errors']);
        $this->assertDatabaseHas('ai_production_tasks', ['status' => 'expired', 'ciphertext' => null]);
        $this->assertDatabaseCount('confessions', 0);
    }

    public function test_pacing_preserves_space_for_real_posts_later_in_the_day(): void
    {
        $this->travelTo(now()->setTime(20, 0));
        $this->plan(4);
        $this->assertSame(1, $this->planner->due(4));
        $this->engine()->shouldReceive('generate')->once()->andReturn(self::STORY);
        $studio = app(Studio::class);
        $studio->run();
        $this->assertSame(0, $studio->run()['attempted']);
        $this->travel(12)->hours();
        $this->assertSame(3, $this->planner->due(4));
        Confession::factory()->count(4)->create(['origin' => 'guest', 'first_published_at' => now()]);
        $this->assertSame(0, $studio->run()['attempted']);
        $this->assertDatabaseHas('ai_production_tasks', ['status' => 'skipped', 'ciphertext' => null]);
        $this->assertSame(0, $this->row()['reserved']);
    }

    public function test_approval_cannot_outlive_a_pilot_change_even_if_reenabled(): void
    {
        $this->plan();
        $mock = $this->engine(true);
        $mock->shouldReceive('generate')->once()->andReturn(self::STORY);
        $mock->shouldReceive('checkDraft')->once()->andReturnUsing(function () {
            DB::table('automation_controls')->increment('version', 2);

            return true;
        });
        $this->assertSame(0, app(Studio::class)->run()['errors']);
        $this->assertDatabaseHas('ai_production_tasks', ['status' => 'draft']);
        $this->assertDatabaseCount('confessions', 0);
        $this->assertDatabaseCount('moderation_outbox', 0);
    }

    public function test_a_human_question_during_the_model_call_cancels_the_ai_question(): void
    {
        $this->plan(1, 'comment');
        $story = Confession::factory()->create(self::STORY + ['origin' => 'ai']);
        $mock = $this->engine(true);
        $mock->shouldReceive('generate')->once()->andReturnUsing(function () use ($story) {
            $story->comments()->create([
                'origin' => 'guest', 'author_alias' => 'Synthetic', 'body' => '', 'status' => 'unpublished',
                'public_id' => (string) Str::uuid(),
            ]);

            return ['body' => 'Hansı məktubu saxlayardın?'];
        });
        $mock->shouldNotReceive('checkDraft');
        $this->assertSame(0, app(Studio::class)->run()['errors']);
        $this->assertDatabaseHas('ai_production_tasks', ['status' => 'skipped']);
        $this->assertDatabaseMissing('confession_comments', ['origin' => 'ai']);
    }
}
