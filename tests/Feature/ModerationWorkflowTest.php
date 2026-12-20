<?php

namespace Tests\Feature;

use App\Http\Controllers\GuestConfessionController;
use App\Models\Confession;
use App\Models\ConfessionOwnership;
use App\Models\ConfessionRevision;
use App\Models\ModerationAudit;
use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\ModeratorRecoveryCode;
use App\Models\User;
use App\Support\Lavbe\AuthorAlias;
use App\Support\Moderation\ModeratorMfaService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Session\ArraySessionHandler;
use Illuminate\Session\Store;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Vite;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class ModerationWorkflowTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config(['moderation.mfa_key' => base64_encode(str_repeat('k', 32))]);
    }

    public function test_totp_matches_rfc_vector_and_encrypted_secret_uses_separate_key(): void
    {
        $mfa = app(ModeratorMfaService::class);
        $secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

        $this->assertSame('287082', $mfa->codeForCounter($secret, 1));
        $ciphertext = $mfa->encryptSecret('moderator-secret');
        $this->assertNotSame('moderator-secret', $ciphertext);
        $this->assertSame('moderator-secret', $mfa->decryptSecret($ciphertext));

        config(['moderation.mfa_key' => base64_encode(str_repeat('x', 32))]);
        try {
            $mfa->decryptSecret($ciphertext);
            $this->fail('A rotated independent MFA key must not decrypt the stored secret.');
        } catch (\RuntimeException) {
            $this->assertTrue(true);
        }
    }

    public function test_manifest_cannot_replace_the_login_page_or_consume_its_error(): void
    {
        $login = '/az/moderation/login';
        $manifest = '/az/manifest.webmanifest';
        $first = $this->get($login)->assertOk()->assertHeader('Referrer-Policy', 'no-referrer');
        $session = config('session.cookie');
        $this->withCookie($session, $first->getCookie($session)->getValue());
        $this->get($manifest)->assertOk();
        $this->post($login, ['email' => 'staff@example.test', 'password' => 'incorrect'])
            ->assertRedirect($login);
        $this->get($manifest)->assertOk()->assertHeaderMissing('Set-Cookie');
        $this->get($login)->assertOk()->assertSee(__('moderation.login_failed'))->assertSee('staff@example.test');
    }

    public function test_login_form_validation_and_rate_limits_ignore_unrelated_previous_urls(): void
    {
        $login = '/de/moderation/login';
        $this->from('/az/manifest.webmanifest')->post($login, ['email' => 'invalid', 'password' => ''])
            ->assertRedirect($login)->assertSessionHasErrors(['email', 'password'])->assertSessionMissing('_old_input.password');
        $this->from('/az/manifest.webmanifest')->post('/de/moderation/setup', ['confirmation_code' => 'invalid'])
            ->assertRedirect('/de/moderation/setup')->assertSessionHasErrors('email')->assertSessionMissing('_old_input.confirmation_code');

        config(['lavbe.rate_limits.actions.moderator_login.attempts' => 1]);
        $input = ['email' => 'rate@example.test', 'password' => 'incorrect'];
        $this->from('/az/manifest.webmanifest')->post($login, $input)->assertRedirect($login);
        $this->from('/en')->post($login, $input)->assertRedirect($login)
            ->assertSessionHasErrors(['email' => __('moderation.too_many')])->assertSessionMissing('_old_input.password');
    }

    public function test_mfa_errors_return_to_the_correct_step_without_flashing_codes(): void
    {
        foreach (['confirm' => 'enroll', 'verify' => 'challenge'] as $submit => $page) {
            $this->actingAs($this->moderator('az', $submit === 'verify'));
            $this->from('/az/manifest.webmanifest')->post('/az/moderation/mfa/'.$submit, ['code' => 'bad input'])
                ->assertRedirect('/az/moderation/mfa/'.$page)->assertSessionHasErrors('code')
                ->assertSessionMissing('_old_input.code');
        }
    }

    public function test_login_requires_verified_active_moderator_and_redirects_to_mfa_enrollment(): void
    {
        $ordinary = User::factory()->create(['password' => Hash::make('secret-password')]);
        $this->post('/az/moderation/login', ['email' => $ordinary->email, 'password' => 'secret-password'])
            ->assertSessionHasErrors('email');
        $this->assertGuest();

        $user = User::factory()->unverified()->create(['password' => Hash::make('secret-password')]);
        ModeratorGrant::query()->create(['user_id' => $user->id, 'role' => 'moderator', 'locale' => 'az', 'reason' => 'synthetic test grant']);
        $this->post('/az/moderation/login', ['email' => $user->email, 'password' => 'secret-password'])
            ->assertSessionHasErrors('email');
        $this->assertGuest();

        $user = $this->moderator('az', false);
        Auth::logout();
        $this->post('/az/moderation/login', ['email' => $user->email, 'password' => 'password'])
            ->assertRedirect('/az/moderation/mfa/enroll');
        $this->assertAuthenticatedAs($user);
        $this->get('/az/moderation/mfa/enroll')->assertOk()->assertSee('Google Authenticator');
    }

    public function test_enrollment_qr_and_manual_key_are_private_and_stable_until_confirmation(): void
    {
        $url = '/az/moderation/mfa/enroll';
        $this->get($url)->assertRedirect('/az/moderation/login');
        $this->actingAs(User::factory()->create())->get($url)->assertNotFound();

        $user = $this->moderator('az', false);
        $page = $this->actingAs($user)->get($url)->assertOk()
            ->assertHeader('X-Robots-Tag', 'noindex, nofollow, noarchive')
            ->assertHeader('Referrer-Policy', 'no-referrer')
            ->assertSee('<svg class="moderation-setup-qr"', false)
            ->assertSee('<details class="moderation-setup-manual">', false)
            ->assertDontSee('otpauth://')->assertDontSee($user->email);
        $this->assertTrue($page->headers->hasCacheControlDirective('no-store'));
        $this->assertTrue($page->headers->hasCacheControlDirective('private'));

        $service = app(ModeratorMfaService::class);
        $secret = $service->decryptSecret($user->moderatorMfa()->sole()->pending_secret_ciphertext);
        $qr = $service->provisioningQr($secret, $user->email);
        $this->assertMatchesRegularExpression('/^(?:M\d+ \d+h\d+v1h-\d+z)+$/D', $qr['path']);
        $page->assertSee($qr['path'], false)->assertSee($secret);
        $this->get($url)->assertOk()->assertSee($qr['path'], false)->assertSee($secret);
        $this->actingAs($this->moderator('az'))->get($url)
            ->assertRedirect('/az/moderation/mfa/challenge')->assertDontSee('moderation-setup-qr');
    }

    public function test_local_mfa_bypass_requires_explicit_flag_and_never_applies_outside_local(): void
    {
        $user = $this->moderator('az', false);
        $originalEnvironment = app()->environment();
        config(['moderation.local_skip_mfa' => true]);

        try {
            app()->instance('env', 'local');
            $token = Str::random(40);
            $this->withSession(['_token' => $token])->withHeader('X-CSRF-TOKEN', $token)
                ->post('/az/moderation/login', ['email' => $user->email, 'password' => 'password'])
                ->assertRedirect('/az/moderation/');
            $this->get('/az/moderation')->assertOk();
            $this->get('/az/moderation/mfa/challenge')->assertRedirect('/az/moderation/');
            $this->get('/az/moderation/mfa/enroll')->assertRedirect('/az/moderation/');
            $this->actingAs(User::factory()->create())->get('/az/moderation')->assertNotFound();
            $this->actingAs($user);

            config(['moderation.local_skip_mfa' => false]);
            $this->get('/az/moderation')->assertRedirect('/az/moderation/mfa/challenge');

            config(['moderation.local_skip_mfa' => true]);
            app()->instance('env', 'production');
            $this->get('/az/moderation')->assertRedirect('/az/moderation/mfa/challenge');

            app()->instance('env', 'testing');
            $this->get('/az/moderation')->assertRedirect('/az/moderation/mfa/challenge');
        } finally {
            app()->instance('env', $originalEnvironment);
            config(['moderation.local_skip_mfa' => false]);
        }
    }

    public function test_mfa_enrollment_only_stores_ciphertext_and_recovery_codes_are_one_time(): void
    {
        $user = $this->moderator('az', false);
        $response = $this->actingAs($user)->get('/az/moderation/mfa/enroll')->assertOk();
        preg_match('/<code dir="ltr">([A-Z2-7]{32})<\/code>/', $response->getContent(), $secretMatch);
        $secret = $secretMatch[1] ?? null;
        $this->assertIsString($secret);
        $mfaRow = ModeratorMfa::query()->where('user_id', $user->id)->firstOrFail();
        $this->assertNotSame($secret, $mfaRow->pending_secret_ciphertext);
        $this->assertSame($secret, app(ModeratorMfaService::class)->decryptSecret($mfaRow->pending_secret_ciphertext));

        $counter = intdiv(time(), (int) config('moderation.totp_period_seconds')) + 1;
        $code = app(ModeratorMfaService::class)->codeForCounter($secret, $counter);
        $confirmed = $this->post('/az/moderation/mfa/confirm', ['code' => $code])->assertOk()->assertSee('Hər kodu yalnız bir dəfə');
        $confirmed->assertDontSee('moderation-setup-qr')->assertDontSee($secret);
        $this->get('/az/moderation/mfa/enroll')->assertRedirect('/az/moderation/mfa/challenge');
        preg_match_all('/<code dir="ltr">([A-Za-z0-9_-]{27})<\/code>/', $confirmed->getContent(), $matches);
        $codes = $matches[1] ?? [];
        $this->assertCount(10, $codes);
        $this->assertSame(10, ModeratorRecoveryCode::query()->where('user_id', $user->id)->count());
        foreach ($codes as $recoveryCode) {
            $this->assertDatabaseHas('moderator_recovery_codes', [
                'user_id' => $user->id,
                'code_hash' => app(ModeratorMfaService::class)->recoveryCodeHash($recoveryCode),
            ]);
            $this->assertStringNotContainsString($recoveryCode, DB::table('moderator_recovery_codes')->where('user_id', $user->id)->value('code_hash'));
        }

        $this->post('/az/moderation/mfa/verify', ['code' => $codes[0]])->assertRedirect('/az/moderation/');
        $this->assertNotNull(ModeratorRecoveryCode::query()->where('user_id', $user->id)->whereNotNull('used_at')->first());
    }

    public function test_initial_mfa_confirmation_shares_the_verification_attempt_limit(): void
    {
        config(['lavbe.rate_limits.actions.moderator_mfa.attempts' => 1]);
        $user = $this->moderator('az', false);
        $mfa = app(ModeratorMfaService::class);
        $this->actingAs($user)->get('/az/moderation/mfa/enroll')->assertOk();
        $secret = $mfa->decryptSecret($user->moderatorMfa()->value('pending_secret_ciphertext'));
        $counter = intdiv(time(), (int) config('moderation.totp_period_seconds'));
        $wrong = '000000';
        while ($mfa->matchingCounter($secret, $wrong) !== null) {
            $wrong = str_pad((string) ((int) $wrong + 1), 6, '0', STR_PAD_LEFT);
        }

        $this->post('/az/moderation/mfa/confirm', ['code' => $wrong])->assertSessionHasErrors(['code' => __('moderation.invalid_code')]);
        $this->post('/az/moderation/mfa/confirm', ['code' => $mfa->codeForCounter($secret, $counter)])
            ->assertSessionHasErrors(['code' => __('moderation.too_many')]);
        $this->post('/az/moderation/mfa/verify', ['code' => $mfa->codeForCounter($secret, $counter)])
            ->assertSessionHasErrors(['code' => __('moderation.too_many')]);
        $this->assertNull($user->moderatorMfa()->value('confirmed_at'));
    }

    public function test_an_actual_challenge_grants_a_fixed_workday_without_extending_the_code_or_sliding_the_deadline(): void
    {
        $this->freezeTime();
        $user = $this->moderator('az');
        $mfa = app(ModeratorMfaService::class);
        $secret = $mfa->decryptSecret($user->moderatorMfa()->value('secret_ciphertext'));
        $this->assertSame(30, config('moderation.totp_period_seconds'));
        $code = $mfa->codeForCounter($secret, intdiv(time(), 30));
        $this->actingAs($user)->get('/az/moderation/mfa/challenge')->assertOk()
            ->assertSee('8 saat')->assertDontSee(':hours');
        $deadline = now()->addHours(8)->timestamp;
        $this->post('/az/moderation/mfa/verify', ['code' => $code])
            ->assertSessionHas('moderator.mfa_expires_at', $deadline);
        $this->assertFalse($mfa->verify($user, $code));
        $this->travel(6)->minutes();
        $this->get('/az/moderation')->assertOk();
        $this->get('/az/moderation/bulk-write')->assertOk();
        $this->travelTo(now()->setTimestamp($deadline - 1));
        $this->get('/az/moderation')->assertOk()->assertSessionHas('moderator.mfa_expires_at', $deadline);
        $this->travel(1)->second();
        $this->get('/az/moderation')->assertRedirect('/az/moderation/mfa/challenge')
            ->assertSessionMissing('moderator.mfa_verified_at')->assertSessionMissing('moderator.mfa_expires_at');
    }

    public function test_extended_verification_never_revives_legacy_sessions_or_crosses_users_or_logouts(): void
    {
        $this->freezeTime();
        $user = $this->moderator('az');
        $legacy = ['moderator.mfa_verified_at' => now()->subMinutes(6)->timestamp, 'moderator.mfa_user_id' => $user->id];
        $this->actingAs($user)->withSession($legacy)->get('/az/moderation')->assertRedirect('/az/moderation/mfa/challenge');
        $session = $legacy + ['moderator.mfa_expires_at' => now()->addHour()->timestamp];
        $this->withSession($session)->get('/az/moderation')->assertOk();
        $this->withSession(['moderator.mfa_verified_at' => now()->addMinute()->timestamp])
            ->get('/az/moderation')->assertRedirect('/az/moderation/mfa/challenge');
        $this->actingAs($this->moderator('az'))->withSession($session)->get('/az/moderation')
            ->assertRedirect('/az/moderation/mfa/challenge');
        $this->actingAs($user)->withSession($session)->post('/az/moderation/logout')
            ->assertSessionMissing('moderator.mfa_verified_at')->assertSessionMissing('moderator.mfa_expires_at');
        $this->actingAs($user)->get('/az/moderation')->assertRedirect('/az/moderation/mfa/challenge');
        $user->moderatorGrants()->update(['is_active' => false]);
        $this->withSession($session)->get('/az/moderation')->assertNotFound();
    }

    public function test_sensitive_changes_require_recent_verification_without_locking_normal_work_or_blocking_stop(): void
    {
        $this->freezeTime();
        $user = $this->moderator('az');
        ModeratorGrant::query()->create(['user_id' => $user->id, 'role' => 'admin', 'locale' => '*', 'reason' => 'Synthetic']);
        $this->actingAs($user)->withSession([
            'moderator.mfa_verified_at' => now()->subSeconds(301)->timestamp,
            'moderator.mfa_expires_at' => now()->addHour()->timestamp, 'moderator.mfa_user_id' => $user->id,
        ]);
        $this->get('/az/moderation/settings')->assertOk();
        foreach (['grants', 'grants/1/revoke', 'profile/password', 'profile/name', 'profile/email', 'profile/email/confirm',
            'settings', 'automation/rule', 'confessions/1/decision', 'automation/settings'] as $path) {
            $this->post('/az/moderation/'.$path, ['decision' => 'terminal_delete', 'action' => 'save'])
                ->assertStatus(303)->assertRedirect('/az/moderation/mfa/challenge')
                ->assertSessionMissing('_old_input')->assertSessionHas('moderator.mfa_expires_at');
        }
        $this->assertSame('/az/moderation/automation?section=settings', session('moderator.mfa_return.url'));
        $this->get('/az/moderation')->assertOk();
        $this->post('/az/moderation/automation/settings', ['action' => 'stop', 'version' => 1])->assertStatus(303);
        $this->assertDatabaseHas('moderation_audits', ['decision' => 'automation_stop']);
        $this->withSession(['moderator.mfa_verified_at' => now()->subSeconds(300)->timestamp])
            ->post('/az/moderation/settings', [])->assertRedirect('/az/moderation/settings')
            ->assertSessionHasErrors('expected_lock_version');
    }

    public function test_mfa_renewal_returns_to_the_same_case_without_replaying_private_post_data(): void
    {
        $user = $this->moderator('az');
        $confession = $this->pendingConfession('az');
        $revision = $confession->revisions()->firstOrFail();
        $path = '/az/moderation/confessions/'.$confession->id;
        $mfa = app(ModeratorMfaService::class);
        $secret = $mfa->decryptSecret($user->moderatorMfa()->value('secret_ciphertext'));
        $code = $mfa->codeForCounter($secret, intdiv(time(), 30));
        $this->actingAs($user)->get($path.'?revision_id='.$revision->id.'&unexpected=private')
            ->assertRedirect('/az/moderation/mfa/challenge');
        $this->post('/az/moderation/mfa/verify', ['code' => $code])
            ->assertRedirect($path.'?revision_id='.$revision->id)
            ->assertSessionMissing('moderator.mfa_return');

        $this->withSession(['moderator.mfa_verified_at' => now()->subHours(config('moderation.mfa_session_hours'))->timestamp])
            ->post($path.'/decision', $this->decisionPayload($confession, $revision, 'approve') + ['internal_note' => 'Synthetic private data'])
            ->assertStatus(303)->assertRedirect('/az/moderation/mfa/challenge')
            ->assertSessionMissing('_old_input')
            ->assertSessionHas('moderator.mfa_return.url', $path);
        $this->get('/az/moderation/mfa/challenge')->assertOk()->assertSee(__('moderation.mfa_retry_action'));
        $this->assertSame('pending', $revision->fresh()->status);
    }

    public function test_expired_mfa_restores_bulk_preview_without_publishing_it(): void
    {
        config(['cache.default' => 'database']);
        $user = $this->moderator('az');
        ModeratorGrant::query()->create(['user_id' => $user->id, 'role' => 'moderator', 'locale' => 'en', 'reason' => 'Synthetic']);
        $mfa = app(ModeratorMfaService::class);
        $secret = $mfa->decryptSecret($user->moderatorMfa()->value('secret_ciphertext'));
        $preview = $this->actingAs($user)->withSession($this->verifiedStaffSession($user))
            ->post('/az/moderation/bulk-write/preview', [
                'csv' => "locale,category,title,body\naz,family,Synthetic batch,Pending test text",
                'import_mode' => 'planned', 'languages' => ['az'], 'topics' => ['family'], 'total' => 1,
                'age_confirmed' => 1,
            ])->assertOk();
        $token = $preview->viewData('token');

        $this->withSession(['moderator.mfa_verified_at' => now()->subHours(config('moderation.mfa_session_hours'))->timestamp])
            ->post('/az/moderation/bulk-write/publish', ['preview' => $token])
            ->assertStatus(303)->assertRedirect('/az/moderation/mfa/challenge');
        $this->assertStringNotContainsString($token, serialize(session()->all()));
        $this->assertStringNotContainsString('Pending test text', serialize(session()->all()));
        $cached = DB::table('cache')->where('key', 'like', '%moderation:bulk-preview:%')->value('value');
        $this->assertStringContainsString($token, $cached);
        $this->assertStringNotContainsString('Pending test text', $cached);
        $this->assertDatabaseCount('confessions', 0);
        $this->post('/az/moderation/mfa/verify', ['code' => $mfa->codeForCounter($secret, intdiv(time(), 30))])
            ->assertRedirect('/az/moderation/bulk-write');
        $this->get('/az/moderation/bulk-write')->assertOk()->assertSee('Synthetic batch')->assertViewHas('token', $token);
        $this->get('/az/moderation/bulk-write')->assertOk()->assertViewHas('token', $token);
        $grant = $user->moderatorGrants()->where('locale', 'az')->firstOrFail();
        $grant->update(['is_active' => false]);
        $this->get('/az/moderation/bulk-write')->assertNotFound()->assertDontSee('Pending test text');
        $grant->update(['is_active' => true]);
        $other = $this->moderator('az');
        $this->actingAs($other)->withSession($this->verifiedStaffSession($other))
            ->get('/az/moderation/bulk-write')->assertOk()->assertViewMissing('token')->assertDontSee('Pending test text');
        $this->actingAs($user)->withSession($this->verifiedStaffSession($user));
        $this->assertDatabaseCount('confessions', 0);
        $this->post('/az/moderation/bulk-write/publish', ['preview' => $token])->assertCreated();
        $this->get('/az/moderation/bulk-write')->assertOk()->assertViewMissing('token');
        $this->assertDatabaseCount('confessions', 1);
        $this->assertFalse(DB::table('cache')->where('key', 'like', '%moderation:bulk-preview:%')->exists());
    }

    public function test_mfa_renewal_cannot_extend_the_original_bulk_preview_expiry(): void
    {
        $user = $this->moderator('az');
        $mfa = app(ModeratorMfaService::class);
        $secret = $mfa->decryptSecret($user->moderatorMfa()->value('secret_ciphertext'));
        $preview = $this->actingAs($user)->withSession($this->verifiedStaffSession($user))
            ->post('/az/moderation/bulk-write/preview', [
                'csv' => "locale,category,title,body\naz,family,Expiring batch,Pending test text",
                'age_confirmed' => 1,
            ])->assertOk();
        $token = $preview->viewData('token');
        $this->withSession(['moderator.mfa_verified_at' => now()->subHours(config('moderation.mfa_session_hours'))->timestamp])
            ->post('/az/moderation/bulk-write/publish', ['preview' => $token])->assertStatus(303);
        $this->travel((int) config('moderation.bulk.preview_minutes') + 1)->minutes();
        $this->post('/az/moderation/mfa/verify', ['code' => $mfa->codeForCounter($secret, intdiv(time(), 30))])
            ->assertRedirect('/az/moderation/bulk-write');
        $this->get('/az/moderation/bulk-write')->assertUnprocessable()->assertViewMissing('token')->assertDontSee('Pending test text');
        $this->post('/az/moderation/bulk-write/publish', ['preview' => $token])->assertUnprocessable();
        $this->assertDatabaseCount('confessions', 0);
    }

    public function test_staff_locale_switch_keeps_safe_routes_and_filters(): void
    {
        $user = $this->moderator('*');
        $confession = $this->pendingConfession('az');
        $revision = $confession->revisions()->firstOrFail();
        $this->actingAs($user)->withSession($this->verifiedStaffSession($user));
        foreach ([
            '/moderation/settings' => '/moderation/settings',
            '/moderation/bulk-write' => '/moderation/bulk-write',
            '/moderation/audit?type=confession&unknown=private' => '/moderation/audit?type=confession',
            '/moderation/reports?state=resolved&priority=legal' => '/moderation/reports?state=resolved&priority=legal',
            '/moderation/confessions/'.$confession->id.'?revision_id='.$revision->id => '/moderation/confessions/'.$confession->id.'?revision_id='.$revision->id,
            '/moderation/settings/update' => '',
            '/moderation/audit?type[]=confession&page=0' => '/moderation/audit',
        ] as $origin => $destination) {
            $this->post('/az/language', ['locale' => 'de', 'return_to' => '/az'.$origin])
                ->assertStatus(303)->assertRedirect('/de'.$destination);
        }
    }

    public function test_totp_step_cannot_be_replayed(): void
    {
        $service = app(ModeratorMfaService::class);
        $secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
        $counter = intdiv(time(), 30);
        $code = $service->codeForCounter($secret, $counter);
        $this->assertSame($counter, $service->matchingCounter($secret, $code, $counter - 1, $counter * 30));
        $this->assertNull($service->matchingCounter($secret, $code, $counter, $counter * 30));
    }

    public function test_moderator_queue_and_private_headers_require_fresh_mfa_and_never_cross_language_grants(): void
    {
        $confession = $this->pendingConfession('az');
        $az = $this->moderator('az');
        $this->actingAs($az)->withSession($this->verifiedStaffSession($az))->get('/az/moderation')
            ->assertOk()
            ->assertSee('Synthetic pending title')
            ->assertSeeInOrder(['class="site-header"', 'class="workspace-account"', 'class="header-actions"', 'class="moderation-workspace"'], false)
            ->assertSee('data-moderation-menu="(max-width: 900px)"', false)
            ->assertSee(Vite::asset('resources/css/staff.css'))
            ->assertSee('aria-current="page"', false)
            ->assertDontSee('reader-consent-banner')
            ->assertHeader('X-Robots-Tag', 'noindex, nofollow, noarchive')
            ->assertHeader('Referrer-Policy', 'no-referrer');
        $this->assertStringContainsString('no-store', (string) $this->get('/az/moderation')->headers->get('Cache-Control'));

        $otherLanguageConfession = $this->pendingConfession('en');
        $this->actingAs($az)->withSession($this->verifiedStaffSession($az))
            ->get('/az/moderation/confessions/'.$otherLanguageConfession->id)->assertNotFound();
        $this->actingAs($az)->withSession(['moderator.mfa_verified_at' => now()->subHours(config('moderation.mfa_session_hours'))->timestamp, 'moderator.mfa_user_id' => $az->id])
            ->get('/az/moderation')->assertRedirect('/az/moderation/mfa/challenge');

        $admin = User::factory()->create();
        ModeratorGrant::query()->create(['user_id' => $admin->id, 'role' => 'admin', 'locale' => '*', 'reason' => 'synthetic admin grant']);
        ModeratorMfa::query()->create([
            'user_id' => $admin->id,
            'secret_ciphertext' => app(ModeratorMfaService::class)->encryptSecret('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'),
            'confirmed_at' => now(),
            'last_used_counter' => 1,
        ]);
        $this->actingAs($admin)->withSession($this->verifiedStaffSession($admin))->get('/az/moderation/confessions/'.$confession->id)
            ->assertOk();
        $this->get('/az/moderation/confessions/'.$otherLanguageConfession->id)->assertOk();
    }

    public function test_moderator_can_submit_a_private_account_owned_confession_from_the_workspace(): void
    {
        $moderator = $this->moderator('az');
        $this->actingAs($moderator)->get('/az/moderation/write')->assertRedirect('/az/moderation/mfa/challenge');
        $this->actingAs($moderator)->post('/az/moderation/write', [])->assertRedirect('/az/moderation/mfa/challenge');
        $this->assertDatabaseCount('confessions', 0);
        $this->actingAs($moderator)->withSession($this->verifiedStaffSession($moderator));
        $page = $this->get('/az/moderation/write')->assertOk()
            ->assertSee('action="'.route('moderation.confessions.store', ['locale' => 'az']).'"', false)
            ->assertSee('name="age_confirmed"', false)
            ->assertDontSee('reader-consent-banner');
        $this->assertStringContainsString('no-store', (string) $page->headers->get('Cache-Control'));
        $this->get('/az/moderation')->assertOk()->assertSee('/az/moderation/write', false);

        $payload = [
            'title' => 'Synthetic moderator story',
            'body' => 'This is synthetic text for the moderation queue.',
            'category_key' => 'family',
            'age_confirmed' => '1',
            'idempotency_key' => str_repeat('m', 43),
        ];
        $this->post('/az/moderation/write', array_merge($payload, ['title' => '']))->assertRedirect('/az/moderation/write')->assertSessionHasErrors('title');
        $this->post('/az/moderation/write', [...$payload, 'content_locale' => 'tr'])->assertNotFound();
        $this->post('/az/moderation/write', $payload)->assertCreated()
            ->assertViewIs('moderation.confession-submitted')
            ->assertDontSee(__('guest.write_recovery_title'));

        $confession = Confession::query()->firstOrFail();
        $this->assertSame('public', $confession->status);
        $this->assertSame('approved', $confession->revisions()->firstOrFail()->status);
        $this->assertDatabaseHas('moderation_audits', ['target_type' => 'confession', 'target_key' => (string) $confession->id, 'decision' => 'approve']);
        $this->assertSame($moderator->id, $confession->ownership()->firstOrFail()->user_id);
        $this->get('/az/my')->assertOk()->assertSee('Synthetic moderator story');
        $this->withSession($this->verifiedStaffSession($moderator))->get('/az/moderation?state=public')->assertOk()->assertSee('Synthetic moderator story');
    }

    public function test_ten_moderator_submissions_keep_one_account_but_receive_distinct_public_codes(): void
    {
        config(['lavbe.rate_limits.actions.guest_submission.attempts' => 20]);
        $moderator = $this->moderator('az');
        $this->actingAs($moderator)->withSession($this->verifiedStaffSession($moderator));

        for ($number = 0; $number < 10; $number++) {
            $this->post('/az/moderation/write', [
                'title' => 'Synthetic moderator title '.$number,
                'body' => 'Synthetic private confession '.$number,
                'category_key' => 'family',
                'age_confirmed' => '1',
                'idempotency_key' => 'submission-key-'.str_pad((string) $number, 32, 'x'),
            ])->assertCreated();
        }

        $this->assertSame(10, Confession::query()->count());
        $this->assertSame(10, Confession::query()->distinct()->count('author_alias'));
        $this->assertSame(10, ConfessionOwnership::query()->where('user_id', $moderator->id)->count());
    }

    public function test_moderator_write_language_switch_stays_on_the_private_composer(): void
    {
        $moderator = $this->moderator('az');
        $this->actingAs($moderator)->withSession($this->verifiedStaffSession($moderator))
            ->post('/az/language', ['locale' => 'tr', 'return_to' => '/az/moderation/write'])
            ->assertStatus(303)
            ->assertRedirect('/tr/moderation/write');

        $page = $this->get('/tr/moderation/write')->assertOk()
            ->assertSee('action="'.route('moderation.confessions.store', ['locale' => 'tr']).'"', false)
            ->assertSee('name="return_to" value="/tr/moderation/write"', false)
            ->assertViewHas('defaultContentLocale', 'az')
            ->assertViewHas('contentLanguages', fn ($languages) => array_column($languages, 'code') === ['az'])
            ->assertHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
        $this->assertStringContainsString('no-store', (string) $page->headers->get('Cache-Control'));
    }

    public function test_moderation_corrects_language_only_on_first_publication_and_with_both_grants(): void
    {
        $actor = $this->moderator('az');
        $story = $this->pendingConfession('az');
        $revision = $story->revisions()->firstOrFail();
        $this->actingAs($actor)->withSession($this->verifiedStaffSession($actor));
        $path = '/az/moderation/confessions/'.$story->id;
        $payload = [...$this->decisionPayload($story, $revision, 'approve'), 'content_locale' => 'tr'];
        $this->get($path)->assertOk()->assertDontSee('name="content_locale"', false);
        $this->post($path.'/decision', $payload)->assertNotFound();
        $this->assertSame('az', $story->fresh()->locale);
        $this->assertDatabaseCount('moderation_outbox', 0);

        ModeratorGrant::query()->create(['user_id' => $actor->id, 'role' => 'moderator', 'locale' => 'tr', 'reason' => 'synthetic second language grant']);
        $this->get($path)->assertOk()->assertSee('name="content_locale"', false);
        $this->post($path.'/decision', $payload)->assertRedirect('/az/moderation/');
        $this->post($path.'/decision', $payload)->assertRedirect('/az/moderation/');
        $this->assertSame('tr', $story->fresh()->locale);
        $this->assertDatabaseCount('moderation_outbox', 1);
        $this->assertDatabaseHas('moderation_outbox', ['event_type' => 'publish', 'locale' => 'tr']);
        $audit = ModerationAudit::query()->sole();
        $this->assertSame('az', $audit->grant_snapshot['previous_content_locale']);
        $this->assertSame('tr', $audit->grant_snapshot['new_content_locale']);
        $this->get('/az/confession/'.$story->public_id)->assertNotFound();
        $this->get('/tr/confession/'.$story->public_id)->assertOk();
        $this->assertStringContainsString('/tr/confession/'.$story->public_id, $this->get('/tr/sitemap-1.xml')->streamedContent());

        $next = $story->revisions()->create(['revision' => 2, 'title' => 'Synthetic revision', 'body' => 'Synthetic change', 'category_key' => 'family', 'status' => 'pending']);
        $this->post($path.'/decision', [...$this->decisionPayload($story->fresh(), $next, 'approve'), 'content_locale' => 'az'])->assertConflict();
        $this->assertSame('tr', $story->fresh()->locale);
        $this->assertSame('pending', $next->fresh()->status);
    }

    public function test_approval_publishes_only_the_selected_pending_revision_and_records_redacted_audit_and_outbox(): void
    {
        $user = $this->moderator('az');
        $confession = $this->pendingConfession('az');
        $revision = $confession->revisions()->firstOrFail();
        $this->actingAs($user)->withSession($this->verifiedStaffSession($user))
            ->post('/az/moderation/confessions/'.$confession->id.'/decision', $this->decisionPayload($confession, $revision, 'approve'))
            ->assertRedirect('/az/moderation/');

        $confession->refresh();
        $revision->refresh();
        $this->assertSame('public', $confession->status);
        $this->assertSame($revision->id, $confession->public_revision_id);
        $this->assertSame('Synthetic pending confession', $confession->body);
        $this->assertSame('approved', $revision->status);
        $this->assertTrue($confession->ever_public);
        $this->assertDatabaseHas('moderation_audits', ['decision' => 'approve', 'target_public_id' => $confession->public_id]);
        $this->assertDatabaseHas('moderation_outbox', ['event_type' => 'publish', 'visibility_version' => 2]);
        $audit = ModerationAudit::query()->where('decision', 'approve')->firstOrFail();
        $this->assertStringNotContainsString('Synthetic pending confession', json_encode($audit->getAttributes()));
        $this->get('/az/')->assertSee('Synthetic pending confession');
    }

    public function test_stale_moderator_tab_and_changed_idempotent_replay_are_rejected_without_side_effects(): void
    {
        $user = $this->moderator('az');
        $confession = $this->pendingConfession('az');
        $revision = $confession->revisions()->firstOrFail();
        $payload = $this->decisionPayload($confession, $revision, 'request_changes');
        $payload['author_message'] = 'Please remove identifying details.';
        $this->actingAs($user)->withSession($this->verifiedStaffSession($user))
            ->post('/az/moderation/confessions/'.$confession->id.'/decision', $payload)->assertRedirect('/az/moderation/');
        $this->assertSame('unpublished', $confession->fresh()->status);
        $this->assertSame('changes_requested', $revision->fresh()->status);
        $this->post('/az/moderation/confessions/'.$confession->id.'/decision', $payload)->assertRedirect('/az/moderation/');
        $payload['decision'] = 'reject';
        $this->post('/az/moderation/confessions/'.$confession->id.'/decision', $payload)->assertStatus(409);
        $this->assertSame(1, ModerationAudit::query()->where('target_public_id', $confession->public_id)->count());
        $this->assertSame(2, $confession->fresh()->lock_version);
    }

    public function test_owner_withdraw_cancels_pending_revision_and_makes_old_approval_stale(): void
    {
        $this->post('/az/write', [
            'idempotency_key' => 'submission-key-'.str_repeat('w', 32),
            'title' => 'Synthetic pending title',
            'body' => 'Synthetic pending confession',
            'category_key' => 'family',
            'age_confirmed' => '1',
        ])->assertCreated();
        $confession = Confession::query()->firstOrFail();
        $revision = $confession->revisions()->firstOrFail();
        $ownerSessionId = session()->getId();
        $request = Request::create('/az/my/'.$confession->public_id.'/withdraw', 'POST', [
            'expected_lock_version' => 1,
            'idempotency_key' => str_repeat('a', 32),
            'confirm_withdraw' => '1',
        ]);
        $ownerSession = new Store('test-owner-session', new ArraySessionHandler(120));
        $ownerSession->setId($ownerSessionId);
        $ownerSession->start();
        $request->setLaravelSession($ownerSession);
        $this->assertSame(302, app(GuestConfessionController::class)->withdraw($request, 'az', $confession->public_id)->getStatusCode());

        $confession->refresh();
        $this->assertSame('withdrawn', $confession->status);
        $this->assertSame('cancelled', $revision->fresh()->status);
        $this->assertSame(2, $confession->lock_version);
        $this->assertDatabaseHas('moderation_outbox', ['event_type' => 'withdraw', 'visibility_version' => 2]);

        $moderator = $this->moderator('az');
        $this->postDecision($moderator, $confession, $revision, 'approve')->assertStatus(409);
    }

    public function test_owner_withdrawal_closes_a_public_confession_even_from_an_older_status_view(): void
    {
        $this->post('/az/write', [
            'idempotency_key' => 'submission-key-'.str_repeat('q', 32),
            'title' => 'Synthetic pending title',
            'body' => 'Synthetic pending confession',
            'category_key' => 'family',
            'age_confirmed' => '1',
        ])->assertCreated();
        $confession = Confession::query()->firstOrFail();
        $revision = $confession->revisions()->firstOrFail();
        $ownerSessionId = session()->getId();
        $moderator = $this->moderator('az');
        $this->approve($moderator, $confession, $revision);
        $confession->refresh();
        $this->assertSame('public', $confession->status);
        $this->assertSame(2, $confession->lock_version);

        $request = Request::create('/az/my/'.$confession->public_id.'/withdraw', 'POST', [
            'expected_lock_version' => 1,
            'idempotency_key' => str_repeat('d', 32),
            'confirm_withdraw' => '1',
        ]);
        $ownerSession = new Store('test-owner-session', new ArraySessionHandler(120));
        $ownerSession->setId($ownerSessionId);
        $ownerSession->start();
        $request->setLaravelSession($ownerSession);

        $this->assertSame(302, app(GuestConfessionController::class)->withdraw($request, 'az', $confession->public_id)->getStatusCode());
        $this->assertSame('withdrawn', $confession->fresh()->status);
        $this->assertDatabaseHas('moderation_outbox', ['event_type' => 'withdraw', 'visibility_version' => 3]);
    }

    public function test_hide_restore_and_terminal_delete_update_visibility_atomically(): void
    {
        $user = $this->moderator('az');
        $confession = $this->pendingConfession('az');
        $revision = $confession->revisions()->firstOrFail();
        $this->approve($user, $confession, $revision);

        $confession->refresh();
        $this->postDecision($user, $confession, $revision, 'hide')->assertRedirect('/az/moderation/');
        $confession->refresh();
        $this->assertSame('hidden', $confession->status);
        $this->assertSame(3, $confession->visibility_version);

        $this->postDecision($user, $confession, $revision, 'restore', ['restore_reviewed' => '1'])->assertRedirect('/az/moderation/');
        $confession->refresh();
        $this->assertSame('public', $confession->status);
        $this->assertSame(4, $confession->visibility_version);

        $this->postDecision($user, $confession, $revision, 'terminal_delete', [
            'reason_code' => 'legal', 'confirm_terminal_delete' => '1',
        ])->assertNotFound();
        ModeratorGrant::query()->create(['user_id' => $user->id, 'role' => 'admin', 'locale' => '*', 'reason' => 'synthetic admin']);
        $this->postDecision($user, $confession, $revision, 'terminal_delete', [
            'reason_code' => 'legal', 'confirm_terminal_delete' => '1',
        ])->assertRedirect('/az/moderation/');
        $confession->refresh();
        $this->assertSame('deleted', $confession->status);
        $this->assertSame('', $confession->body);
        $this->assertNull($confession->public_revision_id);
        $this->assertSame(0, $confession->revisions()->count());
        $this->assertDatabaseHas('moderation_outbox', ['event_type' => 'terminal_delete', 'visibility_version' => 5]);
    }

    public function test_admin_grants_are_explicitly_language_scoped_and_audited(): void
    {
        $adminUser = User::factory()->create();
        ModeratorGrant::query()->create(['user_id' => $adminUser->id, 'role' => 'admin', 'locale' => '*', 'reason' => 'synthetic admin grant']);
        ModeratorMfa::query()->create([
            'user_id' => $adminUser->id,
            'secret_ciphertext' => app(ModeratorMfaService::class)->encryptSecret('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'),
            'confirmed_at' => now(),
            'last_used_counter' => 1,
        ]);
        $this->actingAs($adminUser)->withSession($this->verifiedStaffSession($adminUser));
        $reader = User::factory()->create();
        $this->post('/az/moderation/grants/search', ['user_search' => $reader->email])
            ->assertOk()->assertViewHas('users', fn ($users) => $users->isEmpty());
        $this->post('/az/moderation/grants', [
            'user_id' => $reader->id, 'role' => 'moderator', 'locale' => 'az',
            'reason' => 'Synthetic reader assignment', 'idempotency_key' => str_repeat('e', 32),
        ])->assertNotFound();
        $target = User::factory()->create(['staff_enrolled_at' => now()]);
        $this->post('/az/moderation/grants/search', ['user_search' => $target->email])
            ->assertOk()->assertSee($target->email);
        $this->assertDatabaseCount('moderator_grants', 1);
        $this->post('/az/moderation/grants', [
            'user_id' => $target->id,
            'role' => 'moderator',
            'locale' => 'az',
            'reason' => 'Synthetic language assignment',
            'idempotency_key' => str_repeat('b', 32),
        ])->assertRedirect('/az/moderation/grants');
        $this->assertDatabaseHas('moderator_grants', ['user_id' => $target->id, 'role' => 'moderator', 'locale' => 'az', 'is_active' => 1]);
        $this->assertDatabaseHas('moderation_audits', ['decision' => 'grant', 'target_key' => (string) $target->id]);
        $targetGrant = ModeratorGrant::query()->where('user_id', $target->id)->firstOrFail();
        $this->get('/az/moderation/grants')->assertOk()
            ->assertSee('class="moderation-grants-grid"', false)
            ->assertSee('for="revoke-reason-'.$targetGrant->id.'"', false)
            ->assertSee('id="revoke-reason-'.$targetGrant->id.'"', false)
            ->assertSee('id="reason"', false);
        config(['lavbe.pagination.moderation' => 1]);
        $this->get('/az/moderation/grants')->assertOk()
            ->assertSee('action="'.route('moderation.grants.search', ['locale' => 'az']).'"', false);

        $this->post('/az/moderation/grants', [
            'user_id' => $adminUser->id,
            'role' => 'moderator',
            'locale' => 'en',
            'reason' => 'Self assignment attempt',
            'idempotency_key' => str_repeat('c', 32),
        ])->assertForbidden();
    }

    private function moderator(string $locale, bool $confirmed = true): User
    {
        $user = User::factory()->create();
        ModeratorGrant::query()->create([
            'user_id' => $user->id,
            'role' => 'moderator',
            'locale' => $locale,
            'reason' => 'Synthetic test grant',
        ]);
        if ($confirmed) {
            ModeratorMfa::query()->create([
                'user_id' => $user->id,
                'secret_ciphertext' => app(ModeratorMfaService::class)->encryptSecret(app(ModeratorMfaService::class)->newSecret()),
                'confirmed_at' => now(),
                'last_counter' => intdiv(time(), 30) - 1,
            ]);
        }

        return $user;
    }

    private function pendingConfession(string $locale): Confession
    {
        $confession = Confession::query()->create([
            'locale' => $locale,
            'status' => 'unpublished',
            'title' => '',
            'body' => '',
            'public_id' => (string) Str::uuid(),
            'author_alias' => AuthorAlias::generate(),
            'lock_version' => 1,
            'visibility_version' => 1,
        ]);
        $confession->revisions()->create([
            'revision' => 1,
            'title' => 'Synthetic pending title',
            'body' => 'Synthetic pending confession',
            'category_key' => 'family',
            'status' => 'pending',
        ]);

        return $confession;
    }

    private function decisionPayload(Confession $confession, ConfessionRevision $revision, string $decision): array
    {
        return [
            'revision_id' => $revision->id,
            'expected_lock_version' => $confession->lock_version,
            'decision' => $decision,
            'reason_code' => $decision === 'approve' ? 'acceptable' : 'privacy',
            'idempotency_key' => bin2hex(random_bytes(16)),
        ];
    }

    private function approve(User $user, Confession $confession, ConfessionRevision $revision): void
    {
        $this->actingAs($user)->withSession($this->verifiedStaffSession($user))
            ->post('/az/moderation/confessions/'.$confession->id.'/decision', $this->decisionPayload($confession, $revision, 'approve'))
            ->assertRedirect('/az/moderation/');
    }

    private function postDecision(User $user, Confession $confession, ConfessionRevision $revision, string $decision, array $extra = []): TestResponse
    {
        return $this->actingAs($user)->withSession($this->verifiedStaffSession($user))
            ->post('/az/moderation/confessions/'.$confession->id.'/decision', array_merge($this->decisionPayload($confession, $revision, $decision), $extra));
    }
}
