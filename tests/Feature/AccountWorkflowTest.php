<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Models\User;
use App\Support\Moderation\StaffInvitation;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Str;
use Tests\TestCase;

class AccountWorkflowTest extends TestCase
{
    use RefreshDatabase;

    public function test_reader_account_endpoints_and_delivery_commands_are_retired(): void
    {
        $publicId = (string) Str::uuid();
        foreach (['/account/register', '/account/login', '/account/password/forgot', '/account/password/reset', '/account/email/verification-notification', '/account/logout', '/my/'.$publicId.'/claim', '/my/comments/'.$publicId.'/claim', '/my/follows/'.$publicId, '/my/notifications/1/read'] as $path) {
            $this->post('/en'.$path)->assertNotFound();
        }
        $this->delete('/en/my/follows/'.$publicId)->assertNotFound();
        $this->put('/en/my/preferences')->assertNotFound();
        $this->get('/en/account/email/verify')->assertNotFound();
        $this->get('/en/my/transfer')->assertNotFound();
        $this->get('/en/my')->assertOk()->assertDontSee('/account/')->assertDontSee('/my/transfer')
            ->assertSee('/en/my/recover')->assertHeaderContains('Cache-Control', 'no-store');
        $this->assertDatabaseCount('users', 0);
        $this->assertGuest();
        foreach (Route::getRoutes() as $route) {
            $this->assertStringNotContainsString('/account/', $route->uri());
        }
        $this->assertArrayNotHasKey('lavbe:deliver-notifications', Artisan::all());
        $this->assertArrayNotHasKey('lavbe:retry-notification-email', Artisan::all());
    }

    public function test_transition_inventory_only_prints_counts_and_does_not_modify_ownership(): void
    {
        $owner = User::factory()->create();
        $staff = User::factory()->create();
        $this->grant($staff);
        $story = $this->story($owner);
        $this->story($staff);
        $this->assertSame(0, Artisan::call('lavbe:readers:status'));
        $output = Artisan::output();
        $counts = json_decode($output, true, flags: JSON_THROW_ON_ERROR);
        $this->assertSame(1, $counts['active_staff']);
        $this->assertSame(1, $counts['former_readers']);
        $this->assertSame(1, $counts['linked_confessions']);
        $this->assertSame(1, $counts['transfer_owners']);
        $this->assertStringNotContainsString($owner->email, $output);
        $this->assertStringNotContainsString($story->title, $output);
        $this->assertSame($owner->id, $story->ownership->user_id);
    }

    public function test_staff_invitation_is_restricted_to_an_interactive_operator_and_delivery_mailer(): void
    {
        $this->artisan('lavbe:staff:invite', ['--no-interaction' => true])->assertFailed();
        $this->artisan('lavbe:staff:invite', ['--locale' => 'en'])
            ->expectsQuestion('Staff email', 'invited-staff@example.test')
            ->expectsQuestion('Staff display name', 'Synthetic invitation')
            ->assertSuccessful();
        $this->assertNotEmpty($this->issuedCode());
        $this->assertDatabaseCount('users', 0);
    }

    public function test_reader_session_is_retired_but_its_previous_writing_is_untouched(): void
    {
        $owner = User::factory()->create();
        $story = $this->story($owner);
        $this->actingAs($owner)->withSession([Auth::guard()->getName() => $owner->id])
            ->get('/en/my')->assertOk()->assertSee('/en/my/transfer')->assertDontSee($story->title);
        $this->assertGuest();
        $this->assertSame($owner->id, $story->ownership->user_id);
    }

    public function test_transfer_is_authorised_for_one_owner_and_one_item_only(): void
    {
        $owner = User::factory()->create();
        $story = $this->story($owner);
        $other = $this->story(User::factory()->create());
        $this->post('/en/my/transfer', ['email' => $owner->email, 'password' => 'invalid'])
            ->assertSessionHasErrors('email')->assertSessionMissing('legacy_transfer');
        $this->authorise($owner);
        $this->get('/en/my/transfer')->assertOk()->assertSee($story->title)
            ->assertDontSee($other->title)->assertHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
        $this->post('/en/my/transfer/select', ['kind' => 'confession', 'item' => $other->public_id])->assertNotFound();
        $code = $this->selectItem('confession', $story->public_id);
        $this->assertSame($owner->id, $story->ownership->user_id);
        $this->post('/en/my/transfer/confirm', ['recovery_code' => 'wrong'])->assertSessionHasErrors('recovery_code');
        $this->assertSame($owner->id, $story->ownership->fresh()->user_id);
        $this->post('/en/my/transfer/confirm', ['recovery_code' => $code])->assertRedirect('/en/my');
        $this->assertNull($story->ownership->fresh()->user_id);
        $this->assertSame(2, $story->ownership->fresh()->credential_version);
        $this->assertNotNull($other->ownership->user_id);
        $this->get('/en/my')->assertOk()->assertSee($story->title);
        $this->post('/en/my/transfer/confirm', ['recovery_code' => $code])->assertNotFound();
        $this->defaultCookies = [];
        $this->flushSession();
        $this->post('/en/my/recover', ['recovery_code' => $code])->assertOk()->assertDontSee($code);
        $this->post('/en/my/recover', ['recovery_code' => $code])->assertNotFound();
        $this->assertGuest();
    }

