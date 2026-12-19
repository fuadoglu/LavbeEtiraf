<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Models\ModerationAppeal;
use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\User;
use App\Support\Moderation\AppealService;
use App\Support\Moderation\ModerationService;
use App\Support\Moderation\ModeratorMfaService;
use App\Support\Participation\ParticipationService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Session\ArraySessionHandler;
use Illuminate\Session\Store;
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
        $this->assertSame($before, $other->fresh()->credential_version, 'Unrelated comment access should not change');
    }

    public function test_recovery_across_browsers_needs_only_the_private_code_and_rotates_it(): void
    {
        $result = $this->post('/en/write', $this->story() + ['reviews_open' => 0])->assertCreated();
        $story = Confession::sole();
        $this->assertFalse($story->reviews_open);
        preg_match('/<code dir="ltr">([A-Za-z0-9_-]{43})<\/code>/', $result->getContent(), $tokens);
        $this->withCookie(config('session.cookie'), session()->getId())->get('/en/my')->assertOk()->assertSee($story->public_id)->assertDontSee($tokens[1]);
        $this->defaultCookies = [];
        $this->flushSession();
        $this->post('/az/my/recover', ['recovery_code' => $tokens[1]])->assertOk()->assertSee('/en/my/'.$story->public_id, false)->assertDontSee($tokens[1])->assertHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
        $this->withCookie(config('session.cookie'), session()->getId())->get('/en/my/'.$story->public_id)->assertOk();
        $this->post('/az/my/recover', ['recovery_code' => $tokens[1]])->assertNotFound();
        $this->post('/en/my/device/forget')->assertRedirect();
        $this->get('/en/my/'.$story->public_id)->assertNotFound();
    }

    public function test_recovery_preserves_other_comments_and_reactions_in_the_session(): void
    {
        $story = $this->publishedConfession();
        $target = $story->comments()->create(['public_id' => (string) Str::uuid(), 'status' => 'public', 'author_alias' => 'Synthetic guest', 'body' => 'Synthetic comment', 'published_at' => now()]);
        $revision = $target->revisions()->create(['revision' => 1, 'body' => 'Synthetic comment', 'status' => 'approved']);
        $target->forceFill(['public_revision_id' => $revision->id])->save();
        $svc = app(ParticipationService::class);
        $request = Request::create('/en', 'POST');
        $store = new Store('reader', new ArraySessionHandler(120));
        $store->start();
        $request->setLaravelSession($store);
        $one = $svc->submitComment($request, $story->public_id, 'Guest test', str_repeat('1', 32));
        $two = $svc->submitComment($request, $story->public_id, 'Other guest test', str_repeat('2', 32));
        $svc->setSupport($request, $story->public_id, true, str_repeat('3', 32));
        $svc->setCommentReaction($request, $story->public_id, $target->public_id, true, str_repeat('4', 32));
        $svc->recoverComment($request, $one['comment']->public_id, $one['recovery_code']);
        $this->assertTrue($svc->hasSupport($request, $story));
        $this->assertTrue($svc->ownsComment($request, $two['comment']->fresh()));
        $this->assertSame([$target->id], $svc->activeCommentReactionIds($request, $story, [$target->id]));
        $svc->setSupport($request, $story->public_id, false, str_repeat('5', 32));
        $svc->setCommentReaction($request, $story->public_id, $target->public_id, false, str_repeat('6', 32));
        $this->assertSame(0, $story->fresh()->support_count);
        $this->assertSame(0, $target->fresh()->reaction_count);
    }

    public function test_device_recovers_a_comment_twice_and_withdraws_after_story_disappears(): void
    {
        $story = $this->publishedConfession();
        $page = $this->post('/en/confession/'.$story->public_id.'/comments', ['idempotency_key' => str_repeat('a', 32), 'body' => 'Synthetic response', 'remember_device' => 1])->assertCreated();
        $comment = ConfessionComment::sole();
        $cookie = $page->getCookie('lavbe_device')->getValue();
        $this->withCookie('lavbe_device', $cookie)->get('/az/my?section=comments')->assertOk()->assertSee($comment->public_id)->assertDontSee('Synthetic response');
        $this->defaultCookies = [];
        for ($i = 0; $i < 2; $i++) {
            preg_match('/<code dir="ltr">([A-Za-z0-9_-]{43})<\/code>/', $page->getContent(), $tokens);
            $page = $this->post('/az/my/recover', ['recovery_code' => $tokens[1], 'remember_device' => 1])->assertOk()
                ->assertSee('/en/comment/'.$comment->public_id, false)->assertDontSee($tokens[1]);
            $this->post('/az/my/recover', ['recovery_code' => $tokens[1]])->assertNotFound();
        }
        $story->update(['status' => 'hidden']);
        $this->withCookie('lavbe_device', $page->getCookie('lavbe_device')->getValue())->post('/en/comment/'.$comment->public_id.'/withdraw',
            ['idempotency_key' => str_repeat('c', 32), 'confirm_withdraw' => 1])->assertRedirect('/en/my/device?section=comments');
        $this->get('/en/my/device?section=comments')->assertOk()->assertDontSee($comment->public_id);
    }

    public function test_remembered_device_can_appeal_withdrawn_story_and_restore_keeps_it_private(): void
    {
        $result = $this->post('/en/write', $this->story() + ['remember_device' => 1])->assertCreated();
        $story = Confession::sole();
        $device = $result->getCookie('lavbe_device')->getValue();
        $actor = $this->staff('moderator', 'en');
        $service = app(ModerationService::class);
        $service->decide($actor, $story->id, $story->revisions()->sole()->id, $story->lock_version, 'approve', 'acceptable', null, null, bin2hex(random_bytes(16)), false, (string) Str::uuid());
        $story->refresh();
        $this->withCookie('lavbe_device', $device)->post('/en/my/'.$story->public_id.'/withdraw',
            ['confirm_withdraw' => 1, 'expected_lock_version' => $story->lock_version, 'idempotency_key' => str_repeat('d', 32)])->assertRedirect();
        $story->refresh();
        $service->decide($actor, $story->id, $story->public_revision_id, $story->lock_version, 'hide', 'privacy', null, null, bin2hex(random_bytes(16)), false, (string) Str::uuid());
        $story->refresh();
        $url = '/en/appeal/confession/'.$story->public_id;
        $form = ['details' => 'Synthetic appeal requested', 'idempotency_key' => bin2hex(random_bytes(16))];
        $this->withCookie('lavbe_device', Str::random(43))->post($url, $form)->assertNotFound();
        $this->withCookie('lavbe_device', $device)->get($url)->assertOk();
        $this->post($url, $form)->assertStatus(202);
        $this->post($url, $form)->assertStatus(202);
        $appeal = ModerationAppeal::sole();
        app(AppealService::class)->resolve($actor, $appeal->id, $appeal->lock_version, $story->lock_version, $story->lock_version,
            $story->public_revision_id, 'restore', 'privacy', bin2hex(random_bytes(16)), (string) Str::uuid());
        $this->assertSame('withdrawn', $story->fresh()->status);
        $this->get('/en/confession/'.$story->public_id)->assertNotFound();
        $this->assertDatabaseMissing('confession_search_documents', ['confession_id' => $story->id]);
        $this->assertDatabaseMissing('moderation_outbox', ['event_type' => 'restore']);
    }
}
