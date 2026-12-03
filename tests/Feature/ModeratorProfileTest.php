<?php

namespace Tests\Feature;

use App\Models\ModerationAudit;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Password;
use Tests\TestCase;

class ModeratorProfileTest extends TestCase
{
    use RefreshDatabase;

    private const OLD_PASSWORD = 'synthetic-current-passphrase';

    private const NEW_PASSWORD = 'synthetic-replacement-passphrase';

    public function test_profile_is_private_and_requires_admin_access_and_fresh_mfa(): void
    {
        $this->get('/az/moderation/profile')->assertRedirect('/az/moderation/login');
        $moderator = $this->member('moderator', 'az');
        $this->staffSession($moderator);
        $this->get('/az/moderation/profile')->assertNotFound();
        $this->post('/az/moderation/profile/name', ['name' => 'Unauthorized'])->assertNotFound();

        $admin = $this->member();
        $this->actingAs($admin)->flushSession();
        $this->get('/az/moderation/profile')->assertRedirect('/az/moderation/mfa/challenge');
        $this->staffSession($admin);
        $this->get('/az/moderation/profile')
            ->assertOk()
            ->assertHeader('X-Robots-Tag', 'noindex, nofollow, noarchive')
            ->assertHeaderContains('Cache-Control', 'no-store')
            ->assertSee($admin->email)
            ->assertSee('Hesabım');
        $this->post('/az/language', ['locale' => 'de', 'return_to' => '/az/moderation/profile'])
            ->assertRedirect('/de/moderation/profile');
    }

    public function test_name_change_applies_to_current_admin_and_never_copies_profile_values_to_audit(): void
    {
        $admin = $this->member();
        $other = $this->member();
        $this->staffSession($admin);

        $this->post('/az/moderation/profile/name', [
            'name' => 'Synthetic new name',
            'user_id' => $other->id,
            'email' => 'unrelated@example.test',
        ])->assertRedirect('/az/moderation/profile');
        $this->assertSame('Synthetic new name', $admin->fresh()->name);
        $this->assertSame($admin->email, $admin->fresh()->email);
        $this->assertSame($other->name, $other->fresh()->name);
        $entry = ModerationAudit::query()->where('target_type', 'staff_profile')->sole();
        $this->assertSame('change_profile_name', $entry->decision);
        $this->assertSame((string) $admin->id, $entry->target_key);
        $this->assertStringNotContainsString('Synthetic new name', $entry->toJson());
    }

    public function test_password_change_checks_current_credentials_and_signs_out_existing_database_sessions(): void
    {
        config(['session.driver' => 'database']);
        $admin = $this->member();
        $this->staffSession($admin);
        DB::table('sessions')->insert([
            ['id' => 'synthetic-stale-session', 'user_id' => $admin->id, 'payload' => '', 'last_activity' => time()],
            ['id' => 'synthetic-separate-session', 'user_id' => null, 'payload' => '', 'last_activity' => time()],
        ]);
        $resetToken = Password::createToken($admin);
        $payload = ['password' => self::NEW_PASSWORD, 'password_confirmation' => self::NEW_PASSWORD];

        $this->from('/az/moderation/profile')->post('/az/moderation/profile/password', $payload + ['current_password' => 'incorrect-synthetic-password'])
            ->assertSessionHasErrorsIn('profilePassword', 'current_password')
            ->assertSessionMissing('_old_input.current_password')
            ->assertSessionMissing('_old_input.password')
            ->assertSessionMissing('_old_input.password_confirmation');
        $this->assertTrue(Hash::check(self::OLD_PASSWORD, $admin->fresh()->getAuthPassword()));
        $this->from('/az/moderation/profile')->post('/az/moderation/profile/password', [
            'current_password' => self::OLD_PASSWORD,
            'password' => self::OLD_PASSWORD,
            'password_confirmation' => self::OLD_PASSWORD,
        ])->assertSessionHasErrorsIn('profilePassword', 'password');

        $this->post('/az/moderation/profile/password', $payload + ['current_password' => self::OLD_PASSWORD])
            ->assertRedirect('/az/moderation/login');
        $this->assertGuest();
        $this->assertTrue(Hash::check(self::NEW_PASSWORD, $admin->fresh()->getAuthPassword()));
        $this->assertFalse(Password::tokenExists($admin, $resetToken));
        $this->assertDatabaseMissing('sessions', ['id' => 'synthetic-stale-session']);
        $this->assertDatabaseHas('sessions', ['id' => 'synthetic-separate-session']);
        $this->assertDatabaseHas('moderation_audits', ['actor_user_id' => $admin->id, 'decision' => 'change_profile_password']);
        $this->post('/az/moderation/login', ['email' => $admin->email, 'password' => self::NEW_PASSWORD])
            ->assertRedirect('/az/moderation/mfa/challenge');
    }

