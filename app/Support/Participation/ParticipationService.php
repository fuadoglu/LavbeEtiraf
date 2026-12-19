<?php

namespace App\Support\Participation;

use App\Http\Controllers\GuestConfessionController;
use App\Http\Middleware\RequireFreshModeratorMfa;
use App\Models\CommentOwnership;
use App\Models\CommentResponse;
use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Models\ConfessionContinuation;
use App\Models\ConfessionParticipant;
use App\Models\ConfessionSupportReaction;
use App\Models\ParticipationOutbox;
use App\Support\Lavbe\AuthorAlias;
use App\Support\Security\GuestSession;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class ParticipationService
{
    public function ownsComment(Request $request, ConfessionComment $comment): bool
    {
        $ownership = $comment->ownership;
        if (! $ownership) {
            return false;
        }
        if ($ownership->user_id !== null) {
            return (int) $request->user()?->getAuthIdentifier() === (int) $ownership->user_id
                && RequireFreshModeratorMfa::isFresh($request);
        }
        $sessionMatches = is_string($ownership->session_token_hash)
            && hash_equals($ownership->session_token_hash, $this->keyedHash($request->session()->getId()));
        $cookie = $request->cookie('lavbe_comment_'.$comment->public_id);
        $cookieMatches = is_string($cookie) && is_string($ownership->owner_token_hash)
            && hash_equals($ownership->owner_token_hash, $this->keyedHash($cookie));
        $deviceToken = $request->cookie('lavbe_device');
        $deviceMatches = is_string($deviceToken) && preg_match('/^[A-Za-z0-9_-]{40,48}$/', $deviceToken) === 1
            && is_string($ownership->device_token_hash)
            && hash_equals($ownership->device_token_hash, $this->keyedHash($deviceToken));

        return $sessionMatches || $cookieMatches || $deviceMatches;
    }

    /** @return array{comment: ConfessionComment, owner_token: string, recovery_code: string, device_token: ?string} */
    public function recoverComment(Request $request, string $publicId, string $recoveryCode, ?string $deviceToken = null): array
    {
        return DB::transaction(function () use ($request, $publicId, $recoveryCode, $deviceToken): array {
            $comment = ConfessionComment::query()->where('public_id', $publicId)->lockForUpdate()->first();
            $ownership = $comment?->ownership()->lockForUpdate()->first();
            if (! $comment || ! $ownership || $ownership->user_id !== null || ! hash_equals($ownership->recovery_token_hash, $this->keyedHash($recoveryCode))) {
                abort(404);
            }
            $ownerToken = $this->randomToken();
            $newRecoveryCode = $this->randomToken();
            GuestSession::rotate($request);
            $ownership->forceFill([
                'session_token_hash' => $this->keyedHash($request->session()->getId()),
                'owner_token_hash' => $this->keyedHash($ownerToken),
                'recovery_token_hash' => $this->keyedHash($newRecoveryCode),
                'device_token_hash' => $deviceToken ? $this->keyedHash($deviceToken) : null,
                'credential_version' => $ownership->credential_version + 1,
            ])->save();

            return ['comment' => $comment, 'owner_token' => $ownerToken, 'recovery_code' => $newRecoveryCode, 'device_token' => $deviceToken];
        }, (int) config('database.transaction_retries'));
    }

    public function withdrawComment(Request $request, string $publicId, string $idempotencyKey): void
    {
        $commandHash = $this->commandHash('comment-withdraw', 0, $publicId, $idempotencyKey);
        $fingerprint = $this->fingerprint([$publicId, 'withdraw']);
        $existing = DB::table('participation_idempotencies')->where('idempotency_hash', $commandHash)->first();
        if ($existing) {
            abort_unless(hash_equals((string) $existing->payload_fingerprint, $fingerprint), 409);

            return;
        }
        $target = ConfessionComment::query()->where('public_id', $publicId)->first(['id', 'confession_id']);
        abort_if(! $target, 404);
        DB::transaction(function () use ($request, $publicId, $target, $commandHash, $fingerprint): void {
            $parent = Confession::query()->whereKey($target->confession_id)->lockForUpdate()->firstOrFail();
            $existing = DB::table('participation_idempotencies')->where('idempotency_hash', $commandHash)->first();
            if ($existing) {
                abort_unless(hash_equals((string) $existing->payload_fingerprint, $fingerprint), 409);

                return;
            }
            $comment = ConfessionComment::query()->whereKey($target->id)->where('public_id', $publicId)->lockForUpdate()->first();
            abort_if(! $comment, 404);
            abort_unless($this->ownsComment($request, $comment), 404);
            abort_unless(in_array($comment->status, ['unpublished', 'public', 'hidden'], true), 409);
            $wasPublic = $comment->status === 'public';
            if ($comment->replies()->exists()) {
                $this->hideThreadReplies($comment);
                $comment->forceFill(['status' => 'withdrawn', 'body' => '']);
                $comment->lock_version++;
                $comment->visibility_version++;
                $comment->save();
            } else {
                $comment->delete();
            }
            if ($wasPublic) {
                $parent->visibility_version++;
                $parent->lock_version++;
                $parent->save();
            }
            DB::table('participation_idempotencies')->insert([
                'idempotency_hash' => $commandHash,
                'payload_fingerprint' => $fingerprint,
                'target_type' => 'comment',
                'target_id' => $target->id,
                'action' => 'withdraw',
                'created_at' => now(),
            ]);
        }, (int) config('database.transaction_retries'));
    }

    public function hideThreadReplies(ConfessionComment $comment): void
    {
        $publicReplyIds = $comment->replies()->where('status', 'public')->pluck('id');
        $comment->replies()->whereIn('id', $publicReplyIds)->update([
            'status' => 'hidden',
            'body' => '',
            'lock_version' => DB::raw('lock_version + 1'),
            'visibility_version' => DB::raw('visibility_version + 1'),
            'updated_at' => now(),
        ]);
        if ($publicReplyIds->isNotEmpty()) {
            DB::table('comment_responses')->whereIn('comment_id', $publicReplyIds)->where('status', 'public')->update([
                'status' => 'hidden', 'body' => '', 'visibility_version' => DB::raw('visibility_version + 1'), 'updated_at' => now(),
            ]);
        }
        $pendingIds = $comment->replies()->where('status', 'unpublished')->pluck('id');
        if ($pendingIds->isNotEmpty()) {
            $comment->replies()->whereIn('id', $pendingIds)->update([
                'status' => 'rejected',
                'body' => '',
                'lock_version' => DB::raw('lock_version + 1'),
                'visibility_version' => DB::raw('visibility_version + 1'),
                'updated_at' => now(),
            ]);
            DB::table('confession_comment_revisions')->whereIn('comment_id', $pendingIds)->where('status', 'pending')
                ->update(['status' => 'cancelled', 'updated_at' => now()]);
        }
    }

    public function hasSupport(Request $request, Confession $confession): bool
    {
        return ConfessionSupportReaction::query()
            ->where('confession_id', $confession->id)
            ->where('participant_hash', $this->supportHash($request, $confession))
            ->where('is_active', true)
            ->exists();
    }

    public function preserveSupportSession(Request $request, string $previousSessionId): void
    {
        if ($request->session()->has('lavbe_supported')) {
            $request->session()->remember('lavbe_support_session', fn (): string => $previousSessionId);
        }
    }

    /** @return array{confession: Confession, comment: ConfessionComment, recovery_code: string, owner_token: string} */
    public function submitComment(Request $request, string $publicId, string $body, string $idempotencyKey, ?string $parentPublicId = null, ?string $deviceToken = null): array
    {
        return DB::transaction(function () use ($request, $publicId, $body, $idempotencyKey, $parentPublicId, $deviceToken): array {
            $confession = $this->lockPublicConfession($publicId);
            abort_unless($confession->reviews_open, 409);
            $participant = $this->participant($request, $confession);
            $parent = null;
            if ($parentPublicId !== null) {
                $parent = ConfessionComment::query()->publicApproved()->where('confession_id', $confession->id)
                    ->whereNull('parent_comment_id')->where('public_id', $parentPublicId)->lockForUpdate()->firstOrFail();
            }
            $idempotencyHash = $this->commandHash($parent ? 'comment-reply' : 'comment', $confession->id, $participant->participant_hash, $idempotencyKey);
            $fingerprint = $this->fingerprint($parent ? [$confession->id, $parent->id, $body] : [$confession->id, $body]);
            $existing = ConfessionComment::query()->where('idempotency_hash', $idempotencyHash)->first();
            if ($existing) {
                abort_unless(hash_equals((string) $existing->idempotency_fingerprint, $fingerprint), 409);
                $ownership = $existing->ownership;
                if ($deviceToken !== null && $ownership?->user_id === null
                    && is_string($ownership->session_token_hash)
                    && hash_equals($ownership->session_token_hash, $this->keyedHash($request->session()->getId()))) {
                    $ownership->forceFill(['device_token_hash' => $this->keyedHash($deviceToken)])->save();
                }

                return ['confession' => $confession, 'comment' => $existing, 'recovery_code' => '', 'owner_token' => ''];
            }

            $recoveryCode = $this->randomToken();
            $ownerToken = $this->randomToken();
            $comment = ConfessionComment::query()->create([
                'origin' => $request->user() && RequireFreshModeratorMfa::isFresh($request) ? 'staff' : 'guest',
                'confession_id' => $confession->id,
                'parent_comment_id' => $parent?->id,
                'public_id' => (string) Str::uuid(),
                'status' => 'unpublished',
                'author_alias' => $participant->author_alias,
                'body' => '',
                'idempotency_hash' => $idempotencyHash,
                'idempotency_fingerprint' => $fingerprint,
            ]);
            $comment->revisions()->create(['revision' => 1, 'body' => $body, 'status' => 'pending']);
            CommentOwnership::query()->create([
                'comment_id' => $comment->id,
                'session_token_hash' => $this->keyedHash($request->session()->getId()),
                'owner_token_hash' => $this->keyedHash($ownerToken),
                'recovery_token_hash' => $this->keyedHash($recoveryCode),
                'device_token_hash' => $deviceToken ? $this->keyedHash($deviceToken) : null,
            ]);
            $confession->lock_version++;
            $confession->save();

            return ['confession' => $confession, 'comment' => $comment, 'recovery_code' => $recoveryCode, 'owner_token' => $ownerToken];
        }, (int) config('database.transaction_retries'));
    }

    /** @param list<int> $commentIds @return list<int> */
    public function activeCommentReactionIds(Request $request, Confession $confession, array $commentIds): array
    {
        if ($commentIds === []) {
            return [];
        }
        $participantHash = $this->participationHash($request, $confession);

        return DB::table('confession_comment_reactions')->whereIn('comment_id', $commentIds)
            ->where('participant_hash', $participantHash)->where('is_active', true)
            ->pluck('comment_id')->map(fn ($id): int => (int) $id)->all();
    }

    public function setCommentReaction(Request $request, string $publicId, string $commentPublicId, bool $active, string $idempotencyKey): void
    {
        DB::transaction(function () use ($request, $publicId, $commentPublicId, $active, $idempotencyKey): void {
            $confession = $this->lockPublicConfession($publicId);
            $comment = ConfessionComment::query()->publicApproved()->where('confession_id', $confession->id)
                ->where('public_id', $commentPublicId)->lockForUpdate()->firstOrFail();
            if ($comment->parent_comment_id !== null) {
                abort_unless(ConfessionComment::query()->publicApproved()->whereKey($comment->parent_comment_id)
                    ->where('confession_id', $confession->id)->exists(), 404);
            }
            $participantHash = $this->participationHash($request, $confession);
            $commandHash = $this->commandHash('comment-reaction', $confession->id, $participantHash, $idempotencyKey);
            $fingerprint = $this->fingerprint([$comment->id, $active]);
            $existing = DB::table('participation_idempotencies')->where('idempotency_hash', $commandHash)->first();
            if ($existing) {
                abort_unless(hash_equals((string) $existing->payload_fingerprint, $fingerprint), 409);

                return;
            }

            $reaction = DB::table('confession_comment_reactions')->where('comment_id', $comment->id)
                ->where('participant_hash', $participantHash)->lockForUpdate()->first();
            $wasActive = (bool) ($reaction?->is_active ?? false);
            if ($reaction) {
                DB::table('confession_comment_reactions')->where('id', $reaction->id)->update([
                    'is_active' => $active,
                    'updated_at' => now(),
                ]);
            } elseif ($active) {
                DB::table('confession_comment_reactions')->insert([
                    'comment_id' => $comment->id,
                    'participant_hash' => $participantHash,
                    'is_active' => true,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }
            if ($wasActive !== $active) {
                DB::table('confession_comments')->where('id', $comment->id)
                    ->update(['reaction_count' => DB::raw('reaction_count + '.($active ? 1 : '-1'))]);
            }
            DB::table('participation_idempotencies')->insert([
                'idempotency_hash' => $commandHash,
                'payload_fingerprint' => $fingerprint,
                'target_type' => 'comment_reaction',
                'target_id' => $comment->id,
                'action' => $active ? 'reaction_on' : 'reaction_off',
                'created_at' => now(),
            ]);
        }, (int) config('database.transaction_retries'));
    }

    /** @return array{confession: Confession, continuation: ConfessionContinuation} */
    public function submitContinuation(Request $request, string $publicId, string $body, string $idempotencyKey): array
    {
        return DB::transaction(function () use ($request, $publicId, $body, $idempotencyKey): array {
            $confession = $this->lockPublicConfession($publicId);
            abort_unless(app(GuestConfessionController::class)->canManage($request, $confession), 404);
            $commandHash = $this->commandHash('continuation', $confession->id, (string) $confession->id, $idempotencyKey);
            $fingerprint = $this->fingerprint([$confession->id, $body]);
            $existing = DB::table('participation_idempotencies')->where('idempotency_hash', $commandHash)->first();
            if ($existing) {
                abort_unless(hash_equals((string) $existing->payload_fingerprint, $fingerprint), 409);
                $continuation = ConfessionContinuation::query()->findOrFail($existing->target_id);

                return ['confession' => $confession, 'continuation' => $continuation];
            }

            $continuation = ConfessionContinuation::query()->create([
                'confession_id' => $confession->id,
                'public_id' => (string) Str::uuid(),
                'status' => 'unpublished',
                'body' => '',
            ]);
            $continuation->revisions()->create(['revision' => 1, 'body' => $body, 'status' => 'pending']);
            DB::table('participation_idempotencies')->insert([
                'idempotency_hash' => $commandHash,
                'payload_fingerprint' => $fingerprint,
                'target_type' => 'continuation',
                'target_id' => $continuation->id,
                'action' => 'submit',
                'created_at' => now(),
            ]);
            $confession->lock_version++;
            $confession->save();

            return ['confession' => $confession, 'continuation' => $continuation];
        }, (int) config('database.transaction_retries'));
    }

    public function respondToComment(Request $request, string $publicId, string $commentPublicId, string $body, string $idempotencyKey, ?int $replaceRevision = null): void
    {
        DB::transaction(function () use ($request, $publicId, $commentPublicId, $body, $idempotencyKey, $replaceRevision): void {
            $confession = $this->lockPublicConfession($publicId);
            abort_unless(app(GuestConfessionController::class)->canManage($request, $confession), 404);
            $comment = ConfessionComment::query()->where('public_id', $commentPublicId)->where('confession_id', $confession->id)->lockForUpdate()->firstOrFail();
            abort_unless($comment->status === 'public' && $comment->public_revision_id, 409);
            $commandHash = $this->commandHash('response', $confession->id, (string) $comment->id, $idempotencyKey);
            $fingerprint = $this->fingerprint([$confession->id, $comment->id, $body]);
            $existing = DB::table('participation_idempotencies')->where('idempotency_hash', $commandHash)->first();
            if ($existing) {
                abort_unless(hash_equals((string) $existing->payload_fingerprint, $fingerprint), 409);

                return;
            }

            $response = CommentResponse::query()->firstOrCreate(['comment_id' => $comment->id], ['status' => 'unpublished', 'body' => '']);
            abort_unless(in_array($response->status, ['unpublished', 'rejected'], true), 409);
            $pending = $response->revisions()->where('status', 'pending')->lockForUpdate()->first();
            abort_unless($pending?->id === $replaceRevision, 409);
            $pending?->forceFill(['status' => 'cancelled'])->save();
            $response->status = 'unpublished';
            $revisionNumber = (int) $response->revisions()->max('revision') + 1;
            $response->revisions()->create(['revision' => $revisionNumber, 'body' => $body, 'status' => 'pending']);
            $response->lock_version++;
            $response->save();
            DB::table('participation_idempotencies')->insert([
                'idempotency_hash' => $commandHash,
                'payload_fingerprint' => $fingerprint,
                'target_type' => 'comment_response',
                'target_id' => $response->id,
                'action' => 'submit',
                'created_at' => now(),
            ]);
            $confession->lock_version++;
            $confession->save();
        }, (int) config('database.transaction_retries'));
    }

    public function setReviewsOpen(Request $request, string $publicId, bool $open, string $idempotencyKey): Confession
    {
        return DB::transaction(function () use ($request, $publicId, $open, $idempotencyKey): Confession {
            $confession = Confession::query()->where('public_id', $publicId)->lockForUpdate()->firstOrFail();
            abort_unless(app(GuestConfessionController::class)->canManage($request, $confession), 404);
            $commandHash = $this->commandHash('reviews', $confession->id, (string) $confession->id, $idempotencyKey);
            $fingerprint = $this->fingerprint([$confession->id, $open]);
            $existing = DB::table('participation_idempotencies')->where('idempotency_hash', $commandHash)->first();
            if ($existing) {
                abort_unless(hash_equals((string) $existing->payload_fingerprint, $fingerprint), 409);

                return $confession;
            }
            $confession->reviews_open = $open;
            $confession->lock_version++;
            $confession->save();
            DB::table('participation_idempotencies')->insert([
                'idempotency_hash' => $commandHash,
                'payload_fingerprint' => $fingerprint,
                'target_type' => 'confession',
                'target_id' => $confession->id,
                'action' => $open ? 'reviews_open' : 'reviews_close',
                'created_at' => now(),
            ]);

            return $confession;
        }, (int) config('database.transaction_retries'));
    }

    public function setSupport(Request $request, string $publicId, bool $active, string $idempotencyKey): bool
    {
        return DB::transaction(function () use ($request, $publicId, $active, $idempotencyKey): bool {
            $confession = $this->lockPublicConfession($publicId);
            $participantHash = $this->supportHash($request, $confession);
            $commandHash = $this->commandHash('support', $confession->id, $participantHash, $idempotencyKey);
            $fingerprint = $this->fingerprint([$confession->id, $active]);
            $existingCommand = DB::table('participation_idempotencies')->where('idempotency_hash', $commandHash)->first();
            if ($existingCommand) {
                abort_unless(hash_equals((string) $existingCommand->payload_fingerprint, $fingerprint), 409);

                return $this->hasSupport($request, $confession);
            }

            $reaction = ConfessionSupportReaction::query()->where('confession_id', $confession->id)->where('participant_hash', $participantHash)->lockForUpdate()->first();
            $wasActive = (bool) $reaction?->is_active;
            if (! $reaction) {
                $reaction = ConfessionSupportReaction::query()->create([
                    'confession_id' => $confession->id,
                    'participant_hash' => $participantHash,
                    'is_active' => $active,
                ]);
            } else {
                $reaction->is_active = $active;
                $reaction->save();
            }
            if ($wasActive !== $active) {
                $confession->support_count = max(0, (int) $confession->support_count + ($active ? 1 : -1));
                DB::table('confessions')->where('id', $confession->id)->update(['support_count' => $confession->support_count]);
            }
            DB::table('participation_idempotencies')->insert([
                'idempotency_hash' => $commandHash,
                'payload_fingerprint' => $fingerprint,
                'target_type' => 'confession',
                'target_id' => $confession->id,
                'action' => $active ? 'support_on' : 'support_off',
                'created_at' => now(),
            ]);

            return $active;
        }, (int) config('database.transaction_retries'));
    }

    private function lockPublicConfession(string $publicId): Confession
    {
        $confession = Confession::query()->public()->where('public_id', $publicId)->lockForUpdate()->firstOrFail();

        return $confession;
    }

    private function participant(Request $request, Confession $confession): ConfessionParticipant
    {
        $hash = $this->participationHash($request, $confession);
        $participant = ConfessionParticipant::query()->where('confession_id', $confession->id)->where('participant_hash', $hash)->lockForUpdate()->first();
        if ($participant) {
            return $participant;
        }

        return ConfessionParticipant::query()->create([
            'confession_id' => $confession->id,
            'participant_hash' => $hash,
            'author_alias' => AuthorAlias::generate(),
        ]);
    }

    private function participationHash(Request $request, Confession $confession): string
    {
        return $this->keyedHash('participation|'.$confession->id.'|'.$request->session()->get('lavbe_participation_session', $request->session()->getId()));
    }

    private function supportHash(Request $request, Confession $confession): string
    {
        $session = $request->session();

        return $this->keyedHash('participation|'.$confession->id.'|'.$session->get('lavbe_support_session', $session->get('lavbe_participation_session', $session->getId())));
    }

    private function enqueue(Confession $confession, string $eventType, ?int $targetId): void
    {
        $eventKey = hash('sha256', implode('|', [$confession->id, $confession->visibility_version, $eventType, $targetId ?? 0]));
        ParticipationOutbox::query()->firstOrCreate(['event_key' => $eventKey], [
            'confession_id' => $confession->id,
            'event_type' => $eventType,
            'visibility_version' => $confession->visibility_version,
            'target_id' => $targetId,
            'occurred_at' => now(),
        ]);
    }

    private function commandHash(string $action, int $confessionId, string $actorHash, string $key): string
    {
        return $this->keyedHash('participation-command|'.$action.'|'.$confessionId.'|'.$actorHash.'|'.$key);
    }

    private function fingerprint(array $payload): string
    {
        return $this->keyedHash(json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
    }

    private function keyedHash(string $value): string
    {
        return hash_hmac('sha256', $value, (string) config('app.key'));
    }

    private function randomToken(): string
    {
        return rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
    }
}
