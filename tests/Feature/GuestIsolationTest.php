<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\User;
use App\Support\Moderation\ModerationService;
use App\Support\Moderation\ModeratorMfaService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\TestCase;

class GuestIsolationTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Http::preventStrayRequests();
        config(['moderation.mfa_key' => base64_encode(str_repeat('k', 32))]);
    }

    private function publishedConfession(): Confession
    {
        $confession = Confession::query()->create([
            'locale' => 'en', 'category_key' => 'family', 'status' => 'public', 'title' => 'Synthetic story',
            'body' => 'A synthetic public story', 'excerpt' => 'A synthetic public story', 'public_id' => (string) Str::uuid(),
            'author_alias' => 'Lavbe #A1B2C3D4', 'published_at' => now(), 'public_updated_at' => now(), 'ever_public' => true,
        ]);
        $revision = $confession->revisions()->create(['revision' => 1, 'title' => 'Synthetic story', 'body' => 'A synthetic public story', 'category_key' => 'family', 'status' => 'approved']);
        $confession->forceFill(['public_revision_id' => $revision->id])->save();
        $ownerToken = Str::random(43);
        $confession->ownership()->create([
            'owner_token_hash' => hash_hmac('sha256', $ownerToken, (string) config('app.key')),
            'recovery_token_hash' => hash_hmac('sha256', 'synthetic-recovery-code-'.str_repeat('r', 20), (string) config('app.key')),
        ]);
        $this->withCookie('lavbe_owner_'.$confession->public_id, $ownerToken);

        return $confession->fresh();
    }

    private function staff(string $role, string $locale): User
    {
        $user = User::factory()->create();
        ModeratorGrant::query()->create(['user_id' => $user->id, 'role' => $role, 'locale' => $locale, 'reason' => 'synthetic test access']);
        ModeratorMfa::query()->create([
            'user_id' => $user->id,
            'secret_ciphertext' => app(ModeratorMfaService::class)->encryptSecret(app(ModeratorMfaService::class)->newSecret()),
            'confirmed_at' => now(),
        ]);

        return $user;
    }

    private function freshMfaSession(User $user): array
    {
        return ['moderator.mfa_verified_at' => time(), 'moderator.mfa_user_id' => $user->id];
    }

    private function story(): array
    {
        return [
            'title' => 'Synthetic staff story', 'body' => 'Synthetic public story for tests.',
            'category_key' => 'family', 'age_confirmed' => '1',
            'idempotency_key' => str_repeat('z', 43),
        ];
    }

    public function test_retraction_has_no_explicit_republication_request(): void
    {
        $item = $this->publishedConfession();
        $this->post('/en/my/'.$item->public_id.'/withdraw', ['expected_lock_version' => $item->lock_version, 'idempotency_key' => str_repeat('1', 32), 'confirm_withdraw' => 1])->assertRedirect()->assertSessionHasNoErrors();
        $this->assertSame('withdrawn', $item->refresh()->status);
        $this->get('/en/confession/'.$item->public_id)->assertNotFound();
        $actor = $this->staff('admin', '*');
        foreach (['hide', 'restore'] as $decision) {
            app(ModerationService::class)->decide($actor, $item->id, $item->public_revision_id, $item->lock_version, $decision, 'privacy', null, null, bin2hex(random_bytes(16)), true, (string) Str::uuid());
            $item->refresh();
        }
        $this->assertNull($item->republish_requested_at);
        $this->assertSame('withdrawn', $item->status);
        $this->get('/en/confession/'.$item->public_id)->assertNotFound();
        $this->assertStringNotContainsString('/en/confession/'.$item->public_id, $this->get('/en/sitemap-1.xml')->streamedContent());
    }

    public function test_forgetting_device_revokes_a_legacy_per_comment_cookie_and_clears_it(): void
    {
        $unrelated = $this->publishedConfession()->ownership;
        $this->defaultCookies = [];
        $before = $unrelated->credential_version;
        $confession = Confession::factory()->create(['locale' => 'en']);
        $this->post('/en/confession/'.$confession->public_id.'/comments', [
            'body' => 'A synthetic legacy-cookie response', 'idempotency_key' => str_repeat('7', 32),
        ])->assertCreated();
        $comment = ConfessionComment::query()->firstOrFail()->load('ownership');
        $legacyToken = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
        $comment->ownership->forceFill([
            'session_token_hash' => hash_hmac('sha256', 'unrelated-session', (string) config('app.key')),
            'owner_token_hash' => hash_hmac('sha256', $legacyToken, (string) config('app.key')),
        ])->save();

        $this->withCookie('lavbe_comment_'.$comment->public_id, $legacyToken)
            ->get('/en/comment/'.$comment->public_id)->assertOk();
        $this->withCookie('lavbe_comment_'.$comment->public_id, $legacyToken)
            ->post('/en/my/device/forget')->assertRedirect('/en/my/device')
            ->assertCookieExpired('lavbe_comment_'.$comment->public_id);
        $this->withCookie('lavbe_comment_'.$comment->public_id, $legacyToken)
            ->get('/en/comment/'.$comment->public_id)->assertNotFound();
        $this->assertSame($before, $unrelated->fresh()->credential_version, 'Unrelated guest access should not change');
    }

    public function test_keep_unrelated_remembered_comment(): void
    {
        $one = Confession::factory()->create(['locale' => 'en']);
        $this->post('/en/confession/'.$one->public_id.'/comments', [
            'body' => 'Second independent fixture', 'remember_device' => 1, 'idempotency_key' => str_repeat('9', 32),
        ])->assertCreated();
        $other = $one->comments()->sole()->ownership;
        $this->assertNotNull($other->device_token_hash);
        $before = $other->credential_version;
        $this->flushSession();
        $two = $this->publishedConfession();
        $this->post('/en/my/device/forget')->assertRedirect()->assertCookieExpired('lavbe_owner_'.$two->public_id);
        $this->assertSame($before,$other->fresh()->credential_version,'Unrelated comment access should not change');
    }
}
