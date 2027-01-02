<?php

namespace Tests\Feature;

use App\Http\Controllers\GuestConfessionController;
use App\Models\Confession;
use App\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Session\ArraySessionHandler;
use Illuminate\Session\Store;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpFoundation\Response;
use Tests\TestCase;

class GuestConfessionTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config(['session.driver' => 'array']);
        Cache::flush();
    }

    public function test_guest_content_language_is_independent_of_interface_and_idempotent(): void
    {
        $payload = [
            'title' => 'Uma história em português',
            'body' => 'Nunca contei a ninguém o quanto senti falta da minha família.',
            'content_locale' => 'pt-BR',
            'age_confirmed' => '1',
            'idempotency_key' => str_repeat('z', 43),
        ];

        $this->post('/az/write', [...$payload, 'content_locale' => 'pt-PT'])
            ->assertRedirect('/az/write')
            ->assertSessionHasErrors('content_locale');
        $this->assertDatabaseCount('confessions', 0);
        $this->post('/az/write', $payload)->assertCreated()->assertSee('Português');
        $this->withCookie(config('session.cookie'), session()->getId());
        $this->post('/en/write', $payload)->assertOk()->assertViewIs('confessions.duplicate');
        $this->post('/az/write', [...$payload, 'content_locale' => 'az'])->assertConflict();
        $this->assertDatabaseCount('confessions', 1);
        $this->assertDatabaseHas('confessions', ['locale' => 'pt-BR', 'status' => 'unpublished']);
    }

    public function test_title_is_required_and_optional_author_name_stays_in_pending_revision(): void
    {
        $payload = $this->payload();
        unset($payload['title']);
        $this->from('/az/write')->post('/az/write', $payload)->assertRedirect('/az/write')->assertSessionHasErrors('title');
        $payload = $this->payload('submission-key-'.str_repeat('n', 32));
        $payload['author_display_name'] = 'Nigar Məmmədova';
        $response = $this->post('/az/write', $payload)->assertCreated();
        $story = Confession::query()->firstOrFail();
        $this->assertNull($story->ownership()->firstOrFail()->user_id);
        $this->assertSame('Synthetic title', $story->revisions()->firstOrFail()->title);
        $this->assertSame('Nigar Məmmədova', $story->revisions()->firstOrFail()->author_display_name);
        $response->assertDontSee('Nigar Məmmədova');
        $this->assertTrue(str_contains($response->getContent(), __('guest.write_signature_named')));
        $this->assertFalse(str_contains($response->getContent(), __('guest.write_signature_anonymous')));
    }

    public function test_public_submission_is_guest_owned_even_with_an_authenticated_session(): void
    {
        $user = User::factory()->create(['email_verified_at' => now()]);
        $this->actingAs($user)->post('/az/write', $this->payload())->assertCreated()
            ->assertSee(__('guest.write_recovery_title'));
        $confession = Confession::query()->firstOrFail();
        $this->assertNull($confession->ownership()->firstOrFail()->user_id);
        $this->withCookie(config('session.cookie'), session()->getId())->get('/az/my')->assertOk()->assertSee('Synthetic title');
    }

    public function test_confession_author_code_has_a_database_unique_constraint(): void
    {
        $first = Confession::factory()->create();

        $this->expectException(QueryException::class);
        Confession::factory()->create(['author_alias' => $first->author_alias]);
    }

    public function test_title_error_returns_focus_and_body_limit_is_not_restricted_by_utf16_maxlength(): void
    {
        $payload = $this->payload();
        unset($payload['title']);
        $this->from('/az/write')->post('/az/write', $payload)->assertRedirect('/az/write')->assertSessionHasErrors('title');

        $page = $this->get('/az/write')->assertOk()->assertSee('id="title"', false)->assertSee('autofocus', false)
            ->assertSee($payload['body'])->assertSee('data-max="'.config('lavbe.limits.confession_body').'"', false)
            ->assertDontSee('maxlength="'.config('lavbe.limits.confession_body').'"', false);
        $this->assertStringContainsString('no-store', (string) $page->headers->get('Cache-Control'));
    }

    public function test_write_form_is_localized_private_and_keeps_idempotency_out_of_the_url(): void
    {
        $response = $this->get('/az/write')
            ->assertOk()
            ->assertSee('Etiraf yaz')
            ->assertSee('data-draft-opt-in disabled', false)
            ->assertSee('data-draft-clear disabled', false)
            ->assertSee(__('notebook.draft_unavailable'))
            ->assertSee('name="idempotency_key"', false)
            ->assertSee('name="age_confirmed"', false)
            ->assertHeader('X-Robots-Tag', 'noindex, nofollow, noarchive')
            ->assertHeader('Referrer-Policy', 'no-referrer');
        $this->assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'));

        $this->assertStringNotContainsString('idempotency_key=', (string) $response->headers->get('Location'));

        $this->get('/pt-br/write')->assertOk()->assertSee('Escreva um desabafo');
    }

    public function test_write_rules_link_keeps_a_standalone_fallback_and_renders_the_same_copy_in_the_dialog(): void
    {
        foreach (['az' => 'az', 'pt-br' => 'pt-BR'] as $segment => $code) {
            $copy = __('legal.community', [], $code);
            $this->get('/'.$segment.'/write')->assertOk()
                ->assertSee('data-dialog-open="community-rules-dialog"', false)
                ->assertSee('id="community-rules-dialog"', false)
                ->assertSee('/'.$segment.'/legal/community')
                ->assertSee($copy['body'])
                ->assertSee($copy['sections'][0]['heading']);
            $this->get('/'.$segment.'/legal/community')->assertOk()->assertSee($copy['body'])->assertSee($copy['sections'][0]['heading']);
        }
    }

    public function test_remembered_device_uses_a_secure_http_only_cookie_only_when_selected(): void
    {
        config(['session.secure' => true]);
        $payload = $this->payload('submission-key-'.str_repeat('m', 32));
        $payload['remember_device'] = '1';
        $response = $this->call('POST', 'https://localhost/az/write', $payload)->assertCreated();
        $confession = Confession::query()->firstOrFail();
        $this->assertNull(collect($response->headers->getCookies())->first(fn ($cookie) => $cookie->getName() === 'lavbe_owner_'.$confession->public_id));

        $sessionCookie = collect($response->headers->getCookies())->first(fn ($candidate) => $candidate->getName() === config('session.cookie'));
        $this->assertNotNull($sessionCookie);
        $this->assertTrue($sessionCookie->isSecure());
        $this->assertTrue($sessionCookie->isHttpOnly());
        $this->assertSame('lax', $sessionCookie->getSameSite());
        $deviceCookie = collect($response->headers->getCookies())->first(fn ($candidate) => $candidate->getName() === 'lavbe_device');
        $this->assertNotNull($deviceCookie);
        $this->assertTrue($deviceCookie->isHttpOnly());
        $this->assertTrue($deviceCookie->isSecure());
        $this->assertNotSame($deviceCookie->getValue(), Confession::query()->firstOrFail()->ownership->device_token_hash);
    }

    public function test_forget_device_revokes_device_and_legacy_owner_credentials_but_preserves_recovery(): void
    {
        $payload = $this->payload('submission-key-'.str_repeat('q', 32));
        $payload['remember_device'] = '1';
        $response = $this->post('/az/write', $payload)->assertCreated();
        $confession = Confession::query()->firstOrFail()->load('ownership');
        $deviceCookie = $response->getCookie('lavbe_device');
        $this->assertNotNull($deviceCookie);
        $recoveryHash = $confession->ownership->recovery_token_hash;
        $legacyToken = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
        $confession->ownership->forceFill([
            'owner_token_hash' => hash_hmac('sha256', $legacyToken, (string) config('app.key')),
        ])->save();

        $forget = $this->withCookie('lavbe_device', $deviceCookie->getValue())
            ->withCookie('lavbe_owner_'.$confession->public_id, $legacyToken)
            ->post('/az/my/device/forget')
            ->assertRedirect('/az/my/device')
            ->assertHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');

        $this->assertNotNull(collect($forget->headers->getCookies())->first(fn ($cookie) => $cookie->getName() === 'lavbe_device' && $cookie->getExpiresTime() < time()));
        $confession->refresh()->load('ownership');
        $this->assertNull($confession->ownership->device_token_hash);
        $this->assertNotSame(hash_hmac('sha256', $legacyToken, (string) config('app.key')), $confession->ownership->owner_token_hash);
        $this->assertSame($recoveryHash, $confession->ownership->recovery_token_hash);
        $this->withCookie('lavbe_device', $deviceCookie->getValue())->get('/az/my/'.$confession->public_id)->assertNotFound();
        $this->withCookie('lavbe_owner_'.$confession->public_id, $legacyToken)->get('/az/my/'.$confession->public_id)->assertNotFound();
    }

    public function test_remembered_device_lists_only_its_own_confessions_and_device_credential_can_manage_them(): void
    {
        $created = $this->post('/az/write', $this->payload('submission-key-'.str_repeat('d', 32)) + ['remember_device' => '1'])->assertCreated();
        $first = Confession::query()->firstOrFail()->load('ownership');
        $deviceToken = $created->getCookie('lavbe_device')->getValue();
        $this->withCookie('lavbe_device', $deviceToken)->post('/az/write', $this->payload('submission-key-'.str_repeat('e', 32)) + ['remember_device' => '1'])
            ->assertCreated();
        $second = Confession::query()->whereKeyNot($first->id)->firstOrFail()->load('ownership');
        $unrelated = Confession::factory()->create(['locale' => 'az', 'title' => 'Unrelated private story']);

        $this->withCookie('lavbe_device', $deviceToken)->get('/az/my/device')
            ->assertOk()->assertSee('Synthetic title')->assertSee('Baxış gözləyir')->assertDontSee('Unrelated private story')
            ->assertSee('/az/my/'.$first->public_id, false)
            ->assertSeeInOrder(['class="device-confession-list"', '<details class="device-access">'], false)
            ->assertHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
        $this->get('/az/my/'.$first->public_id)->assertOk()->assertSee('A synthetic private confession');

        $this->app['session']->invalidate();
        $otherDeviceToken = rtrim(strtr(base64_encode(hash_hmac('sha256', 'remembered-device|'.'another-device-key-'.str_repeat('z', 32), (string) config('app.key'), true)), '+/', '-_'), '=');
        $this->withCookie('lavbe_device', $otherDeviceToken)->get('/az/my/device')->assertDontSee('Synthetic title');
        $this->assertNull($unrelated->ownership()->value('device_token_hash'));
        $this->assertSame($first->ownership->device_token_hash, $second->ownership->device_token_hash);
    }

    public function test_empty_device_page_offers_writing_and_private_recovery_without_accounts(): void
    {
        $this->get('/az/my/device')
            ->assertOk()
            ->assertSee(__('guest.device_empty'))
            ->assertSeeInOrder(['class="empty-state device-empty"', '/az/write', 'class="device-page-actions"', '/az/my/recover'], false)
            ->assertDontSee('/az/account/', false)
            ->assertDontSee('<details class="device-access">', false);
    }

    public function test_write_form_explains_publication_and_search_visibility(): void
    {
        $this->get('/az/write')->assertOk()
            ->assertSeeInOrder([
                'Yazını əvvəlcə moderator oxuyur.',
                'Təsdiqlənsə, hamıya açıq olur və axtarışda görünə bilər.',
                '<textarea',
            ], false);
    }

    public function test_write_rate_limit_returns_a_localized_private_response(): void
    {
        for ($attempt = 0; $attempt < 10; $attempt++) {
            $this->post('/az/write', $this->payload('submission-key-'.str_pad((string) $attempt, 32, 'r')))
                ->assertCreated();
        }

        $response = $this->post('/az/write', $this->payload('submission-key-'.str_repeat('z', 32)))
            ->assertStatus(429)
            ->assertSee('Çox tez-tez sorğu göndərildi.');
        $this->assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'));
        $this->assertNotNull($response->headers->get('Retry-After'));
        $this->assertDatabaseCount('confessions', 10);
        $this->assertSame(10, Confession::query()->distinct()->count('author_alias'));
    }

    public function test_submission_creates_unpublished_pending_revision_and_is_absent_from_public_read_surfaces(): void
    {
        $response = $this->post('/az/write', $this->payload());
        $response->assertCreated()->assertSee('Lavbe #');
        $html = $response->getContent();
        $this->assertTrue(str_contains($html, __('guest.write_signature_anonymous')));
        $this->assertFalse(str_contains($html, __('guest.write_signature_named')));
        $this->assertTrue(str_contains($html, 'data-copy-recovery hidden'));
        $this->assertTrue(strpos($html, 'data-copy-recovery') < strpos($html, __('guest.write_owner_link')));
        $this->assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'));
        $ownerSessionId = session()->getId();

        $confession = Confession::query()->with(['revisions', 'ownership'])->firstOrFail();
        $this->assertSame('unpublished', $confession->status);
        $this->assertNull($confession->published_at);
        $this->assertSame('', $confession->title);
        $this->assertSame('', $confession->body);
        $this->assertSame('pending', $confession->revisions->first()->status);
        $this->assertSame('A synthetic private confession', $confession->revisions->first()->body);
        $this->assertSame(15, mb_strlen($confession->author_alias, 'UTF-8'));
        preg_match('/<code dir="ltr">([A-Za-z0-9_-]{43})<\/code>/', $response->getContent(), $secretMatch);
        $this->assertSame(hash_hmac('sha256', $secretMatch[1], (string) config('app.key')), $confession->ownership->recovery_token_hash);
        $this->assertSame(hash_hmac('sha256', session()->getId(), (string) config('app.key')), $confession->ownership->session_token_hash);
        $this->assertSame($confession->ownership->session_token_hash, $confession->ownership->owner_token_hash);

        $this->get('/az/')->assertOk()->assertDontSee('A synthetic private confession');
        $this->post('/az/search', ['q' => 'synthetic private'])->assertOk()->assertDontSee('A synthetic private confession');
        $ownerResponse = $this->statusForSession($confession->public_id, $ownerSessionId);
        $this->assertSame(200, $ownerResponse->getStatusCode());
        $this->assertStringContainsString('A synthetic private confession', $ownerResponse->getContent());
    }

    public function test_idempotent_replay_does_not_repeat_recovery_secret_and_changed_payload_conflicts(): void
    {
        $payload = $this->payload();
        $first = $this->post('/az/write', $payload)->assertCreated();
        preg_match('/<code dir="ltr">([A-Za-z0-9_-]{43})<\/code>/', $first->getContent(), $match);
        $this->assertNotEmpty($match[1] ?? null);
        $secret = $match[1];
        $confession = Confession::query()->with('ownership')->firstOrFail();
        $this->assertSame(hash_hmac('sha256', $secret, (string) config('app.key')), $confession->ownership->recovery_token_hash);
        $this->assertSame(hash_hmac('sha256', session()->getId(), (string) config('app.key')), $confession->ownership->session_token_hash);
        $this->assertSame($confession->ownership->session_token_hash, $confession->ownership->owner_token_hash);

        $owner = session()->getId();
        $this->withCookie(config('session.cookie'), str_repeat('f', 40))
            ->post('/az/write', $payload)->assertConflict()->assertDontSee($secret);
        $this->withCookie(config('session.cookie'), $owner);
        $this->post('/az/write', $payload)
            ->assertOk()
            ->assertSee('Bu göndəriş artıq qeydə alınıb')
            ->assertSee(__('ui.back', [], 'az'))
            ->assertDontSee($secret);
        $this->assertDatabaseCount('confessions', 1);

        $payload['body'] = 'A different synthetic payload';
        $this->post('/az/write', $payload)
            ->assertStatus(409)
            ->assertSee(__('guest.write_conflict_body'));
        $this->assertDatabaseCount('confessions', 1);
    }

    private function attemptForm(string $locale = 'az'): array
    {
        $form = $this->get('/'.$locale.'/write')->assertOk()->getContent();
        $this->assertSame(1, preg_match('/name="idempotency_key" value="([^"]+)"/', $form, $keys));
        $this->assertSame(1, preg_match('/data-draft-attempt="([^"]+)"/', $form, $attempts));
        $this->assertSame(1, preg_match('/data-draft-marker="([a-f0-9]{64})"/', $form, $markers));
        $this->assertFalse(str_contains($attempts[1], $keys[1]) || str_contains($attempts[1], session()->getId()));

        $this->withCookie(config('session.cookie'), session()->getId());

        return [$keys[1], $attempts[1], $markers[1]];
    }

    public function test_opted_in_retry_uses_the_original_result_after_reload_and_language_change(): void
    {
        [$key, $attempt] = $this->attemptForm();
        $original = $this->payload($key) + ['content_locale' => 'az'];
        $lost = $this->post('/az/write', $original)->assertCreated();
        $this->assertSame(1, preg_match('/<code dir="ltr">([A-Za-z0-9_-]{43})<\/code>/', $lost->getContent(), $secret));
        [$fresh, , $marker] = $this->attemptForm('fr');
        $this->assertTrue($fresh !== $key);
        $retry = ['draft_attempt' => $attempt, 'idempotency_key' => $fresh] + $original;
        $this->post('/fr/write', $retry)->assertOk()->assertViewIs('confessions.duplicate')
            ->assertSee('data-submission="'.$marker.'"', false)->assertDontSee($secret[1]);
        foreach (['title' => 'Different title', 'body' => 'Edited content', 'content_locale' => 'fr', 'author_display_name' => 'Synthetic name'] as $name => $value) {
            $this->post('/fr/write', [$name => $value] + $retry)->assertConflict()->assertDontSee('data-clear-confession-draft');
        }
        $this->assertDatabaseCount('confessions', 1);
        $this->assertDatabaseCount('confession_revisions', 1);
        $this->assertDatabaseCount('confession_ownerships', 1);
        $this->assertDatabaseHas('confessions', ['status' => 'unpublished', 'locale' => 'az']);
        // A valid attempt is never an ownership grant after revocation.
        Confession::query()->sole()->ownership()->update(['session_token_hash' => str_repeat('0', 64)]);
        $this->post('/fr/write', $retry)->assertConflict()->assertDontSee($secret[1]);
    }

    public function test_remembered_retry_after_a_lost_response_restores_access_in_a_new_session(): void
    {
        [$key, $attempt] = $this->attemptForm();
        $original = $this->payload($key) + ['content_locale' => 'az', 'remember_device' => '1'];
        $lost = $this->post('/az/write', $original)->assertCreated()->assertCookie('lavbe_device');
        $story = Confession::query()->sole();
        $before = $story->ownership->getAttributes();

        // Keep only the session from GET. Neither the body nor the cookie from the 201 arrived.
        [$fresh] = $this->attemptForm('fr');
        $this->assertTrue($fresh !== $key);
        $retry = ['draft_attempt' => $attempt, 'idempotency_key' => $fresh] + $original;
        $received = $this->post('/fr/write', $retry)->assertOk()->assertViewIs('confessions.duplicate')
            ->assertDontSee('recovery-code')->assertCookie('lavbe_device');
        $device = $received->getCookie('lavbe_device');
        $this->assertTrue($device->isHttpOnly() && $device->getExpiresTime() > time());
        $this->assertTrue(hash_equals($lost->getCookie('lavbe_device')->getValue(), $device->getValue()));
        $this->assertDatabaseCount('confessions', 1);
        $this->assertDatabaseCount('confession_revisions', 1);
        $this->assertDatabaseCount('confession_ownerships', 1);
        $this->assertTrue($story->ownership->fresh()->getAttributes() === $before);

        $this->withCookie(config('session.cookie'), str_repeat('b', 40));
        $this->get('/az/my/'.$story->public_id)->assertNotFound();
        $this->withCookie('lavbe_device', $device->getValue())->get('/fr/my')->assertOk()->assertSee($story->public_id);
        $this->get('/az/my/'.$story->public_id)->assertOk()->assertSee($original['body']);
    }

    public function test_device_retry_needs_both_choices_and_an_unchanged_submission_and_owner(): void
    {
        [$key, $attempt] = $this->attemptForm();
        $original = $this->payload($key);
        $this->post('/az/write', $original)->assertCreated()->assertCookieMissing('lavbe_device');
        [$fresh] = $this->attemptForm();
        $this->post('/az/write', ['idempotency_key' => $fresh, 'draft_attempt' => $attempt, 'remember_device' => '1'] + $original)
            ->assertOk()->assertCookieMissing('lavbe_device');
        $this->assertNull(Confession::query()->sole()->ownership->device_token_hash);

        [$key, $attempt] = $this->attemptForm();
        $original = $this->payload($key) + ['remember_device' => '1'];
        $lost = $this->post('/az/write', $original)->assertCreated()->assertCookie('lavbe_device');
        $this->assertSame(1, preg_match('/<code dir="ltr">([A-Za-z0-9_-]{43})<\/code>/', $lost->getContent(), $secret));
        [$fresh] = $this->attemptForm();
        $retry = ['idempotency_key' => $fresh, 'draft_attempt' => $attempt] + $this->payload($fresh);
        $this->post('/az/write', $retry)->assertOk()->assertCookieMissing('lavbe_device');
        $retry['remember_device'] = '1';
        $this->post('/az/write', ['body' => 'Changed synthetic body'] + $retry)->assertConflict()->assertCookieMissing('lavbe_device');
        $this->travel(7)->days();
        $this->post('/az/write', $retry)->assertConflict()->assertCookieMissing('lavbe_device');
        $this->travelBack();

        $owner = session()->getId();
        $this->withCookie(config('session.cookie'), str_repeat('f', 40));
        $this->post('/az/write', $retry)->assertConflict()->assertCookieMissing('lavbe_device');
        $this->post('/az/my/recover', ['recovery_code' => $secret[1]])->assertOk();
        $this->withCookie(config('session.cookie'), $owner);
        $this->post('/az/write', $retry)->assertConflict()->assertCookieMissing('lavbe_device');
        $this->assertDatabaseCount('confessions', 2);
    }

    public function test_same_form_retries_preserve_current_and_legacy_device_cookies_without_rebinding(): void
    {
        [$key, $attempt] = $this->attemptForm();
        $original = $this->payload($key) + ['remember_device' => '1'];
        $first = $this->post('/az/write', $original)->assertCreated()->getCookie('lavbe_device');
        $replay = $this->post('/az/write', $original)->assertOk()->getCookie('lavbe_device');
        $this->assertTrue(hash_equals($first->getValue(), $replay->getValue()));

        $legacy = rtrim(strtr(base64_encode(hash_hmac('sha256', 'remembered-device|'.$key, (string) config('app.key'), true)), '+/', '-_'), '=');
        $ownership = Confession::query()->sole()->ownership;
        $ownership->update(['device_token_hash' => hash_hmac('sha256', $legacy, (string) config('app.key'))]);
        $replay = $this->post('/az/write', $original)->assertOk()->getCookie('lavbe_device');
        $this->assertTrue(hash_equals($legacy, $replay->getValue()));

        [$fresh] = $this->attemptForm();
        $this->post('/az/write', ['idempotency_key' => $fresh, 'draft_attempt' => $attempt] + $original)
            ->assertOk()->assertCookieMissing('lavbe_device');
        $this->assertTrue($ownership->fresh()->device_token_hash === $ownership->device_token_hash);
        $this->withCookie('lavbe_device', $first->getValue())->post('/az/write', $original)->assertOk()->assertCookieMissing('lavbe_device');
    }

    public function test_retry_arriving_first_is_unique_and_foreign_expired_or_invalid_attempts_cannot_submit(): void
    {
        [$key, $attempt] = $this->attemptForm();
        [$fresh] = $this->attemptForm();
        $retry = ['draft_attempt' => $attempt] + $this->payload($fresh);
        foreach (['bad', $attempt.'x', [$attempt]] as $invalid) {
            $this->post('/az/write', ['draft_attempt' => $invalid] + $retry)->assertConflict();
        }
        $this->assertDatabaseCount('confessions', 0);
        $this->post('/az/write', $retry)->assertCreated();
        $this->post('/az/write', $this->payload($key))->assertOk()->assertViewIs('confessions.duplicate');
        [$next, $unused] = $this->attemptForm();
        $this->travel(7)->days();
        $this->post('/az/write', ['draft_attempt' => $unused] + $this->payload($next))->assertConflict();
        $this->travelBack();
        $this->withCookie(config('session.cookie'), str_repeat('f', 40));
        $this->post('/az/write', $retry)->assertConflict();
        $this->post('/az/write', ['draft_attempt' => $unused] + $this->payload($next))->assertConflict();
        $this->assertDatabaseCount('confessions', 1);
    }

    public function test_recovery_rotates_both_credentials_and_rejects_old_recovery_secret(): void
    {
        $submitted = $this->post('/az/write', $this->payload())->assertCreated();
        preg_match('/<code dir="ltr">([A-Za-z0-9_-]{43})<\/code>/', $submitted->getContent(), $match);
        $oldRecoveryCode = $match[1];
        $confession = Confession::query()->with('ownership')->firstOrFail();
        $oldSessionHash = $confession->ownership->session_token_hash;
        $oldRecoveryHash = $confession->ownership->recovery_token_hash;

        $recovered = $this->post('/az/my/'.$confession->public_id.'/recover', ['recovery_code' => $oldRecoveryCode])->assertOk();
        $rotatedSessionId = session()->getId();
        $this->assertStringContainsString('no-store', (string) $recovered->headers->get('Cache-Control'));
        preg_match('/<code dir="ltr">([A-Za-z0-9_-]{43})<\/code>/', $recovered->getContent(), $newMatch);
        $this->assertNotEmpty($newMatch[1] ?? null);
        $this->assertNotSame($oldRecoveryCode, $newMatch[1]);

        $confession->refresh()->load('ownership');
        $this->assertNotSame($oldSessionHash, $confession->ownership->session_token_hash);
        $this->assertNotSame($oldRecoveryHash, $confession->ownership->recovery_token_hash);
        $this->assertSame(2, $confession->ownership->credential_version);
        $this->post('/az/my/'.$confession->public_id.'/recover', ['recovery_code' => $oldRecoveryCode])
            ->assertNotFound()
            ->assertSee('Bu etirafı tapa bilmirik və ya ona giriş mümkün deyil.');
        $ownerResponse = $this->statusForSession($confession->public_id, $rotatedSessionId);
        $this->assertSame(200, $ownerResponse->getStatusCode());
    }

    public function test_owner_access_is_isolated_between_confessions_and_missing_owner_gets_neutral_not_found(): void
    {
        $this->post('/az/write', $this->payload('submission-key-'.str_repeat('a', 32)))->assertCreated();
        $first = Confession::query()->firstOrFail();
        $ownerSessionId = session()->getId();
        $this->post('/az/write', $this->payload('submission-key-'.str_repeat('b', 32)))->assertCreated();
        $second = Confession::query()->where('id', '<>', $first->id)->firstOrFail();

        $ownerResponse = $this->statusForSession($first->public_id, $ownerSessionId);
        $this->assertSame(200, $ownerResponse->getStatusCode());
        $response = $this->statusForSession($first->public_id, str_repeat('f', 40));
        $this->assertSame(404, $response->getStatusCode());
        $this->assertStringContainsString('Bu etirafı tapa bilmirik və ya ona giriş mümkün deyil.', $response->getContent());
        $this->assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'));
    }

    public function test_age_consent_and_unicode_code_point_limits_are_enforced(): void
    {
        $payload = $this->payload();
        unset($payload['age_confirmed']);
        $this->post('/az/write', $payload)->assertSessionHasErrors('age_confirmed');
        $this->assertDatabaseCount('confessions', 0);

        $payload = $this->payload('submission-key-'.str_repeat('c', 32));
        $payload['body'] = str_repeat('🙂', 6001);
        $this->post('/az/write', $payload)->assertSessionHasErrors('body');
        $this->assertDatabaseCount('confessions', 0);

        $payload = $this->payload('submission-key-'.str_repeat('e', 32));
        $payload['title'] = str_repeat('🙂', 121);
        $payload['category_key'] = 'untrusted-topic';
        $payload['response_expectation'] = 'publish-now';
        $this->post('/az/write', $payload)->assertSessionHasErrors(['title', 'category_key', 'response_expectation']);
        $this->assertDatabaseCount('confessions', 0);

        $payload = $this->payload('submission-key-'.str_repeat('d', 32));
        $payload['body'] = str_repeat('🙂', 6000);
        $this->post('/az/write', $payload)->assertCreated();
        $this->assertDatabaseCount('confessions', 1);
    }

    public function test_configured_confession_length_drives_the_form_and_server_validation(): void
    {
        config(['lavbe.limits.confession_body' => 5]);

        $this->get('/az/write')->assertOk()->assertSee('data-max="5"', false)->assertDontSee('maxlength="5"', false);

        $payload = $this->payload('submission-key-'.str_repeat('x', 32));
        $payload['body'] = '123456';
        $this->post('/az/write', $payload)->assertSessionHasErrors('body');
        $this->assertDatabaseCount('confessions', 0);
    }

    public function test_native_newline_and_emoji_match_the_editor_at_the_limit(): void
    {
        config(['lavbe.limits.confession_body' => 5]);
        $payload = $this->payload();
        $payload['body'] = "ab\r\n🙂c";
        $this->post('/az/write', $payload)->assertCreated();
        $this->assertSame("ab\n🙂c", Confession::query()->firstOrFail()->revisions()->firstOrFail()->body);
    }

    public function test_revision_text_cannot_be_updated_in_place(): void
    {
        $this->post('/az/write', $this->payload())->assertCreated();
        $revision = Confession::query()->firstOrFail()->revisions()->firstOrFail();

        try {
            $revision->body = 'changed';
            $revision->save();
            $this->fail('Revision text must be append-only.');
        } catch (\LogicException $exception) {
            $this->assertSame('Confession revision content is immutable.', $exception->getMessage());
        }
    }

    public function test_database_write_failure_returns_a_private_message_and_logs_no_submission_content(): void
    {
        $connection = DB::connection();
        $connection->beforeExecuting(function (string $query): void {
            if (str_starts_with(strtolower(ltrim($query)), 'insert into "confession_revisions"')
                || str_starts_with(strtolower(ltrim($query)), 'insert into `confession_revisions`')) {
                throw new QueryException(
                    DB::getDefaultConnection(),
                    $query,
                    [],
                    new \PDOException('synthetic database rejection', 23000),
                );
            }
        });
        Log::shouldReceive('warning')->once()->withArgs(fn (string $message, array $context): bool => $message === 'Guest confession submission could not be stored.'
            && array_keys($context) === ['sqlstate']
            && is_string($context['sqlstate'])
        );
        Log::shouldNotReceive('error');
        $payload = $this->payload();
        $payload['body'] = 'synthetic private text that must never enter an error log';

        $this->post('/az/write', $payload)
            ->assertStatus(503)
            ->assertSee('Göndərişi hazırda saxlamaq mümkün olmadı.')
            ->assertHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
        $this->assertDatabaseCount('confessions', 0);
    }

    public function test_guest_can_close_reviews_before_first_publication_and_cannot_change_that_choice_on_replay(): void
    {
        $payload = $this->payload() + ['reviews_open' => '0'];
        $this->post('/en/write', $payload)->assertCreated();
        $this->assertFalse(Confession::query()->sole()->reviews_open);
        $this->post('/en/write', array_replace($payload, ['reviews_open' => '1']))->assertConflict();
        $this->assertFalse(Confession::query()->sole()->reviews_open);
    }

    private function payload(string $key = 'submission-key-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'): array
    {
        return [
            'idempotency_key' => $key,
            'title' => 'Synthetic title',
            'body' => 'A synthetic private confession',
            'category_key' => 'family',
            'response_expectation' => 'share',
            'age_confirmed' => '1',
        ];
    }

    private function statusForSession(string $publicId, string $sessionId): Response
    {
        $session = new Store('lavbe-session', new ArraySessionHandler(120));
        $session->setId($sessionId);
        $session->start();
        $request = Request::create('/az/my/'.$publicId);
        $request->setLaravelSession($session);

        return app(GuestConfessionController::class)->status($request, 'az', $publicId);
    }
}
