<?php

namespace Tests\Feature;

use App\Models\CommentResponse;
use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\User;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Moderation\ModerationService;
use App\Support\Moderation\ModeratorMfaService;
use App\Support\Participation\ParticipationService;
use Dom\HTMLDocument;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Session\ArraySessionHandler;
use Illuminate\Session\Store;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\TestWith;
use Tests\TestCase;

class ParticipationWorkflowTest extends TestCase
{
    use RefreshDatabase;

    public function test_comment_is_private_until_approved_and_owner_can_manage_it(): void
    {
        $confession = $this->publishedConfession();
        $payload = ['body' => 'A synthetic private response', 'idempotency_key' => str_repeat('a', 32)];
        $submitted = $this->post('/en/confession/'.$confession->public_id.'/comments', $payload)->assertCreated()
            ->assertSee('/en/confession/'.$confession->public_id.'#comments"', false)
            ->assertSee(__('reports.back_to_story', [], 'en'));
        preg_match('/<code dir="ltr">([A-Za-z0-9_-]{43})<\/code>/', $submitted->getContent(), $match);
        $recoveryCode = $match[1] ?? '';
        $comment = ConfessionComment::query()->with('revisions')->firstOrFail();
        $this->assertSame('unpublished', $comment->status);
        $this->assertSame('', $comment->body);
        $this->assertSame('pending', $comment->revisions->first()->status);
        $this->get('/en/confession/'.$confession->public_id)->assertOk()->assertDontSee('A synthetic private response');
        $recovered = $this->post('/en/comment/'.$comment->public_id.'/recover', ['recovery_code' => $recoveryCode, 'remember_device' => '1'])->assertOk()->assertSee(__('guest.write_recovery_success', [], 'en'))->assertDontSee($recoveryCode);
        $ownerCookie = collect($recovered->headers->getCookies())->first(fn ($cookie) => $cookie->getName() === 'lavbe_device');
        $this->assertNotNull($ownerCookie);
        $this->assertNull(collect($recovered->headers->getCookies())->first(fn ($cookie) => $cookie->getName() === 'lavbe_comment_'.$comment->public_id));
        $this->withUnencryptedCookie($ownerCookie->getName(), $ownerCookie->getValue());
        $private = $this->get('/en/comment/'.$comment->public_id)->assertOk()->assertSee('A synthetic private response')
            ->assertSee(__('participation.comment_state', ['state' => __('state.pending', [], 'en')], 'en'));
        $private->assertSee('/en/confession/'.$confession->public_id.'#comments"', false);
        $this->assertStringContainsString('no-store', (string) $private->headers->get('Cache-Control'));
        $confession->forceFill(['status' => 'hidden'])->save();
        $this->get('/en/comment/'.$comment->public_id)->assertOk()
            ->assertDontSee('/en/confession/'.$confession->public_id)->assertSee(__('ui.back', [], 'en'));
    }

    public function test_comment_submission_replay_with_the_same_session_and_key_creates_one_record(): void
    {
        $confession = $this->publishedConfession();
        $request = Request::create('/en/confession/'.$confession->public_id.'/comments', 'POST');
        $session = new Store('comment-idempotency-test', new ArraySessionHandler(120));
        $session->setId('stable-comment-author-session');
        $session->start();
        $request->setLaravelSession($session);

        $first = app(ParticipationService::class)->submitComment($request, $confession->public_id, 'Synthetic idempotent response', str_repeat('a', 32));
        $replay = app(ParticipationService::class)->submitComment($request, $confession->public_id, 'Synthetic idempotent response', str_repeat('a', 32));

        $this->assertSame($first['comment']->id, $replay['comment']->id);
        $this->assertSame('', $replay['recovery_code']);
        $this->assertDatabaseCount('confession_comments', 1);
        $this->assertDatabaseCount('confession_comment_revisions', 1);
    }