    public function test_email_changes_only_after_confirming_delivery_and_reauthenticating(): void
    {
        $admin = $this->member();
        $this->staffSession($admin);

        $code = $this->requestEmailCode('new-admin@example.test');
        $this->assertSame($admin->email, $admin->fresh()->email);
        $this->get('/az/moderation/profile')->assertSee('new-admin@example.test')->assertDontSee($code);
        $this->from('/az/moderation/profile')->post('/az/moderation/profile/email/confirm', [
            'confirmation_code' => $code === '00000000' ? '11111111' : '00000000',
            'current_password' => self::OLD_PASSWORD,
        ])->assertSessionHasErrorsIn('profileEmailConfirmation', 'confirmation_code')
            ->assertSessionMissing('_old_input.confirmation_code');

        $this->post('/az/moderation/profile/email/confirm', [
            'confirmation_code' => $code,
            'current_password' => self::OLD_PASSWORD,
        ])->assertRedirect('/az/moderation/login')->assertSessionMissing('moderator.profile_email_change');
        $this->assertGuest();
        $updated = $admin->fresh();
        $this->assertSame('new-admin@example.test', $updated->email);
        $this->assertTrue($updated->hasVerifiedEmail());
        $this->assertTrue(Hash::check(self::OLD_PASSWORD, $updated->getAuthPassword()));
        $this->assertNotSame($admin->getAuthPassword(), $updated->getAuthPassword());
        $audit = ModerationAudit::query()->where('decision', 'change_profile_email')->sole()->toJson();
        $this->assertStringNotContainsString($updated->email, $audit);
        $this->assertStringNotContainsString($code, $audit);
        $this->post('/az/moderation/login', ['email' => $updated->email, 'password' => self::OLD_PASSWORD])
            ->assertRedirect('/az/moderation/mfa/challenge');
    }

    public function test_expired_email_code_is_rejected_and_a_racing_email_owner_keeps_their_address(): void
    {
        $admin = $this->member();
        $this->staffSession($admin);
        $code = $this->requestEmailCode('expiring@example.test');
        $this->travel((int) config('moderation.profile.email_code_minutes'))->minutes();
        $this->staffSession($admin);

        $this->from('/az/moderation/profile')->post('/az/moderation/profile/email/confirm', [
            'confirmation_code' => $code,
            'current_password' => self::OLD_PASSWORD,
        ])->assertSessionHasErrorsIn('profileEmailConfirmation', 'confirmation_code')
            ->assertSessionMissing('moderator.profile_email_change');

        $code = $this->requestEmailCode('taken@example.test');
        $other = User::factory()->create(['email' => 'taken@example.test']);
        $this->from('/az/moderation/profile')->post('/az/moderation/profile/email/confirm', [
            'confirmation_code' => $code,
            'current_password' => self::OLD_PASSWORD,
        ])->assertSessionHasErrorsIn('profileEmail', 'email')
            ->assertSessionMissing('moderator.profile_email_change');
        $this->assertSame($admin->email, $admin->fresh()->email);
        $this->assertSame('taken@example.test', $other->fresh()->email);
        $this->assertDatabaseMissing('moderation_audits', ['decision' => 'change_profile_email']);
    }

