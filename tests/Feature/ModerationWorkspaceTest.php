<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ModerationAppeal;
use App\Models\ModerationAudit;
use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\ReportGroup;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ModerationWorkspaceTest extends TestCase
{
    use RefreshDatabase;

    public function test_workspace_counts_only_permitted_work_and_keeps_search_private(): void
    {
        $actor = $this->staff('az');
        $pending = $this->pending('az', 'Synthetic local review');
        $this->pending('en', 'Synthetic other review');
        $this->report($pending);
        $this->report(Confession::factory()->create(['locale' => 'en']));
        $this->accessAs($actor);
        $page = $this->get('/az/moderation')->assertOk()
            ->assertHeader('X-Robots-Tag', 'noindex, nofollow, noarchive')
            ->assertHeaderContains('Cache-Control', 'no-store')
            ->assertSee('Synthetic local review')->assertDontSee('Synthetic other review')
            ->assertDontSee('class="primary-nav"', false)
            ->assertDontSee('class="site-footer"', false);
        $this->assertSame(1, substr_count($page->getContent(), 'class="moderation-navigation"'));
        $this->assertSame(['review' => 1, 'reports' => 1, 'urgent' => 1, 'appeals' => 0], $page->viewData('counts'));
        $this->get('/az/moderation?q=Synthetic')->assertNotFound();
        $this->post('/az/moderation/search', ['q' => 'Synthetic local', 'assignment' => 'unassigned'])->assertOk()
            ->assertSee('Synthetic local review');
    }

    public function test_claim_conflict_admin_release_and_moderation_decision_are_audited(): void
    {
        $first = $this->staff('az');
        $second = $this->staff('az');
        $otherLanguage = $this->staff('en');
        $admin = $this->staff('*');
        $story = $this->pending('az', 'Synthetic unassigned review');
        $path = '/az/moderation/assignment/confession/'.$story->id;
        $this->accessAs($otherLanguage);
        $this->post($path, ['assignment' => 'claim'])->assertNotFound();
        $this->accessAs($first);
        $this->post($path, ['assignment' => 'claim'])->assertRedirect();
        $this->post($path, ['assignment' => 'claim'])->assertRedirect();
        $this->get('/az/moderation?assignment=mine')->assertOk()->assertSee('Synthetic unassigned review');
        $this->accessAs($second);
        $this->post($path, ['assignment' => 'claim'])->assertSessionHasErrors('assignment');
        $this->post($path, ['assignment' => 'release'])->assertSessionHasErrors('assignment');
        $this->assertSame($first->id, (int) $story->fresh()->staff_assignee_id);
        $this->get('/az/moderation?assignment=mine')->assertOk()->assertDontSee('Synthetic unassigned review');
        $this->accessAs($admin);
        $this->post($path, ['assignment' => 'release'])->assertRedirect();
        $this->accessAs($second);
        $this->post($path, ['assignment' => 'claim'])->assertRedirect();
        $this->post('/az/moderation/confessions/'.$story->id.'/decision', [
            'revision_id' => $story->revisions()->sole()->id, 'decision' => 'approve', 'reason_code' => 'acceptable',
            'expected_lock_version' => $story->fresh()->lock_version, 'idempotency_key' => str_repeat('a', 32),
        ])->assertRedirect();
        $this->assertSame('public', $story->fresh()->status);
        $this->assertNull($story->fresh()->staff_assignee_id);
        $this->assertSame(2, ModerationAudit::query()->where('decision', 'assignment_claim')->count());
        $this->assertSame(1, ModerationAudit::query()->where('decision', 'assignment_release')->count());
    }

    public function test_report_and_appeal_assignment_filters_use_active_cases(): void
    {
        $actor = $this->staff('az');
        $story = Confession::factory()->create(['locale' => 'az', 'title' => 'Synthetic claimed case'])->refresh();
        $report = $this->report($story);
        $audit = ModerationAudit::query()->create(['target_type' => 'confession', 'target_key' => (string) $story->id,
            'decision' => 'hide', 'new_state' => 'hidden', 'created_at' => now()]);
        $appeal = ModerationAppeal::query()->create([
            'target_type' => 'confession', 'target_id' => $story->id, 'confession_id' => $story->id,
            'hide_audit_id' => $audit->id, 'owner_hash' => str_repeat('a', 64), 'idempotency_hash' => str_repeat('b', 64),
            'payload_fingerprint' => str_repeat('c', 64), 'details' => 'Synthetic test appeal', 'status' => 'pending',
        ]);
        $this->accessAs($actor);
        $this->post('/az/moderation/assignment/report_group/'.$report->id, ['assignment' => 'claim'])->assertRedirect();
        $this->post('/az/moderation/assignment/appeal/'.$appeal->id, ['assignment' => 'claim'])->assertRedirect();
        $this->get('/az/moderation/reports?assignment=mine&priority=urgent')->assertOk()->assertSee('Synthetic claimed case');
        $this->get('/az/moderation/appeals?assignment=mine')->assertOk()->assertSee('Synthetic claimed case');
        $this->get('/az/moderation/reports?assignment=unassigned')->assertOk()->assertDontSee('Synthetic claimed case');
        $this->post('/az/moderation/reports/'.$report->id.'/decision', [
            'expected_group_lock_version' => 1, 'expected_parent_lock_version' => $story->lock_version,
            'expected_target_lock_version' => $story->lock_version, 'revision_id' => $story->public_revision_id,
            'decision' => 'dismiss', 'reason_code' => 'no_violation', 'idempotency_key' => str_repeat('d', 32),
        ])->assertRedirect('/az/moderation/reports')->assertSessionHasNoErrors();
        $this->assertNull($report->fresh()->staff_assignee_id);
        $this->post('/az/moderation/assignment/report_group/'.$report->id, ['assignment' => 'claim'])->assertSessionHasErrors('assignment');
        $this->post('/az/moderation/assignment/appeal/'.$appeal->id, ['assignment' => 'release'])->assertRedirect();
        $this->assertNull($appeal->fresh()->staff_assignee_id);
    }

    private function staff(string $locale): User
    {
        $user = User::factory()->create();
        ModeratorGrant::query()->create(['user_id' => $user->id, 'role' => $locale === '*' ? 'admin' : 'moderator',
            'locale' => $locale, 'reason' => 'Synthetic workspace test']);
        ModeratorMfa::query()->create(['user_id' => $user->id, 'confirmed_at' => now()]);

        return $user;
    }

    private function accessAs(User $user): void
    {
        $this->actingAs($user)->withSession(['moderator.mfa_user_id' => $user->id, 'moderator.mfa_verified_at' => time()]);
    }

    private function pending(string $locale, string $title): Confession
    {
        $story = Confession::factory()->create(['locale' => $locale, 'status' => 'unpublished']);
        $story->revisions()->create(['revision' => 1, 'title' => $title, 'body' => 'Synthetic text', 'category_key' => 'family', 'status' => 'pending']);

        return $story;
    }

    private function report(Confession $story): ReportGroup
    {
        return ReportGroup::query()->create([
            'target_type' => 'confession', 'target_id' => $story->id, 'confession_id' => $story->id,
            'channel' => 'community', 'status' => 'pending', 'priority' => 'urgent', 'report_count' => 1,
            'last_reason_code' => 'threat', 'first_reported_at' => now(), 'last_reported_at' => now(),
        ]);
    }
}