    #[TestWith([1])]
    #[TestWith([200])]
    #[TestWith([250])]
    public function test_forget_device_does_not_issue_per_record_deletion_headers(int $count): void
    {
        $confession = $this->publishedConfession();
        $deviceToken = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
        $confession->ownership()->update(['device_token_hash' => hash_hmac('sha256', $deviceToken, (string) config('app.key'))]);
        $request = Request::create('/en/confession/'.$confession->public_id.'/comments', 'POST');
        $session = new Store('remembered-comment-device-test', new ArraySessionHandler(120));
        $session->setId('stable-remembered-comment-device-session');
        $session->start();
        $request->setLaravelSession($session);

        for ($index = 0; $index < $count; $index++) {
            app(ParticipationService::class)->submitComment(
                $request,
                $confession->public_id,
                'Synthetic response '.$index,
                hash('sha256', 'synthetic-idempotency-'.$index),
                null,
                $deviceToken,
            );
        }
        $this->assertDatabaseCount('confession_comments', $count);
        $this->assertSame($count, DB::table('comment_ownerships')->where('device_token_hash', hash_hmac('sha256', $deviceToken, (string) config('app.key')))->count());

        $this->defaultCookies = [];
        $response = $this->withCookie('lavbe_device', $deviceToken)->post('/en/my/device/forget')
            ->assertRedirect('/en/my/device')->assertCookieExpired('lavbe_device');
        $cookies = $response->headers->getCookies();
        $this->assertLessThan(4096, array_sum(array_map(fn ($cookie) => strlen((string) $cookie), $cookies)));
        foreach ($cookies as $cookie) {
            $this->assertDoesNotMatchRegularExpression('/^lavbe_(owner|comment)_/i', $cookie->getName());
        }
        $this->assertSame(0, DB::table('comment_ownerships')->where('device_token_hash', hash_hmac('sha256', $deviceToken, (string) config('app.key')))->count());
        $this->assertNull($confession->ownership()->value('device_token_hash'));
        $this->assertSame($count, DB::table('comment_ownerships')->whereNotNull('owner_token_hash')->count());
    }

    public function test_remembered_comment_endpoint_sets_one_shared_device_cookie(): void
    {
        $confession = $this->publishedConfession();
        $response = $this->post('/en/confession/'.$confession->public_id.'/comments', [
            'body' => 'A synthetic remembered response', 'idempotency_key' => str_repeat('e', 32), 'remember_device' => '1',
        ])->assertCreated();
        $this->assertNotNull(collect($response->headers->getCookies())->first(fn ($cookie) => $cookie->getName() === 'lavbe_device'));
        $this->assertCount(0, collect($response->headers->getCookies())->filter(fn ($cookie) => str_starts_with($cookie->getName(), 'lavbe_comment_')));
        $this->assertNotNull(ConfessionComment::query()->firstOrFail()->ownership->device_token_hash);
    }

    public function test_forgetting_device_revokes_comment_access_but_recovery_code_still_works(): void
    {
        $confession = $this->publishedConfession();
        $deviceToken = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
        $submitted = $this->withCookie('lavbe_device', $deviceToken)->post('/en/confession/'.$confession->public_id.'/comments', [
            'body' => 'A synthetic remembered response', 'idempotency_key' => str_repeat('f', 32), 'remember_device' => '1',
        ])->assertCreated();
        preg_match('/<code dir="ltr">([A-Za-z0-9_-]{43})<\/code>/', $submitted->getContent(), $recoveryMatch);
        $recoveryCode = $recoveryMatch[1] ?? '';
        $comment = ConfessionComment::query()->with('ownership')->firstOrFail();
        $this->assertNotNull(collect($submitted->headers->getCookies())->first(fn ($cookie) => $cookie->getName() === 'lavbe_device'));
        $recoveryHash = $comment->ownership->recovery_token_hash;

        $this->withCookie('lavbe_device', $deviceToken)
            ->post('/en/my/device/forget')->assertRedirect('/en/my/device');
        $comment->refresh()->load('ownership');
        $this->assertNull($comment->ownership->device_token_hash);
        $this->assertSame($recoveryHash, $comment->ownership->recovery_token_hash);
        $this->withCookie('lavbe_device', $deviceToken)->get('/en/comment/'.$comment->public_id)->assertNotFound();

        $recoveryDeviceToken = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
        $this->withCookie('lavbe_device', $recoveryDeviceToken)->post('/en/comment/'.$comment->public_id.'/recover', ['recovery_code' => $recoveryCode, 'remember_device' => '1'])
            ->assertOk()->assertSee(__('guest.write_recovery_success', [], 'en'))->assertDontSee($recoveryCode);
        $this->withCookie('lavbe_device', $recoveryDeviceToken)->get('/en/comment/'.$comment->public_id)->assertOk()->assertSee('A synthetic remembered response');
    }