    public function test_email_delivery_avoids_log_transport_and_keeps_current_email(): void
    {
        config(['mail.default' => 'log']);
        Mail::shouldReceive('mailer')->never();

        $admin = $this->member();
        $this->staffSession($admin);
        $this->from('/az/moderation/profile')->post('/az/moderation/profile/email', [
            'email' => 'undelivered@example.test',
            'current_password' => self::OLD_PASSWORD,
        ])->assertRedirect('/az/moderation/profile')
            ->assertSessionHasErrorsIn('profileEmail', 'email')
            ->assertSessionMissing('moderator.profile_email_change');
        $this->assertSame($admin->email, $admin->fresh()->email);
    }

    public function test_mailer_with_log_fallback_delivers_the_code_through_the_configured_transport_only(): void
    {
        config(['mail.default' => 'failover', 'mail.mailers.failover.mailers' => ['array', 'log']]);
        $this->staffSession($this->member());
        $this->requestEmailCode('delivered@example.test');
    }

    public function test_stale_moderation_session_is_rejected_even_with_saved_mfa_state(): void
    {
        $admin = $this->member();
        $oldSessionHash = Auth::guard('web')->hashPasswordForCookie($admin->getAuthPassword());
        $admin->update(['password' => self::NEW_PASSWORD]);

        $this->staffSession($admin);
        $this->withSession(['password_hash_web' => $oldSessionHash])
            ->get('/az/moderation/profile')
            ->assertRedirect('/az/moderation/login');
        $this->assertGuest();
    }

    public function test_full_moderation_login_discards_the_previous_accounts_password_marker(): void
    {
        $first = $this->member();
        $second = $this->member();
        $this->staffSession($first);
        $this->get('/az/moderation/profile')->assertOk()->assertSessionHas('password_hash_web');

        $this->post('/az/moderation/login', ['email' => $second->email, 'password' => self::OLD_PASSWORD])
            ->assertRedirect('/az/moderation/mfa/challenge')
            ->assertSessionHas('password_hash_web', Auth::guard('web')->hashPasswordForCookie($second->getAuthPassword()))
            ->assertSessionMissing('moderator.mfa_verified_at');
        $this->get('/az/moderation/mfa/challenge')->assertOk();
        $this->assertAuthenticatedAs($second);
    }

    private function requestEmailCode(string $address): string
    {
        $transport = Mail::mailer('array')->getSymfonyTransport();
        $this->post('/az/moderation/profile/email', [
            'email' => $address,
            'current_password' => self::OLD_PASSWORD,
        ])->assertRedirect('/az/moderation/profile')->assertSessionHas('moderator.profile_email_change');

        $mail = $transport->messages()->last()->getOriginalMessage();
        $this->assertSame($address, $mail->getTo()[0]->getAddress());
        $this->assertSame(1, preg_match('/\b([0-9]{8})\b/', $mail->getTextBody(), $matches));
        $this->assertNotSame($matches[1], session('moderator.profile_email_change.code_hash'));

        return $matches[1];
    }

    private function member(string $role = 'admin', string $locale = '*'): User
    {
        $member = User::factory()->create(['password' => self::OLD_PASSWORD]);
        $member->moderatorGrants()->create(['role' => $role, 'locale' => $locale, 'is_active' => true, 'reason' => 'Synthetic profile test']);
        $member->moderatorMfa()->create(['confirmed_at' => now()]);

        return $member;
    }

    private function staffSession(User $member): void
    {
        $this->actingAs($member)->withSession(['moderator.mfa_verified_at' => time(), 'moderator.mfa_user_id' => $member->id]);
    }
}
