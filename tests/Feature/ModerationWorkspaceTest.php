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
use Illuminate\Support\Str;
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
        $this->assertSame(['review' => 1, 'reports' => 1, 'urgent' => 1, 'appeals' => 0, 'comments' => 0, 'author_responses' => 0, 'continuations' => 0], $page->viewData('counts'));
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

    public function test_staff_can_see_the_public_byline_and_a_missing_topic_must_be_set_before_publication(): void
    {
        $this->post('/az/write', [
            'title' => 'Sample title', 'body' => 'Synthetic review text', 'author_display_name' => 'Synthetic name',
            'age_confirmed' => '1', 'idempotency_key' => str_repeat('x', 43),
        ])->assertCreated();
        $story = Confession::sole();
        $this->accessAs($this->staff('az'));
        $review = '/az/moderation/confessions/'.$story->id;
        $this->get($review)->assertOk()->assertSee('Synthetic name');
        $payload = [
            'decision' => 'approve', 'reason_code' => 'acceptable', 'expected_lock_version' => $story->lock_version,
            'revision_id' => $story->revisions()->sole()->id, 'idempotency_key' => str_repeat('e', 32),
        ];
        $error = $this->from($review)->post($review.'/decision', $payload)->assertSessionHasErrors('category_key');
        $this->assertSame(__('staffflow.category'), session('errors')->first('category_key'));
        $sessionCookie = config('session.cookie');
        $this->withCookie($sessionCookie, $error->getCookie($sessionCookie)->getValue())->get($review)
            ->assertOk()->assertSee(__('staffflow.category'));
        $this->assertSame('unpublished', $story->fresh()->status);
        $this->assertDatabaseCount('moderation_outbox', 0);
        $this->post($review.'/decision', $payload + ['category_key' => 'family'])->assertRedirect()->assertSessionHasNoErrors();
        $this->assertSame('family', $story->refresh()->category_key);
        $this->assertSame('Synthetic name', $story->publicRevision->author_display_name);
    }

    public function test_participation_metrics_and_destinations_share_scope_and_review_visibility(): void
    {
        foreach (['az', 'pt-BR'] as $language) {
            $story = Confession::factory()->create(['locale' => $language, 'title' => 'Batch '.$language]);
            $comment = $story->comments()->create(['body' => '', 'status' => 'unpublished', 'author_alias' => 'Reader', 'public_id' => (string) Str::uuid()]);
            $comment->revisions()->create(['revision' => 1, 'body' => 'Synthetic comment', 'status' => 'pending']);
            $continuation = $story->continuations()->create(['body' => '', 'status' => 'unpublished', 'public_id' => (string) Str::uuid()]);
            $continuation->revisions()->create(['revision' => 1, 'body' => 'Synthetic continuation', 'status' => 'pending']);
            $approved = $story->comments()->create(['body' => 'Approved fixture', 'status' => 'public', 'author_alias' => 'Reader', 'public_id' => (string) Str::uuid()]);
            $response = $approved->response()->create(['body' => '', 'status' => 'unpublished']);
            $response->revisions()->create(['revision' => 1, 'body' => 'Synthetic response', 'status' => 'pending']);
            $this->report($story);
        }
        $this->accessAs($this->staff('*'));
        $this->assertSame(2, $this->get('/az/moderation')->assertOk()->viewData('counts')['comments']);
        $overview = $this->get('/az/moderation?language=pt-BR')->assertOk()->assertSee(__('staffflow.oldest'))
            ->assertSee('/az/moderation/participation?language=pt-BR#pending_comments', false);
        foreach (['comments', 'continuations', 'author_responses', 'reports'] as $kind) {
            $this->assertSame(1, $overview->viewData('counts')[$kind]);
            $this->assertNotNull($overview->viewData('metrics')[$kind]->oldest);
        }
        $this->get('/az/moderation/participation?language=pt-BR')->assertOk()->assertSee('Batch pt-BR')->assertDontSee('Batch az')->assertSee('/pt-br/confession/', false);
        $this->get('/az/moderation/reports?language=pt-BR')->assertOk()->assertSee('Batch pt-BR')->assertDontSee('Batch az');
        $this->get('/az/moderation?language=pt-BR&state=public&topic=work')->assertOk()->assertDontSee('Batch pt-BR');
        $this->accessAs($this->staff('az'));
        foreach (['reports', 'appeals', 'participation'] as $queue) {
            $this->get('/az/moderation/'.$queue.'?language=pt-BR')->assertNotFound();
        }
    }

    public function test_admin_can_scope_pending_counts_and_destinations_to_a_colleague(): void
    {
        $admin = $this->staff('*');
        $moderator = $this->staff('az');
        $story = $this->pending('az', 'Assigned story');
        $this->pending('az', 'Unassigned story');
        $report = $this->report(Confession::factory()->create(['locale' => 'az', 'title' => 'Assigned report']));
        $this->report(Confession::factory()->create(['locale' => 'az', 'title' => 'Unassigned report']));
        $this->accessAs($moderator);
        $this->post('/az/moderation/assignment/confession/'.$story->id, ['assignment' => 'claim'])->assertRedirect();
        $this->post('/az/moderation/assignment/report_group/'.$report->id, ['assignment' => 'claim'])->assertRedirect();
        $params = '?language=az&assignment=staff-'.$moderator->id;
        $this->get('/az/moderation'.$params)->assertNotFound();
        $this->get('/az/moderation/reports'.$params)->assertNotFound();
        $this->get('/az/moderation/appeals'.$params)->assertNotFound();
        $this->accessAs($admin);
        $page = $this->get('/az/moderation'.$params)->assertOk()
            ->assertSee('/az/moderation/reports'.str_replace('&', '&amp;', $params), false)
            ->assertSee('Assigned story')->assertDontSee('Unassigned story');
        $this->assertSame(1, $page->viewData('counts')['reports']);
        $this->assertSame(1, $page->viewData('counts')['review']);
        $this->get('/az/moderation/reports'.$params)->assertOk()->assertSee('Assigned report')->assertDontSee('Unassigned report');
        $this->get('/az/moderation/appeals'.$params)->assertOk();
    }

    public function test_audit_filters_intersect_and_bound_the_last_day(): void
    {
        $viewer = $this->staff('*');
        $other = $this->staff('az');
        foreach ([[$viewer, 'hide', 21, '2026-05-02 23:59:59'], [$viewer, 'hide', 21, '2026-05-03 00:00:00'],
            [$viewer, 'hide', 22, '2026-05-02 17:00:00'], [$other, 'hide', 21, '2026-05-02 18:00:00'],
            [$viewer, 'restore', 21, '2026-05-02 12:00:00']] as [$actor, $decision, $id, $time]) {
            ModerationAudit::create(['actor_user_id' => $actor->id, 'target_type' => 'confession', 'target_key' => $id, 'created_at' => $time, 'decision' => $decision]);
        }
        $url = '/az/moderation/audit?type=confession&decision=hide&actor='.$viewer->id.'&target=21&from=2026-05-02&until=2026-05-02';
        $this->accessAs($viewer);
        $entries = $this->get($url)->assertOk()->assertSee('name="from"', false)->viewData('entries');
        $this->assertSame(1, $entries->total());
        $this->assertSame('2026-05-02 23:59:59', $entries->first()->created_at->toDateTimeString());
        $this->get('/az/moderation/audit?type=&actor=&target=&from=&until=&decision=')->assertOk();
        $this->get('/az/moderation/audit?from=2026-05-03&until=2026-05-02')->assertNotFound();
        $this->assertDatabaseCount('moderation_audits', 5);
        $this->accessAs($other);
        $this->get($url)->assertNotFound();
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