    public function test_forgetting_device_revokes_a_legacy_per_comment_cookie_and_clears_it(): void
    {
        $confession = $this->publishedConfession();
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
    }

    public function test_each_open_comment_form_describes_the_age_rule_in_its_own_locale(): void
    {
        foreach (app(LocaleRegistry::class)->all() as ['code' => $code, 'segment' => $segment]) {
            $story = Confession::factory()->create(['locale' => $code]);
            $comment = $this->approvedComment($story);
            $path = '/'.$segment.'/confession/'.$story->public_id;
            $this->assertTrue(app('translator')->hasForLocale('participation.comment_age_notice', $code));
            $notice = trans('participation.comment_age_notice', [], $code);
            $this->assertStringContainsString('18', $notice);
            foreach ([$path => ['comment-body-new', 'reply-body-'.$comment->id], $path.'/comment' => ['comment-body']] as $url => $fields) {
                $html = $this->get($url)->assertOk()->getContent();
                $document = HTMLDocument::createFromString($html, LIBXML_NOERROR, 'UTF-8');
                $this->assertCount(count($fields), $document->querySelectorAll('.comment-age-notice'));
                foreach ($fields as $id) {
                    $textarea = $document->querySelector('textarea#'.$id);
                    $this->assertSame($id.'-age', $textarea?->getAttribute('aria-describedby'));
                    $form = $textarea->parentNode->parentNode;
                    $this->assertNull($form->querySelector('[name=age_confirmed]'));
                    $this->assertCount(1, $document->querySelectorAll('#'.$id.'-age'));
                    $note = $form->querySelector('.form-field + .comment-age-notice[data-nosnippet]');
                    $this->assertSame($notice, $note?->querySelector('p#'.$id.'-age')?->textContent);
                    $links = $note->querySelectorAll('.comment-age-links a');
                    $this->assertCount(2, $links);
                    foreach (['terms', 'community'] as $index => $page) {
                        $link = $links->item($index);
                        $this->assertSame(url('/'.$segment.'/legal/'.$page), $link->getAttribute('href'));
                        $this->assertSame(trans('legal.'.$page.'.title', [], $code), $link->textContent);
                        $this->assertSame('_blank', $link->getAttribute('target'));
                        $this->assertSame('noopener noreferrer', $link->getAttribute('rel'));
                    }
                }
            }
        }
    }

    public function test_reply_validation_opens_only_the_target_reply_form_and_preserves_its_text(): void
    {
        $confession = $this->publishedConfession();
        $this->defaultCookies = []; // This is the direct reply flow for another reader.
        $first = $this->approvedComment($confession);
        $target = $this->approvedComment($confession);
        $body = str_repeat('x', (int) config('lavbe.limits.comment_body') + 1);
        $path = '/en/confession/'.$confession->public_id;

        $this->from($path)->post($path.'/comments', [
            'body' => $body,
            'comment_scope' => 'reply',
            'parent_public_id' => $target->public_id,
            'idempotency_key' => str_repeat('8', 32),
        ])->assertRedirect($path)->assertSessionHasErrors('body');
        $page = $this->get($path)->assertOk();
        $this->assertStringContainsString($body, $page->getContent());
        $page
            ->assertSee('id="reply-body-'.$target->id.'-description"', false)
            ->assertSee('id="reply-body-'.$target->id.'"', false)
            ->assertSee('aria-describedby="reply-body-'.$target->id.'-description reply-body-'.$target->id.'-age"', false)
            ->assertSee('aria-describedby="reply-body-'.$first->id.'-age"', false)
            ->assertSee('aria-describedby="comment-body-new-age"', false)
            ->assertDontSee('id="reply-body-'.$first->id.'-description"', false);
        preg_match_all('/<details class="comment-reply-composer"\s+open(?:\s|>)/', $page->getContent(), $openDetails);
        $this->assertCount(1, $openDetails[0]);
    }

