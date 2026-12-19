<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\User;
use App\Support\Moderation\ModeratorMfaService;
use App\Support\Moderation\StaffDestination;
use Dom\HTMLDocument;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

final class StaffLaunchTest extends TestCase
{
    use RefreshDatabase;

    public function test_mfa_renewal_keeps_a_live_private_queue_search_but_a_new_login_cannot_reuse_it(): void
    {
        [$staff, $code] = $this->login();
        $story = Confession::factory()->create(['title' => 'Synthetic matching entry']);
        Confession::factory()->create(['title' => 'Other entry']);
        $result = $this->post('/az/moderation/search', ['state' => 'public', 'q' => 'matching'])->assertOk();
        $context = $result->viewData('context');
        $link = '/az/moderation/confessions/'.$story->id.'?'.http_build_query(['back' => ['position' => '1'] + $context]);
        $this->assertStringNotContainsString('matching', $link);
        session()->put('moderator.mfa_verified_at', 1);
        session()->save();
        $this->withCookie(config('session.cookie'), session()->getId())
            ->get($link)->assertRedirect('/az/moderation/mfa/challenge');
        $original = session()->getId();
        $this->post('/az/moderation/mfa/verify', ['code' => $code])->assertStatus(303);
        $this->assertNotSame($original, session()->getId());
        $this->withCookie(config('session.cookie'), session()->getId())->get($link)
            ->assertOk()->assertViewHas('relatedCases', fn ($items) => $items->count() === 1 && $items->first()->id === $story->id);

        $this->post('/az/moderation/login', ['email' => $staff->email, 'password' => 'password'])
            ->assertRedirect('/az/moderation/mfa/challenge');
        session()->put(['moderator.mfa_verified_at' => time(), 'moderator.mfa_user_id' => $staff->id]);
        session()->save();
        $this->withCookie(config('session.cookie'), session()->getId())
            ->get($link)->assertGone();
    }

    public function test_malformed_mfa_input_is_never_flashed_as_old_input(): void
    {
        $this->login();
        foreach (['confirm', 'verify'] as $route) {
            $this->post('/az/moderation/mfa/'.$route, ['code' => 'synthetic invalid code'])
                ->assertSessionHasErrors(['code' => trans('moderation.invalid_code', [], 'az')])
                ->assertSessionMissing('_old_input.code');
        }
    }

    public function test_restore_requires_visible_confirmation_and_returns_an_inline_error_without_a_decision(): void
    {
        $this->login();
        $story = Confession::factory()->create();
        $story->forceFill(['status' => 'hidden', 'public_before_hide' => true])->save();
        $story->refresh();
        $path = '/az/moderation/confessions/'.$story->id;
        $this->from($path)->post($path.'/decision', [
            'revision_id' => $story->public_revision_id, 'expected_lock_version' => $story->lock_version,
            'decision' => 'restore', 'reason_code' => 'acceptable', 'idempotency_key' => bin2hex(random_bytes(16)),
        ])->assertRedirect($path)->assertSessionHasErrors('restore_reviewed');
        $this->withCookie(config('session.cookie'), session()->getId())->get($path)
            ->assertOk()->assertSee('aria-describedby="restore_reviewed-description"', false);
        $this->assertSame('hidden', $story->fresh()->status);
        $this->assertDatabaseCount('moderation_outbox', 0);
    }

    public function test_rejection_error_preserves_the_note_only_in_the_rejection_form(): void
    {
        $this->login();
        $story = Confession::factory()->create(['status' => 'unpublished', 'published_at' => null])->refresh();
        $revision = $story->revisions()->create(['revision' => 1, 'status' => 'pending', 'body' => 'Synthetic case', 'category_key' => 'family']);
        $path = '/az/moderation/confessions/'.$story->id;
        $this->from($path)->post($path.'/decision', [
            'revision_id' => $revision->id, 'expected_lock_version' => $story->lock_version, 'decision' => 'reject',
            'reason_code' => 'privacy', 'author_message' => ' ', 'internal_note' => 'Synthetic staff note',
            'idempotency_key' => bin2hex(random_bytes(16)),
        ])->assertRedirect($path)->assertSessionHasErrors('author_message');
        $page = $this->withCookie(config('session.cookie'), session()->getId())->get($path)->assertOk();
        $document = HTMLDocument::createFromString($page->getContent(), LIBXML_NOERROR, 'UTF-8');
        $this->assertSame('Synthetic staff note', $document->querySelector('.panel-reject[open] #decline-note')?->textContent);
        $this->assertSame('', $document->querySelector('#internal_note')?->textContent);
        $this->assertSame('pending', $revision->fresh()->status);
    }

    public function test_calendar_navigation_preserves_only_valid_pagination_and_audit_filters(): void
    {
        $this->assertSame(['page' => '2'], StaffDestination::safeQuery('moderation.calendar', ['page' => '2', 'q' => 'private']));
        $this->assertSame(['type' => 'calendar'], StaffDestination::safeQuery('moderation.audit', ['type' => 'calendar', 'q' => 'private']));
        $this->assertSame([], StaffDestination::safeQuery('moderation.calendar', ['page' => '-1']));
    }

    private function login(): array
    {
        config(['moderation.mfa_key' => base64_encode(random_bytes(32))]);
        $user = User::factory()->create();
        ModeratorGrant::query()->create(['user_id' => $user->id, 'role' => 'moderator', 'locale' => 'az', 'reason' => 'Synthetic user']);
        $service = app(ModeratorMfaService::class);
        $secret = $service->newSecret();
        $record = ModeratorMfa::query()->create(['user_id' => $user->id]);
        $record->forceFill(['confirmed_at' => now(), 'secret_ciphertext' => $service->encryptSecret($secret)])->save();
        $this->actingAs($user)->withSession(['moderator.mfa_user_id' => $user->id, 'moderator.mfa_verified_at' => time()]);

        return [$user, $service->codeForCounter($secret, intdiv(time(), config('moderation.totp_period_seconds')))];
    }
}