    public function test_comment_transfer_leaves_its_parent_and_other_guest_writing_unchanged(): void
    {
        $owner = User::factory()->create();
        $story = $this->story($owner);
        $comment = $story->comments()->create([
            'public_id' => (string) Str::uuid(), 'author_alias' => 'Lavbe #ABC123EF',
            'status' => 'unpublished', 'body' => '',
        ]);
        $this->bind($comment, $owner);
        $guest = Confession::factory()->create();
        $guest->ownership()->create([
            'owner_token_hash' => hash('sha256', Str::random()),
            'recovery_token_hash' => hash('sha256', Str::random()),
            'session_token_hash' => hash_hmac('sha256', session()->getId(), config('app.key')),
        ]);
        $this->withCookie(config('session.cookie'), session()->getId());
        $this->authorise($owner);
        $this->get('/en/my/transfer')->assertSee($comment->author_alias);
        $code = $this->selectItem('comment', $comment->public_id);
        $this->post('/en/my/transfer/confirm', ['recovery_code' => $code])->assertRedirect('/en/my/transfer');
        $this->assertNull($comment->ownership->user_id);
        $this->assertSame($owner->id, $story->ownership->user_id);
        $this->get('/en/my?section=comments')->assertOk()->assertSee($comment->author_alias);
        $this->get('/en/my')->assertOk()->assertSee($guest->title);
        $this->post('/en/my/transfer/exit')->assertRedirect('/en/my')->assertSessionMissing('legacy_transfer');
    }

    public function test_transfer_expires_and_is_rechecked_if_user_joins_staff(): void
    {
        $owner = User::factory()->create();
        $story = $this->story($owner);
        $this->authorise($owner);
        $code = $this->selectItem('confession', $story->public_id);
        $this->travel(config('lavbe.legacy_transfer_minutes') + 1)->minutes();
        $this->post('/en/my/transfer/confirm', ['recovery_code' => $code])->assertNotFound();
        $this->authorise($owner);
        $code = $this->selectItem('confession', $story->public_id);
        $this->grant($owner);
        $this->post('/en/my/transfer/confirm', ['recovery_code' => $code])->assertNotFound();
        $this->post('/en/my/transfer', ['email' => $owner->email, 'password' => 'password'])->assertSessionHasErrors('email');
        $this->assertSame($owner->id, $story->ownership->user_id);
        $this->assertGuest();
    }

    public function test_legacy_proof_rate_limit_is_shared_across_languages(): void
    {
        $owner = User::factory()->create();
        $this->story($owner);
        $data = ['email' => $owner->email, 'password' => 'wrong'];
        for ($i = 0; $i < config('lavbe.rate_limits.routes.legacy_verify.attempts'); $i++) {
            $this->post('/en/my/transfer', $data)->assertSessionHasErrors('email');
        }
        $this->post('/az/my/transfer', $data)->assertTooManyRequests();
    }

    public function test_only_an_invited_staff_address_can_set_a_password_and_still_needs_an_explicit_grant(): void
    {
        $email = 'invite@example.test';
        $this->get('/en/moderation/setup')->assertOk()->assertHeaderContains('Cache-Control', 'no-store');
        $this->assertTrue(app(StaffInvitation::class)->send($email, 'Synthetic staff', 'en', false));
        $this->assertDatabaseCount('users', 0);
        $code = $this->issuedCode();
        $this->post('/en/moderation/setup', $this->setupPayload('other@example.test', $code))
            ->assertSessionHasErrors('confirmation_code');
        $this->post('/en/moderation/setup', $this->setupPayload($email, $code, str_repeat('ğ', 37)))
            ->assertSessionHasErrors('password')->assertSessionMissing('_old_input.confirmation_code')
            ->assertSessionMissing('_old_input.password');
        $this->assertDatabaseCount('users', 0);
        $this->post('/en/moderation/setup', $this->setupPayload($email, $code))->assertRedirect('/en/moderation/login');
        $member = User::query()->sole();
        $this->assertTrue($member->hasVerifiedEmail());
        $this->assertSame($email, $member->email);
        $this->assertDatabaseCount('moderator_grants', 0);
        $this->assertGuest();
        $this->post('/en/moderation/setup', $this->setupPayload($email, $code))->assertSessionHasErrors('confirmation_code');
        $this->post('/en/moderation/login', ['email' => $email, 'password' => 'new-staff-password'])
            ->assertSessionHasErrors('email');
        config(['moderation.allow_bootstrap' => true]);
        $options = ['--confirm' => true, '--reason' => 'Synthetic initial provision'];
        $this->artisan('lavbe:moderator:bootstrap-admin', $options)->expectsQuestion('Staff email', $email)->assertSuccessful();
        $this->artisan('lavbe:moderator:bootstrap-admin', $options)->expectsQuestion('Staff email', $email)->assertFailed();
        $this->assertDatabaseCount('moderator_grants', 1);
        $this->post('/en/moderation/login', ['email' => $email, 'password' => 'new-staff-password'])
            ->assertRedirect('/en/moderation/mfa/enroll');
        $this->assertDatabaseHas('moderation_audits', ['decision' => 'staff_invitation_accepted']);
    }