    public function test_closed_reviews_reject_new_comments_but_support_is_idempotent_and_reversible(): void
    {
        $confession = $this->publishedConfession();
        $this->post('/en/my/'.$confession->public_id.'/reviews', ['open' => '0', 'idempotency_key' => str_repeat('b', 32)])
            ->assertRedirect('/en/my/'.$confession->public_id);
        $this->post('/en/confession/'.$confession->public_id.'/comments', ['body' => 'Should be rejected', 'idempotency_key' => str_repeat('c', 32)])
            ->assertStatus(409);

        $supportRequest = Request::create('/en/confession/'.$confession->public_id.'/support', 'POST');
        $session = new Store('support-test', new ArraySessionHandler(120));
        $session->setId('stable-support-session');
        $session->start();
        $supportRequest->setLaravelSession($session);
        app(ParticipationService::class)->setSupport($supportRequest, $confession->public_id, true, str_repeat('d', 32));
        app(ParticipationService::class)->setSupport($supportRequest, $confession->public_id, true, str_repeat('d', 32));
        $this->assertSame(1, (int) $confession->fresh()->support_count);
        app(ParticipationService::class)->setSupport($supportRequest, $confession->public_id, false, str_repeat('e', 32));
        $this->assertSame(0, (int) $confession->fresh()->support_count);
    }

    public function test_author_can_submit_continuation_and_response_and_moderator_controls_visibility(): void
    {
        config(['moderation.mfa_key' => base64_encode(str_repeat('k', 32))]);
        $confession = $this->publishedConfession();
        $this->post('/en/confession/'.$confession->public_id.'/continuations', [
            'body' => 'A synthetic continuation', 'confirm_continuation' => '1', 'idempotency_key' => str_repeat('f', 32),
        ])->assertRedirect('/en/my/'.$confession->public_id);

        $comment = $this->approvedComment($confession);
        $this->post('/en/confession/'.$confession->public_id.'/comments/'.$comment->public_id.'/response', [
            'body' => 'A synthetic author response', 'idempotency_key' => str_repeat('1', 32),
        ])->assertRedirect('/en/confession/'.$confession->public_id);

        $moderator = User::factory()->create();
        ModeratorGrant::query()->create(['user_id' => $moderator->id, 'role' => 'moderator', 'locale' => 'en', 'reason' => 'synthetic test']);
        ModeratorMfa::query()->create([
            'user_id' => $moderator->id,
            'secret_ciphertext' => app(ModeratorMfaService::class)->encryptSecret(app(ModeratorMfaService::class)->newSecret()),
            'confirmed_at' => now(),
            'last_counter' => intdiv(time(), 30) - 1,
        ]);
        $this->actingAs($moderator)->withSession(['moderator.mfa_verified_at' => time(), 'moderator.mfa_user_id' => (int) $moderator->id]);
        $pendingContinuation = $confession->continuations()->with('revisions')->firstOrFail();
        $expectedParentLockVersion = $confession->fresh()->lock_version;
        $this->post('/en/moderation/participation/continuation/'.$pendingContinuation->id.'/decision', [
            'revision_id' => $pendingContinuation->revisions->first()->id,
            'expected_lock_version' => $pendingContinuation->lock_version,
            'expected_parent_lock_version' => $expectedParentLockVersion,
            'decision' => 'approve', 'reason_code' => 'acceptable', 'idempotency_key' => str_repeat('2', 32),
        ])->assertRedirect('/en/moderation/participation');
        app(ModerationService::class)->decideParticipation(
            $moderator, 'continuation', $pendingContinuation->id, $pendingContinuation->revisions->first()->id,
            $pendingContinuation->lock_version, $expectedParentLockVersion, 'approve', 'acceptable', str_repeat('2', 32), (string) Str::uuid(),
        );
        $this->assertSame(1, DB::table('moderation_outbox')->where('event_type', 'update_continuation')->count());

        $response = CommentResponse::query()->with('revisions')->firstOrFail();
        $responseRevision = $response->revisions->first();
        $parent = $confession->fresh();
        app(ModerationService::class)->decideParticipation(
            $moderator, 'response', $response->id, $responseRevision->id, $response->lock_version,
            $parent->lock_version, 'approve', 'acceptable', str_repeat('3', 32), (string) Str::uuid(),
        );
        $parent = $confession->fresh();
        app(ModerationService::class)->decideParticipation(
            $moderator, 'comment', $comment->id, $comment->public_revision_id, $comment->lock_version,
            $parent->lock_version, 'hide', 'privacy', str_repeat('4', 32), (string) Str::uuid(),
        );
        $this->get('/en/confession/'.$confession->public_id)->assertOk()->assertSee('A synthetic continuation');
        $this->assertDatabaseMissing('participation_outbox', ['event_type' => 'publish_comment']);
        $this->assertSame('hidden', $response->fresh()->status);
        $this->get('/en/confession/'.$confession->public_id)->assertDontSee('Synthetic comment')->assertDontSee('A synthetic author response');
        $this->assertDatabaseCount('participation_outbox', 0);
    }

