<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Models\ConfessionCommentRevision;
use App\Models\ModerationAppeal;
use App\Models\ModerationAudit;
use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\ReportGroup;
use App\Models\ReportSubmission;
use App\Models\User;
use App\Support\Moderation\ModerationService;
use App\Support\Moderation\ModeratorMfaService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class ReportsAndAppealsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config(['moderation.mfa_key' => base64_encode(str_repeat('k', 32))]);
    }

    public function test_report_groups_are_target_and_channel_specific_deduplicated_and_do_not_hide_content(): void
    {
        config(['lavbe.rate_limits.actions.report.attempts' => 10]);
        [$confession, $revision] = $this->publicConfession();
        $comment = $this->publicComment($confession);
        foreach (['/az/report/comment/', '/az/legal/report/comment/'] as $path) {
            $this->get($path.$comment->public_id)->assertOk()
                ->assertSee('<bdi>Reader</bdi>', false)->assertDontSee('<bdi>Guest</bdi>', false);
        }
        config(['analytics.unique_read_tracking_enabled' => true]);
        $reporter = User::factory()->create();
        $this->actingAs($reporter);
        $response = $this->post($this->reportUrl('confession', $confession->public_id), $this->reportPayload('spam', 'Private explanation'));
        $response->assertStatus(202)->assertDontSee('class="reader-consent-banner"', false)
            ->assertSee('href="http://localhost/az/confession/'.$confession->public_id.'"', false);
        $this->assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'));
        $group = ReportGroup::query()->firstOrFail();
        $newFact = $this->reportPayload('threat', 'Different safety detail');
        $this->post($this->reportUrl('confession', $confession->public_id), $newFact)->assertStatus(202);
        $this->assertSame(2, $group->fresh()->report_count);
        $this->assertSame('urgent', $group->fresh()->priority);
        $this->post($this->reportUrl('confession', $confession->public_id), $newFact)->assertStatus(200);
        $this->post($this->reportUrl('confession', $confession->public_id), $this->reportPayload('threat', 'Different safety detail'))->assertStatus(200);
        $this->assertSame(2, $group->fresh()->report_count, 'An unchanged fact is counted once even with a fresh key.');
        $this->actingAs(User::factory()->create())->post($this->reportUrl('confession', $confession->public_id), $this->reportPayload('threat', 'Threat detail'))->assertStatus(202);
        $this->assertSame(3, $group->fresh()->report_count);
        $this->assertSame('urgent', $group->fresh()->priority);
        $this->assertSame('public', $confession->fresh()->status);
        $this->post($this->reportUrl('comment', $comment->public_id), $this->reportPayload('spam'))->assertStatus(202)
            ->assertSee('href="http://localhost/az/confession/'.$confession->public_id.'"', false);
        $this->assertSame(2, ReportGroup::query()->count());
        $this->post($this->reportUrl('confession', $confession->public_id, 'legal'), $this->reportPayload('privacy', 'Legal context'))->assertStatus(202);
        $this->assertSame(3, ReportGroup::query()->count());
        $legal = ReportGroup::query()->where('channel', 'legal')->firstOrFail();
        $this->assertSame('legal', $legal->priority);
        $stored = ReportSubmission::query()->whereNotNull('details')->firstOrFail();
        $this->assertNotSame('Private explanation', $stored->getRawOriginal('details'));
        $this->assertSame('Private explanation', $stored->details);
        $this->assertSame(0, ModerationAudit::query()->count());
    }

    public function test_new_fact_reopens_a_resolved_report_group(): void
    {
        [$confession] = $this->publicConfession();
        $reporter = User::factory()->create();
        $this->actingAs($reporter)->post($this->reportUrl('confession', $confession->public_id), $this->reportPayload('spam'))->assertStatus(202);
        $group = ReportGroup::query()->firstOrFail();
        $group->forceFill(['status' => 'resolved', 'resolution' => 'dismissed', 'resolved_at' => now()])->save();

        $this->post($this->reportUrl('confession', $confession->public_id), $this->reportPayload('threat', 'New safety fact'))->assertStatus(202);

        $this->assertSame('pending', $group->fresh()->status);
        $this->assertSame('urgent', $group->fresh()->priority);
        $this->assertSame(2, $group->fresh()->report_count);
        $this->assertNull($group->fresh()->resolution);
    }

    public function test_privacy_and_threat_signals_are_urgent_until_resolution_then_the_clock_restarts(): void
    {
        [$story] = $this->publicConfession();
        $url = $this->reportUrl('confession', $story->public_id);
        $this->post($url, $this->reportPayload('privacy'))->assertStatus(202);
        $group = ReportGroup::query()->sole();
        $first = $group->first_reported_at;
        $this->assertSame('urgent', $group->priority);
        $this->assertSame('privacy', $group->urgent_reason);
        $this->travel(1)->hour();
        $this->post($url, $this->reportPayload('threat'))->assertStatus(202);
        $this->assertSame('threat', $group->refresh()->urgent_reason);
        $this->assertTrue($first->equalTo($group->review_started_at));
        $group->update(['status' => 'resolved', 'resolved_at' => now(), 'resolution' => 'dismissed']);
        $this->travel(2)->days();
        $this->post($url, $this->reportPayload('spam'))->assertStatus(202);
        $this->assertSame('normal', $group->refresh()->priority);
        $this->assertNull($group->urgent_reason);
        $this->assertTrue($first->equalTo($group->first_reported_at));
        $this->assertTrue($group->review_started_at->equalTo($group->last_reported_at));
    }

    public function test_report_queue_requires_fresh_mfa_and_only_shows_granted_languages(): void
    {
        [$confession] = $this->publicConfession();
        $this->post($this->reportUrl('confession', $confession->public_id), $this->reportPayload('spam'))->assertStatus(202);
        $detailsUrl = route('moderation.reports.show', ['locale' => 'az', 'groupId' => ReportGroup::query()->sole()->id]);
        $moderator = $this->moderator('az');
        $this->actingAs($moderator)->get('/az/moderation/reports')->assertRedirect('/az/moderation/mfa/challenge');
        $this->actingAs($moderator)->withSession($this->freshMfa($moderator))->get('/az/moderation/reports')->assertOk()->assertSee($detailsUrl);
        $other = $this->moderator('en');
        $this->actingAs($other)->withSession($this->freshMfa($other))->get('/az/moderation/reports')->assertOk()->assertDontSee($detailsUrl);
    }

    public function test_moderator_can_dismiss_without_changing_target_and_group_hide_is_atomic_with_audit(): void
    {
        [$confession, $revision] = $this->publicConfession();
        $this->post($this->reportUrl('confession', $confession->public_id), $this->reportPayload('spam'))->assertStatus(202);
        $group = ReportGroup::query()->firstOrFail();
        $moderator = $this->moderator('az');
        $base = [
            'expected_group_lock_version' => $group->lock_version, 'expected_parent_lock_version' => $confession->lock_version,
            'expected_target_lock_version' => $confession->lock_version, 'revision_id' => $revision->id,
            'reason_code' => 'no_violation', 'idempotency_key' => bin2hex(random_bytes(16)),
        ];
        $this->actingAs($moderator)->withSession($this->freshMfa($moderator))
            ->post('/az/moderation/reports/'.$group->id.'/decision', $base + ['decision' => 'dismiss'])->assertRedirect('/az/moderation/reports');
        $this->assertSame('public', $confession->fresh()->status);
        $this->assertSame('resolved', $group->fresh()->status);
        $this->assertDatabaseHas('moderation_audits', ['target_type' => 'report_group', 'decision' => 'dismiss_report']);

        $this->actingAs(User::factory()->create())->post($this->reportUrl('confession', $confession->public_id, 'legal'), $this->reportPayload('privacy', 'Synthetic legal notice'))->assertStatus(202);
        $newGroup = ReportGroup::query()->where('channel', 'legal')->firstOrFail();
        $hide = [
            'expected_group_lock_version' => $newGroup->lock_version, 'expected_parent_lock_version' => $confession->fresh()->lock_version,
            'expected_target_lock_version' => $confession->fresh()->lock_version, 'revision_id' => $revision->id,
            'reason_code' => 'privacy', 'decision' => 'hide', 'idempotency_key' => bin2hex(random_bytes(16)),
        ];
        $this->actingAs($moderator)->withSession($this->freshMfa($moderator))->post('/az/moderation/reports/'.$newGroup->id.'/decision', $hide)->assertRedirect('/az/moderation/reports');
        $this->assertSame('hidden', $confession->fresh()->status);
        $this->assertSame('resolved', $newGroup->fresh()->status);
        $this->assertDatabaseHas('moderation_audits', ['target_type' => 'confession', 'decision' => 'hide']);
        $this->assertDatabaseHas('moderation_audits', ['target_type' => 'report_group', 'decision' => 'hide_report']);
    }

    public function test_only_owner_can_submit_one_appeal_and_moderator_can_restore_through_existing_decision_path(): void
    {
        [$confession, $revision] = $this->publicConfession();
        $ownerToken = 'synthetic-owner-token';
        $confession->ownership()->create(['owner_token_hash' => hash_hmac('sha256', $ownerToken, (string) config('app.key')), 'recovery_token_hash' => str_repeat('b', 64)]);
        $this->withCookie('lavbe_owner_'.$confession->public_id, $ownerToken);
        $moderator = $this->moderator('az');
        $this->actingAs($moderator)->withSession($this->freshMfa($moderator))->post('/az/moderation/confessions/'.$confession->id.'/decision', [
            'revision_id' => $revision->id, 'expected_lock_version' => $confession->lock_version,
            'decision' => 'hide', 'reason_code' => 'privacy', 'idempotency_key' => bin2hex(random_bytes(16)),
        ])->assertRedirect('/az/moderation/');
        $confession->refresh();
        $hideAudit = ModerationAudit::query()->where('target_type', 'confession')->where('decision', 'hide')->firstOrFail();
        $payload = ['details' => 'Please review this synthetic content again.', 'idempotency_key' => bin2hex(random_bytes(16))];
        $this->post('/az/appeal/confession/'.(string) Str::uuid(), $payload)->assertNotFound();
        $this->post('/az/appeal/confession/'.$confession->public_id, $payload)->assertStatus(202);
        $appeal = ModerationAppeal::query()->firstOrFail();
        $this->assertSame($hideAudit->id, $appeal->hide_audit_id);
        $this->assertNotSame($payload['details'], $appeal->getRawOriginal('details'));
        $this->post('/az/appeal/confession/'.$confession->public_id, ['details' => 'Second appeal should fail.', 'idempotency_key' => bin2hex(random_bytes(16))])->assertStatus(409);
        $resolve = [
            'expected_appeal_lock_version' => 1, 'expected_parent_lock_version' => $confession->lock_version,
            'expected_target_lock_version' => $confession->lock_version, 'revision_id' => $revision->id,
            'decision' => 'restore', 'reason_code' => 'privacy', 'idempotency_key' => bin2hex(random_bytes(16)),
        ];
        $this->actingAs($moderator)->withSession($this->freshMfa($moderator))
            ->post('/az/moderation/appeals/'.$appeal->id.'/decision', $resolve)->assertRedirect('/az/moderation/appeals');
        $this->assertSame('public', $confession->fresh()->status);
        $this->assertSame('resolved', $appeal->fresh()->status);
        $this->assertDatabaseHas('moderation_audits', ['target_type' => 'appeal', 'decision' => 'restore_appeal']);
    }

    public static function reportOrders(): array
    {
        $cases = [];
        foreach (['confession', 'comment'] as $type) {
            foreach (['privacy', 'harassment', 'threat', 'spam', 'explicit', 'legal', 'other'] as $reason) {
                $cases[$type.' '.$reason] = [$type, 'community', $reason];
            }
            $cases[$type.' legal first'] = [$type, 'legal', 'privacy'];
        }

        return $cases;
    }

    #[DataProvider('reportOrders')]
    public function test_related_report_channels_can_be_closed_independently_after_a_hide(string $type, string $first, string $reason): void
    {
        $moderator = $this->moderator('az');
        [$story] = $this->publicConfession();
        $target = $type === 'comment' ? $this->publicComment($story) : $story;
        foreach (['legal', 'community'] as $channel) {
            $this->post($this->reportUrl($type, $target->public_id, $channel), $this->reportPayload('privacy', 'Synthetic report details'))->assertStatus(202);
        }
        $groups = ReportGroup::where('confession_id', $story->id)->get()->keyBy('channel');
        $other = $groups[$first === 'legal' ? 'community' : 'legal'];
        $this->actingAs($moderator)->withSession($this->freshMfa($moderator));
        $payload = [
            'expected_group_lock_version' => $groups[$first]->lock_version, 'expected_parent_lock_version' => $story->lock_version,
            'expected_target_lock_version' => $target->lock_version, 'revision_id' => $target->public_revision_id,
            'idempotency_key' => bin2hex(random_bytes(16)),
        ];
        $path = '/az/moderation/reports/'.$groups[$first]->id.'/decision';
        $this->post($path, $payload + ['decision' => 'hide', 'reason_code' => 'no_violation'])->assertSessionHasErrors('reason_code');
        $this->post($path, $payload + ['decision' => 'dismiss', 'reason_code' => $reason])->assertSessionHasErrors('reason_code');
        $this->post($path, $payload + ['decision' => 'close', 'reason_code' => $reason])->assertConflict();
        $this->post($path, $payload + ['decision' => 'hide', 'reason_code' => $reason])->assertRedirect()->assertSessionHasNoErrors();
        $this->assertSame('pending', $other->fresh()->status);
        $this->assertSame('hidden', $target->refresh()->status);
        $otherPath = '/az/moderation/reports/'.$other->id;
        $this->get($otherPath)->assertOk()->assertSee(__('staffflow.last'))->assertSee(__('moderation.reason_'.$reason))
            ->assertSee('value="close"', false)->assertDontSee('value="hide"', false);
        $payload['idempotency_key'] = bin2hex(random_bytes(16));
        $payload += ['decision' => 'close', 'reason_code' => $reason];
        $this->post($otherPath.'/decision', $payload)->assertConflict();
        $payload['expected_group_lock_version'] = $other->lock_version;
        $payload['expected_parent_lock_version'] = $story->fresh()->lock_version;
        $payload['expected_target_lock_version'] = $target->lock_version;
        $before = $target->visibility_version;
        $this->post($otherPath.'/decision', $payload)->assertRedirect()->assertSessionHasNoErrors();
        $this->post($otherPath.'/decision', $payload)->assertRedirect()->assertSessionHasNoErrors();
        $this->assertSame('resolved', $other->fresh()->status);
        $this->assertSame($before, $target->fresh()->visibility_version);
        $this->assertSame(1, ModerationAudit::where('decision', 'close_report')->where('target_key', (string) $other->id)->count());
    }

    public function test_manually_restored_appeal_can_be_closed_but_cannot_restore_a_later_hide(): void
    {
        [$story, $revision] = $this->publicConfession();
        $token = 'synthetic-test-owner';
        $story->ownership()->create(['owner_token_hash' => hash_hmac('sha256', $token, (string) config('app.key')), 'recovery_token_hash' => str_repeat('b', 64)]);
        $this->withCookie('lavbe_owner_'.$story->public_id, $token);
        $moderator = $this->moderator('az');
        $this->actingAs($moderator)->withSession($this->freshMfa($moderator));
        $decision = function (string $action) use ($story, $revision): void {
            $this->post('/az/moderation/confessions/'.$story->id.'/decision', [
                'revision_id' => $revision->id, 'expected_lock_version' => $story->fresh()->lock_version,
                'decision' => $action, 'reason_code' => 'privacy', 'idempotency_key' => bin2hex(random_bytes(16)), 'restore_reviewed' => '1',
            ])->assertRedirect()->assertSessionHasNoErrors();
        };
        foreach ([false, true] as $rehide) {
            $decision('hide');
            $this->post('/az/appeal/confession/'.$story->public_id, [
                'details' => 'Synthetic appeal for earlier hide.', 'idempotency_key' => bin2hex(random_bytes(16)),
            ])->assertStatus(202);
            $appeal = ModerationAppeal::where('status', 'pending')->sole();
            $decision('restore');
            if ($rehide) {
                $decision('hide');
            }
            $story->refresh();
            $url = '/az/moderation/appeals/'.$appeal->id;
            $this->get($url)->assertOk()->assertSee('value="close"', false)->assertDontSee('value="restore"', false);
            $payload = [
                'expected_appeal_lock_version' => 1, 'expected_parent_lock_version' => $story->lock_version,
                'expected_target_lock_version' => $story->lock_version, 'revision_id' => $revision->id,
                'reason_code' => 'privacy', 'idempotency_key' => bin2hex(random_bytes(16)),
            ];
            $this->post($url.'/decision', $payload + ['decision' => 'restore'])->assertConflict();
            $this->post($url.'/decision', $payload + ['decision' => 'close'])->assertRedirect()->assertSessionHasNoErrors();
            $this->assertSame($story->visibility_version, $story->fresh()->visibility_version);
            $this->assertSame('resolved', $appeal->fresh()->status);
            $this->assertDatabaseHas('moderation_audits', ['decision' => 'close_appeal', 'target_key' => $appeal->id, 'new_state' => $story->status]);
        }
    }

    public function test_withdrawn_comment_has_a_private_close_only_report_and_rejects_a_stale_form(): void
    {
        $story = Confession::factory()->create(['locale' => 'az']);
        $comment = $this->publicComment($story);
        $this->ownComment($comment);
        $this->post($this->reportUrl('comment', $comment->public_id), $this->reportPayload('privacy', 'Synthetic report note'))->assertStatus(202);
        $group = ReportGroup::query()->sole();
        $path = '/az/moderation/reports/'.$group->id;
        $reviewer = $this->moderator('az');
        $this->actingAs($reviewer)->withSession($this->freshMfa($reviewer))->get($path)->assertOk()->assertSee($comment->body);
        $this->assertUnavailableCounts(0, 0);
        $base = [
            'expected_group_lock_version' => $group->lock_version, 'expected_parent_lock_version' => $story->fresh()->lock_version,
            'expected_target_lock_version' => $comment->lock_version, 'revision_id' => $comment->public_revision_id,
            'reason_code' => 'privacy', 'decision' => 'close', 'idempotency_key' => bin2hex(random_bytes(16)),
        ];
        $this->post($path.'/decision', ['expected_target_lock_version' => 0, 'revision_id' => 0] + $base)->assertConflict();
        $this->withdrawComment($comment);
        $this->assertUnavailableCounts(1, 0);
        $this->post($path.'/decision', $base)->assertConflict();
        $close = ['expected_parent_lock_version' => $story->refresh()->lock_version, 'expected_target_lock_version' => 0, 'revision_id' => 0] + $base;
        $other = $this->moderator('en');
        $this->actingAs($other)->withSession($this->freshMfa($other))->get($path)->assertNotFound();
        $this->post($path.'/decision', $close)->assertNotFound();
        $this->actingAs($reviewer)->withSession($this->freshMfa($reviewer))->get('/az/moderation/reports')->assertOk()->assertSee($path);
        $card = $this->get($path)->assertOk()->assertDontSee($comment->body)->assertDontSee('Synthetic report note')
            ->assertSee('name="expected_target_lock_version" value="0"', false)->assertSee('value="close"', false)
            ->assertDontSee('value="dismiss"', false)->assertDontSee('value="hide"', false);
        $this->assertStringContainsString('no-store', $card->headers->get('Cache-Control'));
        $this->post($path.'/decision', ['decision' => 'dismiss', 'reason_code' => 'no_violation'] + $close)->assertConflict();
        $this->post($path.'/decision', ['decision' => 'hide'] + $close)->assertConflict();
        foreach ([1, 2] as $attempt) {
            $this->post($path.'/decision', $close)->assertRedirect()->assertSessionHasNoErrors();
        }
        $this->assertSame('already_private', $group->refresh()->resolution);
        $this->assertSame(1, ModerationAudit::query()->where('decision', 'close_report')->count());
        $this->assertSame($story->visibility_version, $story->fresh()->visibility_version);
        $this->assertUnavailableCounts(0, 0);
        $this->get('/az/confession/'.$story->public_id)->assertOk()->assertDontSee($comment->body);
    }

    public function test_withdrawal_leaves_an_open_appeal_for_an_independent_reviewer_and_preserves_retention(): void
    {
        config(['retention.resolved_days' => 30]);
        $story = Confession::factory()->create(['locale' => 'az']);
        $comment = $this->publicComment($story);
        $this->ownComment($comment);
        $this->post($this->reportUrl('comment', $comment->public_id), $this->reportPayload('privacy', 'Synthetic retained note'))->assertStatus(202);
        $group = ReportGroup::query()->sole();
        $first = $this->moderator('az');
        $second = $this->moderator('az');
        $this->actingAs($first)->withSession($this->freshMfa($first))->post('/az/moderation/reports/'.$group->id.'/decision', [
            'expected_group_lock_version' => $group->lock_version, 'expected_parent_lock_version' => $story->fresh()->lock_version,
            'expected_target_lock_version' => $comment->lock_version, 'revision_id' => $comment->public_revision_id,
            'decision' => 'hide', 'reason_code' => 'privacy', 'idempotency_key' => bin2hex(random_bytes(16)),
        ])->assertRedirect()->assertSessionHasNoErrors();
        $this->post('/az/appeal/comment/'.$comment->public_id, [
            'details' => 'Synthetic appeal text', 'idempotency_key' => bin2hex(random_bytes(16)),
        ])->assertStatus(202);
        $appeal = ModerationAppeal::query()->sole();
        $this->withdrawComment($comment);
        $this->assertUnavailableCounts(0, 1);
        $this->travel(31)->days();
        $this->artisan('lavbe:prune-moderation-data --apply')->assertSuccessful();
        $this->assertNotNull(ReportSubmission::query()->sole()->details);
        $url = '/az/moderation/appeals/'.$appeal->id;
        $close = [
            'expected_appeal_lock_version' => $appeal->lock_version, 'expected_parent_lock_version' => $story->fresh()->lock_version,
            'expected_target_lock_version' => 0, 'revision_id' => 0, 'decision' => 'close',
            'reason_code' => 'privacy', 'idempotency_key' => bin2hex(random_bytes(16)),
        ];
        $this->withSession($this->freshMfa($first))->post($url.'/decision', $close)->assertConflict();
        $this->actingAs($second)->withSession($this->freshMfa($second))->get($url)->assertOk()
            ->assertSee('value="close"', false)->assertDontSee('value="restore"', false)
            ->assertDontSee('Synthetic appeal text')->assertDontSee($comment->body);
        $this->post($url.'/decision', ['decision' => 'restore'] + $close)->assertConflict();
        $this->post($url.'/decision', $close)->assertRedirect()->assertSessionHasNoErrors();
        $this->assertDatabaseHas('moderation_audits', ['target_key' => $appeal->id, 'decision' => 'close_appeal', 'new_state' => 'unavailable']);
        $this->assertUnavailableCounts(0, 0);
        $this->artisan('lavbe:prune-moderation-data --apply')->assertSuccessful();
        $this->assertNull(ReportSubmission::query()->sole()->details);
        $this->assertSame('Synthetic appeal text', $appeal->refresh()->details);
    }

    private function ownComment(ConfessionComment $comment): void
    {
        $secret = Str::random(43);
        $comment->ownership()->create([
            'owner_token_hash' => hash_hmac('sha256', $secret, (string) config('app.key')),
            'recovery_token_hash' => hash('sha256', Str::random(43)),
        ]);
        $this->withCookie('lavbe_comment_'.$comment->public_id, $secret);
    }

    private function withdrawComment(ConfessionComment $comment): void
    {
        $this->post('/az/comment/'.$comment->public_id.'/withdraw', [
            'confirm_withdraw' => '1', 'idempotency_key' => bin2hex(random_bytes(16)),
        ])->assertRedirect()->assertSessionHasNoErrors();
        $this->assertDatabaseMissing('confession_comments', ['id' => $comment->id]);
    }

    private function assertUnavailableCounts(int $reports, int $appeals): void
    {
        $counts = DB::selectOne(file_get_contents(base_path('scripts/count_unavailable_cases.sql')));
        $this->assertSame([$reports, $appeals], [(int) $counts->reports, (int) $counts->appeals]);
    }

    public function test_a_reply_owner_can_only_appeal_a_current_individual_hide_once(): void
    {
        [$story] = $this->publicConfession();
        $parent = $this->publicComment($story);
        $actor = $this->moderator('az');
        $this->withCookie('lavbe_device', Str::random(43))->post('/az/confession/'.$story->public_id.'/comments', [
            'comment_scope' => 'reply', 'parent_public_id' => $parent->public_id, 'remember_device' => '1',
            'body' => 'Synthetic owned reply', 'idempotency_key' => bin2hex(random_bytes(16)),
        ])->assertCreated();
        $reply = ConfessionComment::query()->where('parent_comment_id', $parent->id)->sole();
        $decide = function (ConfessionComment $item, string $action) use ($actor, $story): void {
            app(ModerationService::class)->decideParticipation(
                $actor, 'comment', $item->id, $item->revisions()->sole()->id,
                $item->refresh()->lock_version, $story->refresh()->lock_version,
                $action, $action === 'hide' ? 'privacy' : 'acceptable', bin2hex(random_bytes(16)), (string) Str::uuid(),
            );
        };
        $status = '/az/comment/'.$reply->public_id;
        $appeal = '/az/appeal/comment/'.$reply->public_id;
        $payload = ['details' => 'Synthetic review request', 'idempotency_key' => bin2hex(random_bytes(16))];
        $decide($reply, 'approve');
        $decide($parent, 'hide');
        $this->get($status)->assertOk()->assertSee(__('reports.reply_hidden_with_parent'))
            ->assertDontSee([$appeal, $parent->body, $parent->public_id]);
        $this->get($appeal)->assertNotFound();
        $this->post($appeal, $payload)->assertNotFound();
        $this->get('/az/appeal/comment/'.$parent->public_id)->assertNotFound();
        $this->post('/az/appeal/comment/'.$parent->public_id, $payload)->assertNotFound();

        $decide($parent, 'restore');
        $decide($reply, 'restore');
        $decide($reply, 'hide');
        $this->get('/en/comment/'.$reply->public_id)->assertOk()->assertSee($appeal);
        $this->get($appeal)->assertOk();
        $decide($parent, 'hide');
        $this->get($status)->assertOk()->assertDontSee([$appeal, __('reports.reply_hidden_with_parent')]);
        $this->get($appeal)->assertNotFound();
        $this->post($appeal, $payload)->assertNotFound();
        $decide($parent, 'restore');
        $this->get($appeal)->assertOk();
        $decide($reply, 'restore');
        $decide($parent, 'hide');
        $this->get($status)->assertOk()->assertDontSee($appeal);
        $this->get($appeal)->assertNotFound();
        $this->post($appeal, $payload)->assertNotFound();
        $this->assertDatabaseCount('moderation_appeals', 0);

        $decide($parent, 'restore');
        $decide($reply, 'restore');
        $decide($reply, 'hide');
        $this->post($appeal, $payload)->assertStatus(202);
        $this->post($appeal, $payload)->assertStatus(202);
        $this->post($appeal, ['idempotency_key' => bin2hex(random_bytes(16))] + $payload)->assertStatus(409);
        $this->get($status)->assertOk()->assertSee(__('reports.appeal_received'))->assertDontSee($appeal);
        $this->get($appeal)->assertNotFound();
        $decide($reply, 'restore');
        $decide($reply, 'hide');
        $this->post($appeal, $payload)->assertStatus(409);
        $this->get($appeal)->assertOk();
        $this->assertDatabaseCount('moderation_appeals', 1);
    }

    private function publicConfession(): array
    {
        $confession = Confession::query()->create(['locale' => 'az', 'status' => 'unpublished', 'title' => '', 'body' => '', 'excerpt' => null, 'public_id' => (string) Str::uuid(), 'author_alias' => 'Guest', 'lock_version' => 1, 'visibility_version' => 1]);
        $revision = $confession->revisions()->create(['revision' => 1, 'title' => 'Safe title', 'body' => 'Synthetic public confession', 'category_key' => 'family', 'status' => 'approved']);
        $confession->forceFill(['status' => 'public', 'title' => $revision->title, 'body' => $revision->body, 'public_revision_id' => $revision->id, 'published_at' => now(), 'lock_version' => 2, 'visibility_version' => 2])->save();

        return [$confession, $revision];
    }

    private function publicComment(Confession $confession): ConfessionComment
    {
        $comment = ConfessionComment::query()->create(['confession_id' => $confession->id, 'public_id' => (string) Str::uuid(), 'status' => 'unpublished', 'author_alias' => 'Reader', 'body' => '', 'lock_version' => 1, 'visibility_version' => 1]);
        $revision = ConfessionCommentRevision::query()->create(['comment_id' => $comment->id, 'revision' => 1, 'body' => 'Synthetic public response', 'status' => 'approved']);
        $comment->forceFill(['status' => 'public', 'body' => $revision->body, 'public_revision_id' => $revision->id, 'published_at' => now(), 'lock_version' => 2, 'visibility_version' => 2])->save();

        return $comment;
    }

    private function reportUrl(string $type, string $publicId, string $channel = 'community'): string
    {
        return '/az/report/'.$channel.'/'.$type.'/'.$publicId;
    }

    private function reportPayload(string $reason, ?string $details = null): array
    {
        return ['reason_code' => $reason, 'details' => $details, 'idempotency_key' => bin2hex(random_bytes(16))];
    }

    private function moderator(string $locale): User
    {
        $user = User::factory()->create();
        ModeratorGrant::query()->create(['user_id' => $user->id, 'role' => 'moderator', 'locale' => $locale, 'reason' => 'test']);
        ModeratorMfa::query()->create(['user_id' => $user->id, 'secret_ciphertext' => app(ModeratorMfaService::class)->encryptSecret('secret'), 'confirmed_at' => now(), 'last_counter' => 1]);

        return $user;
    }

    private function freshMfa(User $user): array
    {
        return ['moderator.mfa_verified_at' => now()->timestamp, 'moderator.mfa_user_id' => $user->id];
    }
}
