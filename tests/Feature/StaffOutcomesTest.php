<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\User;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Moderation\StaffOutcomes;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

final class StaffOutcomesTest extends TestCase
{
    use RefreshDatabase;

    private function staff(string $role): User
    {
        $actor = User::factory()->create();
        ModeratorGrant::query()->create(['user_id' => $actor->id, 'role' => $role,
            'locale' => $role === 'admin' ? '*' : 'en', 'reason' => 'Synthetic moderation test']);
        ModeratorMfa::query()->create(['user_id' => $actor->id, 'confirmed_at' => now()]);
        $this->actingAs($actor)->withSession(['moderator.mfa_user_id' => $actor->id, 'moderator.mfa_verified_at' => now()->timestamp]);

        return $actor;
    }

    private function decision(?User $actor, string $type, string $decision, ?int $revision = null, ?string $when = null): void
    {
        DB::table('moderation_audits')->insert([
            'actor_user_id' => $actor?->id, 'target_type' => $type, 'target_key' => '1',
            'decision' => $decision, 'revision_id' => $revision, 'created_at' => $when ?? now(),
        ]);
    }

    public function test_staff_totals_count_only_human_reviews_and_keep_report_cycles_and_appeals_separate(): void
    {
        $this->travelTo(now()->startOfMonth()->addDays(2));
        $actor = User::factory()->create();
        $other = User::factory()->create();
        $guest = Confession::factory()->create(['origin' => 'guest']);
        $staff = Confession::factory()->create(['origin' => 'staff']);
        $this->decision($actor, 'confession', 'approve', $guest->public_revision_id, now()->addMinutes(12));
        $this->decision($actor, 'confession', 'approve', $staff->public_revision_id);
        $this->decision($actor, 'confession', 'hide', $guest->public_revision_id);
        $this->decision(null, 'confession', 'approve', $guest->public_revision_id);
        $this->decision($actor, 'report_group', 'dismiss_report');
        $this->decision($actor, 'report_group', 'hide_report');
        $this->decision($actor, 'report_group', 'close_report', when: now()->subMonth()->endOfMonth());
        $this->decision($actor, 'appeal', 'uphold_appeal', when: now()->addMonth()->startOfMonth());
        $this->decision($actor, 'appeal', 'restore_appeal');
        $this->decision($other, 'appeal', 'uphold_appeal', when: now()->startOfMonth());
        $this->decision($other, 'appeal', 'close_appeal');
        $this->decision($other, 'appeal', 'assign');

        $results = app(StaffOutcomes::class)->forMonth(now()->format('Y-m'))->getCollection()->keyBy('staff');
        $this->assertCount(2, $results);
        $this->assertEquals(1, $results[$actor->id]->review);
        $this->assertEquals(720, $results[$actor->id]->mean_seconds);
        $this->assertEquals(2, $results[$actor->id]->report);
        $this->assertEquals(1, $results[$actor->id]->restore_appeal);
        $this->assertEquals(0, $results[$actor->id]->uphold_appeal);
        $this->assertEquals(1, $results[$other->id]->uphold_appeal);
        $this->assertEquals(1, $results[$other->id]->close_appeal);
        $this->assertNull($results[$other->id]->mean_seconds);
    }

    public function test_current_overdue_reports_use_the_review_cycle_and_distinguish_unassigned_cases(): void
    {
        $this->freezeTime();
        $actor = User::factory()->create();
        foreach ([
            ['urgent', 4, $actor->id, 'pending'],
            ['normal', 4, $actor->id, 'pending'],
            ['normal', 30, $actor->id, 'resolved'],
            ['legal', 24, null, 'pending'],
            ['normal', null, null, 'pending'],
        ] as [$priority, $hours, $staff, $status]) {
            $story = Confession::factory()->create();
            DB::table('report_groups')->insert([
                'target_type' => 'confession', 'target_id' => $story->id, 'confession_id' => $story->id,
                'staff_assignee_id' => $staff, 'priority' => $priority, 'channel' => $priority === 'legal' ? 'legal' : 'community',
                'last_reason_code' => 'test', 'status' => $status,
                'first_reported_at' => now()->subDays(4), 'review_started_at' => $hours ? now()->subHours($hours) : null,
            ]);
        }
        $results = app(StaffOutcomes::class)->forMonth(now()->subMonth()->format('Y-m'))->getCollection()->keyBy('staff');
        $this->assertEquals(1, $results[$actor->id]->overdue);
        $this->assertEquals(2, $results[0]->overdue);
    }

    public function test_only_admin_can_see_localized_paged_staff_outcomes_without_private_data(): void
    {
        // Keep the test clock distinct from wall time, including for MFA.
        $this->travelTo(now()->subDay());
        config(['lavbe.pagination.moderation' => 1]);
        $moderator = $this->staff('moderator');
        $this->decision($moderator, 'appeal', 'restore_appeal');
        $this->get('/en/moderation/growth')->assertNotFound();
        $admin = $this->staff('admin');
        $this->decision($admin, 'report_group', 'close_report');
        foreach (array_column(app(LocaleRegistry::class)->all(), 'code') as $locale) {
            $this->assertSame(array_keys(__('staff_outcomes', [], 'en')), array_keys(__('staff_outcomes', [], $locale)));
        }
        $this->get('/en/moderation/growth')->assertOk()->assertSee(__('staff_outcomes.title'))
            ->assertSee('staff_page=2')->assertDontSee($moderator->email)->assertDontSee($moderator->name);
        $this->get('/en/moderation/growth?staff_page=2')->assertOk()->assertSee(__('staff_outcomes.report'));
        $this->get('/en/moderation/growth?staff_page=3')->assertNotFound();
        $this->get('/en/moderation/growth?staff_page[]=1')->assertNotFound();
    }
}