    public function test_author_response_keeps_the_age_notice_on_validation_and_pending_edits(): void
    {
        $story = $this->publishedConfession();
        $comment = $this->approvedComment($story);
        $url = '/en/confession/'.$story->public_id;
        $submit = $url.'/comments/'.$comment->public_id.'/response';
        $id = 'response-body-'.$comment->id;
        $this->get($url)->assertOk()->assertSee('aria-describedby="'.$id.'-age"', false)
            ->assertDontSee('continuation-body-age', false);
        $this->from($url)->post($submit, ['body' => '', 'idempotency_key' => str_repeat('e', 32)])
            ->assertRedirect($url)->assertSessionHasErrors('body');
        $this->get($url)->assertOk()->assertSee('aria-describedby="'.$id.'-description '.$id.'-age"', false)
            ->assertSee('id="'.$id.'-age"', false);
        $this->post($submit, ['body' => 'Synthetic <reply> & text', 'idempotency_key' => str_repeat('f', 32)])
            ->assertRedirect($url);
        $html = $this->get($url)->assertOk()->getContent();
        $document = HTMLDocument::createFromString($html, LIBXML_NOERROR, 'UTF-8');
        $form = $document->querySelector('form.comment-inline-form');
        $this->assertNotNull($form?->querySelector('input[name=replace_revision]'));
        $this->assertSame('Synthetic <reply> & text', $form->querySelector('textarea#'.$id)->textContent);
        $this->assertSame($id.'-age', $form->querySelector('textarea')->getAttribute('aria-describedby'));
        $this->assertSame(trans('participation.comment_age_notice', [], 'en'), $form->querySelector('p#'.$id.'-age')->textContent);
        $this->assertCount(2, $form->querySelectorAll('.comment-age-links a'));
    }