    public function test_staff_recovery_rechecks_grants_and_keeps_mfa(): void
    {
        $member = User::factory()->create();
        $invites = app(StaffInvitation::class);
        $this->assertFalse($invites->send($member->email, '', 'en', true));
        $this->assertFalse($invites->send($member->email, '', 'en', false));
        $this->grant($member);
        $member->moderatorMfa()->create(['confirmed_at' => now()]);
        $this->assertTrue($invites->send($member->email, '', 'en', true));
        $code = $this->issuedCode();
        $this->post('/en/moderation/setup', $this->setupPayload($member->email, $code))->assertRedirect('/en/moderation/login');
        $this->assertTrue(Hash::check('new-staff-password', $member->fresh()->getAuthPassword()));
        $this->post('/en/moderation/setup', $this->setupPayload($member->email, $code, 'another-password'))->assertSessionHasErrors('confirmation_code');
        $this->post('/en/moderation/login', ['email' => $member->email, 'password' => 'new-staff-password'])
            ->assertRedirect('/en/moderation/mfa/challenge');
        $this->assertTrue($invites->send($member->email, '', 'en', true));
        $member->moderatorGrants()->update(['is_active' => false]);
        $this->post('/en/moderation/setup', $this->setupPayload($member->email, $this->issuedCode(), 'another-password'))
            ->assertSessionHasErrors('confirmation_code');
        $this->assertDatabaseHas('moderation_audits', ['decision' => 'staff_password_reset']);
    }

    public function test_staff_invitation_replacement_expiry_and_log_mailer(): void
    {
        $email = 'new-staff@example.test';
        $invites = app(StaffInvitation::class);
        $this->assertTrue($invites->send($email, 'Synthetic', 'en', false));
        $old = $this->issuedCode();
        $this->assertTrue($invites->send($email, 'Synthetic', 'en', false));
        $fresh = $this->issuedCode();
        $this->assertNotSame($old, $fresh);
        $this->post('/en/moderation/setup', $this->setupPayload($email, $old))->assertSessionHasErrors('confirmation_code');
        $this->travel(config('moderation.invitation_minutes') + 1)->minutes();
        $this->post('/en/moderation/setup', $this->setupPayload($email, $fresh))->assertSessionHasErrors('confirmation_code');
        $this->assertDatabaseCount('users', 0);
        $original = config('app.url');
        config(['app.url' => 'https://private@example.test/?unsafe=true']);
        $this->assertFalse($invites->send($email, 'Synthetic', 'en', false));
        config(['app.url' => $original, 'mail.default' => 'log']);
        $this->assertFalse($invites->send($email, 'Synthetic', 'en', false));
    }

    private function setupPayload(string $email, string $code, string $password = 'new-staff-password'): array
    {
        return ['email' => $email, 'confirmation_code' => $code, 'password' => $password, 'password_confirmation' => $password];
    }

    private function issuedCode(): string
    {
        $body = Mail::mailer('array')->getSymfonyTransport()->messages()->last()->getOriginalMessage()->getTextBody();
        $this->assertStringContainsString('/en/moderation/setup', $body);
        $this->assertSame(1, preg_match('/\b([a-zA-Z0-9]{40})\b/', $body, $matches));

        $this->assertStringNotContainsString($matches[1], explode("\n\n", $body)[1]);
        $this->assertStringNotContainsString('@', $body);

        return $matches[1];
    }

    private function authorise(User $owner): void
    {
        $this->post('/en/my/transfer', ['email' => $owner->email, 'password' => 'password'])
            ->assertRedirect('/en/my/transfer')->assertSessionHas('legacy_transfer.owner', $owner->id);
        $this->withCookie(config('session.cookie'), session()->getId());
        $this->assertGuest();
    }

    private function selectItem(string $kind, string $id): string
    {
        $response = $this->post('/en/my/transfer/select', ['kind' => $kind, 'item' => $id])->assertOk()
            ->assertHeaderContains('Cache-Control', 'no-store');
        $code = $response->viewData('code');
        $this->assertNotEmpty($code);
        $this->assertStringNotContainsString($code, serialize(session()->all()));
        $this->assertStringNotContainsString($code, $response->viewData('link'));

        return $code;
    }

    private function story(User $owner): Confession
    {
        $story = Confession::factory()->create(['locale' => 'en', 'title' => 'Synthetic '.Str::random()]);
        $this->bind($story, $owner);

        return $story;
    }

    private function bind(Confession|ConfessionComment $item, User $owner): void
    {
        $item->ownership()->create(['owner_token_hash' => hash('sha256', Str::random()), 'recovery_token_hash' => hash('sha256', Str::random())])
            ->forceFill(['user_id' => $owner->id])->save();
    }

    private function grant(User $member): void
    {
        $member->moderatorGrants()->create(['role' => 'moderator', 'locale' => 'en', 'reason' => 'Synthetic grant']);
    }
}