    public function test_author_replaces_only_the_current_pending_response_and_guests_never_receive_the_draft(): void
    {
        $story = $this->publishedConfession();
        $comment = $this->approvedComment($story);
        $url = '/en/confession/'.$story->public_id;
        $submit = $url.'/comments/'.$comment->public_id.'/response';
        $this->post($submit, [
            'body' => 'Unpublished answer one', 'idempotency_key' => str_repeat('6', 32),
        ])->assertRedirect($url);
        $response = CommentResponse::query()->sole();
        $current = $response->revisions()->sole();
        $this->get($url)->assertOk()->assertSee('Unpublished answer one')
            ->assertSee('name="replace_revision" value="'.$current->id.'"', false)
            ->assertSee(__('participation.response_pending'))
            ->assertDontSee('name="parent_public_id"', false);

        $edit = ['body' => 'Unpublished answer two', 'idempotency_key' => str_repeat('7', 32)];
        $this->post($submit, $edit)->assertConflict();
        $this->post($submit, $edit + ['replace_revision' => $current->id])->assertRedirect($url);
        $this->assertSame('cancelled', $current->fresh()->status);
        $this->post($submit, [
            'body' => 'Stale answer', 'replace_revision' => $current->id, 'idempotency_key' => str_repeat('8', 32),
        ])->assertConflict();
        $this->assertSame('Unpublished answer two', $response->revisions()->where('status', 'pending')->sole()->body);
        $this->flushSession();
        $this->withCookie('lavbe_owner_'.$story->public_id, 'unrelated-browser')
            ->get($url)->assertOk()->assertDontSee('Unpublished answer')->assertDontSee('replace_revision')
            ->assertSee('name="parent_public_id"', false);
    }

    public function test_removing_an_attribution_preserves_the_approved_byline_and_response_preference_until_review(): void
    {
        $story = $this->publishedConfession('Synthetic author', 'similar');
        $url = '/en/confession/'.$story->public_id;
        $this->get($url)->assertOk()->assertSee('Synthetic author')->assertSee(__('guest.write_similar'));
        $this->post('/en/my/'.$story->public_id.'/revision', [
            'title' => 'New synthetic title', 'body' => 'New unpublished story body', 'author_display_name' => '',
            'expected_lock_version' => $story->lock_version,
        ])->assertRedirect('/en/my/'.$story->public_id);
        $pending = $story->revisions()->where('status', 'pending')->sole();
        $this->assertNull($pending->author_display_name);
        $this->assertSame('similar', $pending->response_expectation);
        $this->get($url)->assertOk()->assertSee('Synthetic author')->assertDontSee('New unpublished story body');
    }

    private function publishedConfession(?string $author = null, ?string $expectation = null): Confession
    {
        $confession = Confession::query()->create([
            'locale' => 'en', 'category_key' => 'family', 'status' => 'public', 'title' => 'Synthetic story',
            'body' => 'A synthetic public story', 'excerpt' => 'A synthetic public story', 'public_id' => (string) Str::uuid(),
            'author_alias' => 'Lavbe #A1B2C3D4', 'published_at' => now(), 'public_updated_at' => now(), 'ever_public' => true,
        ]);
        $revision = $confession->revisions()->create(['revision' => 1, 'author_display_name' => $author, 'response_expectation' => $expectation, 'title' => 'Synthetic story', 'body' => 'A synthetic public story', 'category_key' => 'family', 'status' => 'approved']);
        $confession->forceFill(['public_revision_id' => $revision->id])->save();
        $ownerToken = str_repeat('synthetic-owner-', 4);
        $confession->ownership()->create([
            'owner_token_hash' => hash_hmac('sha256', $ownerToken, (string) config('app.key')),
            'recovery_token_hash' => hash_hmac('sha256', 'synthetic-recovery-code-'.str_repeat('r', 20), (string) config('app.key')),
        ]);
        $this->withCookie('lavbe_owner_'.$confession->public_id, $ownerToken);

        return $confession->fresh();
    }

    private function approvedComment(Confession $confession): ConfessionComment
    {
        $comment = $confession->comments()->create(['public_id' => (string) Str::uuid(), 'status' => 'public', 'author_alias' => 'Lavbe #AABBCCDD', 'body' => 'Synthetic comment', 'published_at' => now()]);
        $revision = $comment->revisions()->create(['revision' => 1, 'body' => 'Synthetic comment', 'status' => 'approved']);
        $comment->forceFill(['public_revision_id' => $revision->id])->save();

        return $comment->fresh();
    }
}
