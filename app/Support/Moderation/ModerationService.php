<?php

namespace App\Support\Moderation;

use App\Models\CommentResponse;
use App\Models\CommentResponseRevision;
use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Models\ConfessionCommentRevision;
use App\Models\ConfessionContinuation;
use App\Models\ConfessionContinuationRevision;
use App\Models\ConfessionRevision;
use App\Models\ModerationAudit;
use App\Models\ModerationOutbox;
use App\Models\ModeratorGrant;
use App\Models\User;
use App\Support\Automation\Engine;
use App\Support\Automation\Review\ReviewCandidate;
use App\Support\Automation\Review\ReviewMonitor;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\Subtopics;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class ModerationService
{
    private const DECISIONS = ['approve', 'request_changes', 'reject', 'hide', 'restore', 'terminal_delete'];

    /** @return array{confession: Confession, replayed: bool} */
    public function decide(
        User $actor,
        int $confessionId,
        int $revisionId,
        int $expectedLockVersion,
        string $decision,
        string $reasonCode,
        ?string $authorMessage,
        ?string $internalNote,
        string $idempotencyKey,
        bool $restoreReviewed,
        string $requestId,
        ?string $contentLocale = null,
        ?string $categoryKey = null,
        bool $terminalDeleteConfirmed = false,
        ?string $subtopicKey = null,
    ): array {
        abort_unless(in_array($decision, self::DECISIONS, true), 422);
        abort_unless(DecisionReasons::allows($decision, $reasonCode), 422);
        $idempotencyHash = hash_hmac('sha256', 'moderation|'.$actor->id.'|'.$idempotencyKey, (string) config('app.key'));
        $payloadFingerprint = hash_hmac('sha256', json_encode([
            'confession_id' => $confessionId,
            'revision_id' => $revisionId,
            'expected_lock_version' => $expectedLockVersion,
            'decision' => $decision,
            'reason_code' => $reasonCode,
            'author_message' => $authorMessage,
            'internal_note' => $internalNote,
            'restore_reviewed' => $restoreReviewed,
            ...($contentLocale === null ? [] : ['content_locale' => $contentLocale]),
            ...($categoryKey === null ? [] : ['category_key' => $categoryKey]),
            ...($subtopicKey === null ? [] : ['subtopic_key' => $subtopicKey]),
            ...($terminalDeleteConfirmed ? ['terminal_delete_confirmed' => true] : []),
        ], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR), (string) config('app.key'));

        try {
            return DB::transaction(function () use ($actor, $confessionId, $revisionId, $expectedLockVersion, $decision, $reasonCode, $authorMessage, $internalNote, $idempotencyHash, $payloadFingerprint, $restoreReviewed, $requestId, $contentLocale, $categoryKey, $terminalDeleteConfirmed, $subtopicKey): array {
                $existing = ModerationAudit::query()->where('idempotency_hash', $idempotencyHash)->first();
                if ($existing) {
                    abort_unless(hash_equals((string) $existing->idempotency_fingerprint, $payloadFingerprint), 409);

                    return ['confession' => Confession::query()->findOrFail($confessionId), 'replayed' => true];
                }

                $confession = Confession::query()->whereKey($confessionId)->lockForUpdate()->first();
                abort_if(! $confession, 404);

                $grant = ModeratorGrant::activeForLocale($actor, $confession->locale)
                    ->when($decision === 'terminal_delete', fn ($query) => $query->where('role', 'admin'))
                    ->lockForUpdate()->first();
                abort_if(! $grant, 404);
                abort_if($decision === 'terminal_delete' && (! $terminalDeleteConfirmed || $reasonCode !== 'legal'), 422);
                abort_if($confession->lock_version !== $expectedLockVersion, 409);

                $revision = ConfessionRevision::query()
                    ->whereKey($revisionId)
                    ->where('confession_id', $confession->id)
                    ->lockForUpdate()
                    ->first();
                abort_if(! $revision, 404);

                $previousState = (string) $confession->status;
                $previousLocale = $confession->locale;
                $publicationGrant = $grant;
                if ($contentLocale !== null) {
                    abort_unless($decision === 'approve' && $previousState === 'unpublished'
                        && ! $confession->ever_public && $confession->public_revision_id === null, 409);
                    abort_unless(in_array($contentLocale, array_column(app(LocaleRegistry::class)->all(), 'code'), true), 422);
                    $publicationGrant = ModeratorGrant::activeForLocale($actor, $contentLocale)->lockForUpdate()->first();
                    abort_unless($publicationGrant, 404);
                    $confession->locale = $contentLocale;
                }
                $previousPublicHash = $confession->public_revision_id
                    ? $this->revisionHash(ConfessionRevision::query()->find($confession->public_revision_id))
                    : null;
                $eventType = null;
                $safeReason = $this->sanitizeMessage($reasonCode);
                $safeAuthorMessage = $authorMessage === null ? null : $this->sanitizeMessage($authorMessage);

                if (in_array($decision, ['approve', 'request_changes', 'reject'], true)) {
                    abort_unless($revision->status === 'pending', 409);
                    if ($decision === 'approve') {
                        abort_unless(in_array($confession->status, ['unpublished', 'public', 'withdrawn'], true), 409);
                    }
                    if ($confession->status === 'withdrawn' && $decision === 'approve') {
                        abort_if(! $confession->republish_requested_at, 409);
                    }
                    if ($decision === 'approve' && ! app(LocaleRegistry::class)->category($categoryKey ?? $revision->category_key ?? '')) {
                        throw ValidationException::withMessages(['category_key' => __('staffflow.category')]);
                    }
                    if ($decision === 'approve' && $subtopicKey !== null && $subtopicKey !== 'none'
                        && ! in_array($subtopicKey, app(Subtopics::class)->keys($categoryKey ?? $revision->category_key), true)) {
                        throw ValidationException::withMessages(['subtopic_key' => __('topics.invalid')]);
                    }
                    if ($decision === 'approve' && $categoryKey !== null && $categoryKey !== $revision->category_key) {
                        // The author's subtopic belongs only to the original category.
                        $corrected = $revision->only(['title', 'author_display_name', 'body', 'response_expectation']);
                        $revision->forceFill(['status' => 'cancelled'])->save();
                        $revision = $confession->revisions()->create($corrected + [
                            'revision' => (int) $confession->revisions()->max('revision') + 1,
                            'category_key' => $categoryKey,
                            'status' => 'pending',
                        ]);
                    }
                    $revision->forceFill([
                        'status' => match ($decision) {
                            'approve' => 'approved',
                            'request_changes' => 'changes_requested',
                            default => 'rejected',
                        },
                        'reviewed_by_user_id' => $actor->id,
                        'reviewed_at' => now(),
                        'moderator_message' => $safeAuthorMessage,
                    ])->save();

                    if ($decision === 'reject' && $confession->status === 'withdrawn') {
                        $confession->republish_requested_at = null;
                    }
                    if ($decision === 'approve') {
                        $this->publishStory($confession, $revision);
                        $eventType = 'publish';
                    }
                } elseif ($decision === 'hide') {
                    abort_unless(in_array($confession->status, ['public', 'withdrawn'], true), 409);
                    abort_unless((int) $confession->public_revision_id === $revision->id && $revision->status === 'approved', 409);
                    $confession->public_before_hide = $previousState === 'public';
                    $confession->revisions()->where('status', 'pending')->update(['status' => 'cancelled']);
                    $confession->republish_requested_at = null;
                    $confession->status = 'hidden';
                    $eventType = 'hide';
                } elseif ($decision === 'restore') {
                    abort_unless($confession->status === 'hidden', 409);
                    abort_unless($restoreReviewed && (int) $confession->public_revision_id === $revision->id && $revision->status === 'approved', 422);
                    // Lifting a moderation hold cannot undo a withdrawal by the author.
                    $confession->status = $confession->public_before_hide ? 'public' : 'withdrawn';
                    $confession->public_before_hide = false;
                    $eventType = $confession->status === 'public' ? 'restore' : 'withdraw';
                } else {
                    abort_unless(in_array($confession->status, ['unpublished', 'public', 'withdrawn', 'hidden'], true), 409);
                    ConfessionErasure::scrub($confession, now());
                    $eventType = 'terminal_delete';
                }

                $confession->staff_assignee_id = null;
                $confession->lock_version++;
                $confession->visibility_version++;
                $confession->save();

                ModerationAudit::query()->create([
                    'actor_user_id' => $actor->id,
                    'grant_snapshot' => [
                        'grant_id' => $grant->id, 'role' => $grant->role, 'locale' => $grant->locale,
                        ...($previousLocale === $confession->locale ? [] : [
                            'previous_content_locale' => $previousLocale,
                            'new_content_locale' => $confession->locale,
                            'publication_grant_id' => $publicationGrant->id,
                        ]),
                    ],
                    'target_type' => 'confession',
                    'target_key' => (string) $confession->id,
                    'target_public_id' => $confession->public_id,
                    'revision_id' => $revision->id,
                    'decision' => $decision,
                    'reason_code' => $reasonCode,
                    'reason' => $safeReason,
                    'internal_note_hash' => $internalNote ? hash_hmac('sha256', $this->sanitizeMessage($internalNote), (string) config('app.key')) : null,
                    'author_message_hash' => $safeAuthorMessage ? hash_hmac('sha256', $safeAuthorMessage, (string) config('app.key')) : null,
                    'previous_state' => $previousState,
                    'new_state' => $confession->status,
                    'expected_lock_version' => $expectedLockVersion,
                    'resulting_lock_version' => $confession->lock_version,
                    'previous_public_revision_hash' => $previousPublicHash,
                    'new_public_revision_hash' => $confession->status === 'public'
                        ? $this->revisionHash($decision === 'approve' ? $revision : ConfessionRevision::query()->find($confession->public_revision_id))
                        : null,
                    'idempotency_hash' => $idempotencyHash,
                    'idempotency_fingerprint' => $payloadFingerprint,
                    'request_id' => $requestId,
                    'created_at' => now(),
                ]);

                // The author choice is immutable. Only an explicit correction overrides it.
                $topicCorrected = $decision === 'approve' && $subtopicKey !== null && $subtopicKey !== $revision->subtopic_key;
                if ($topicCorrected) {
                    app(SubtopicDecision::class)->apply($confession, $publicationGrant, $subtopicKey, $requestId);
                }
                if ($confession->origin === 'guest') {
                    $corrected = $topicCorrected || $revision->id !== $revisionId || $previousLocale !== $confession->locale;
                    ReviewMonitor::observe('confession', $revisionId, $corrected ? 'corrected' : $decision, $revision->created_at);
                }
                if ($eventType !== null) {
                    $this->queueOutbox($confession, $eventType, $decision === 'approve' ? $revision : null);
                }

                return ['confession' => $confession, 'replayed' => false];
            }, (int) config('database.transaction_retries'));
        } catch (QueryException $exception) {
            $existing = ModerationAudit::query()->where('idempotency_hash', $idempotencyHash)->first();
            if (! $existing) {
                throw $exception;
            }
            abort_unless(hash_equals((string) $existing->idempotency_fingerprint, $payloadFingerprint), 409);

            return ['confession' => Confession::query()->findOrFail($confessionId), 'replayed' => true];
        }
    }

    public function decideParticipation(
        User $actor,
        string $type,
        int $targetId,
        int $revisionId,
        int $expectedLockVersion,
        int $expectedParentLockVersion,
        string $decision,
        string $reasonCode,
        string $idempotencyKey,
        string $requestId,
    ): void {
        abort_unless(in_array($type, ['comment', 'response', 'continuation'], true), 422);
        abort_unless(in_array($decision, ['approve', 'reject', 'hide', 'restore'], true), 422);
        abort_unless(DecisionReasons::allows($decision, $reasonCode), 422);
        $targetMeta = $this->participationTarget($type, $targetId);
        $confessionId = $targetMeta['confession_id'];
        $idempotencyHash = hash_hmac('sha256', 'participation-moderation|'.$actor->id.'|'.$type.'|'.$idempotencyKey, (string) config('app.key'));
        $fingerprint = hash_hmac('sha256', json_encode([
            $type, $targetId, $revisionId, $expectedLockVersion, $expectedParentLockVersion, $decision, $reasonCode,
        ], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR), (string) config('app.key'));

        DB::transaction(function () use ($actor, $type, $targetId, $revisionId, $expectedLockVersion, $expectedParentLockVersion, $decision, $reasonCode, $idempotencyHash, $fingerprint, $requestId, $confessionId): void {
            $existing = ModerationAudit::query()->where('idempotency_hash', $idempotencyHash)->first();
            if ($existing) {
                abort_unless(hash_equals((string) $existing->idempotency_fingerprint, $fingerprint), 409);

                return;
            }
            $confession = Confession::query()->whereKey($confessionId)->lockForUpdate()->firstOrFail();
            $grant = ModeratorGrant::activeForLocale($actor, $confession->locale)->lockForUpdate()->first();
            abort_if(! $grant, 404);
            abort_unless($confession->lock_version === $expectedParentLockVersion, 409);
            abort_unless($confession->status === 'public', 409);
            [$target, $revision] = $this->lockParticipationTarget($type, $targetId, $revisionId, $confessionId);
            abort_unless($target->lock_version === $expectedLockVersion, 409);
            if ($type === 'comment' && $target->parent_comment_id !== null && in_array($decision, ['approve', 'restore'], true)) {
                abort_unless(ConfessionComment::query()->publicApproved()->whereKey($target->parent_comment_id)
                    ->where('confession_id', $confession->id)->exists(), 409);
            }
            if ($type === 'response' && in_array($decision, ['approve', 'restore'], true)) {
                abort_unless($target->comment()->publicApproved()->exists(), 409);
            }
            $previousState = (string) $target->status;
            $eventType = null;
            if ($decision === 'approve') {
                abort_unless($target->status === 'unpublished' && $revision->status === 'pending', 409);
                $revision->forceFill(['status' => 'approved', 'reviewed_by_user_id' => $actor->id, 'reviewed_at' => now()])->save();
                $this->publishParticipation($target, $revision, $type);
                $eventType = $type === 'comment' ? 'comment_activity' : 'publish_'.$type;
            } elseif ($decision === 'reject') {
                abort_unless($target->status === 'unpublished' && $revision->status === 'pending', 409);
                $revision->forceFill(['status' => 'rejected', 'reviewed_by_user_id' => $actor->id, 'reviewed_at' => now()])->save();
                $target->status = 'rejected';
            } elseif ($decision === 'hide') {
                abort_unless($target->status === 'public', 409);
                $target->status = 'hidden';
                $target->body = '';
                $eventType = 'hide_'.$type;
                if ($type === 'comment') {
                    CommentResponseRevision::query()->where('status', 'pending')
                        ->whereHas('response.comment', fn ($comment) => $comment->where('confession_id', $confessionId)
                            ->where(fn ($thread) => $thread->whereKey($target->id)->orWhere('parent_comment_id', $target->id)))
                        ->update(['status' => 'cancelled']);
                    $target->response()->where('status', 'public')->update([
                        'status' => 'hidden',
                        'body' => '',
                        'visibility_version' => DB::raw('visibility_version + 1'),
                        'updated_at' => now(),
                    ]);
                    if ($target->parent_comment_id === null) {
                        $replyIds = ConfessionComment::query()->where('parent_comment_id', $target->id)->pluck('id');
                        if ($replyIds->isNotEmpty()) {
                            ConfessionComment::query()->whereIn('id', $replyIds)->where('status', 'public')->update([
                                'status' => 'hidden', 'body' => '',
                                'lock_version' => DB::raw('lock_version + 1'),
                                'visibility_version' => DB::raw('visibility_version + 1'), 'updated_at' => now(),
                            ]);
                            ConfessionComment::query()->whereIn('id', $replyIds)->where('status', 'unpublished')->update([
                                'status' => 'rejected', 'body' => '',
                                'lock_version' => DB::raw('lock_version + 1'),
                                'visibility_version' => DB::raw('visibility_version + 1'), 'updated_at' => now(),
                            ]);
                            DB::table('confession_comment_revisions')->whereIn('comment_id', $replyIds)->where('status', 'pending')
                                ->update(['status' => 'cancelled', 'updated_at' => now()]);
                            DB::table('comment_responses')->whereIn('comment_id', $replyIds)->where('status', 'public')->update([
                                'status' => 'hidden', 'body' => '',
                                'visibility_version' => DB::raw('visibility_version + 1'), 'updated_at' => now(),
                            ]);
                        }
                    }
                }
            } else {
                abort_unless($target->status === 'hidden' && $revision->status === 'approved', 409);
                abort_unless((int) $target->public_revision_id === (int) $revision->id, 409);
                $target->forceFill(['status' => 'public', 'body' => $revision->body]);
                $eventType = $type === 'comment' ? 'comment_activity' : 'restore_'.$type;
            }
            $target->lock_version++;
            $target->visibility_version++;
            $target->save();
            $confession->lock_version++;
            if ($eventType !== null) {
                $confession->visibility_version++;
                if ($type === 'continuation' && $confession->status === 'public') {
                    $confession->public_updated_at = now();
                }
            }
            $confession->save();
            ModerationAudit::query()->create([
                'actor_user_id' => $actor->id,
                'grant_snapshot' => ['grant_id' => $grant->id, 'role' => $grant->role, 'locale' => $grant->locale],
                'target_type' => $type,
                'target_key' => (string) $target->id,
                'target_public_id' => $confession->public_id,
                'revision_id' => $revisionId,
                'decision' => $decision.'_'.$type,
                'reason_code' => $reasonCode,
                'reason' => $this->sanitizeMessage($reasonCode),
                'previous_state' => $previousState,
                'new_state' => $target->status,
                'expected_lock_version' => $expectedLockVersion,
                'resulting_lock_version' => $target->lock_version,
                'idempotency_hash' => $idempotencyHash,
                'idempotency_fingerprint' => $fingerprint,
                'request_id' => $requestId,
                'created_at' => now(),
            ]);
            if ($type === 'comment' && $target->origin === 'guest') {
                ReviewMonitor::observe($type, $revisionId, $decision, $revision->created_at);
            }
            if ($type === 'continuation' && $eventType !== null && $confession->status === 'public') {
                $this->queueOutbox($confession, 'update_continuation', null);
            }
        }, (int) config('database.transaction_retries'));
    }

    private function publishStory(Confession $confession, ConfessionRevision $revision): void
    {
        $confession->forceFill([
            'status' => 'public',
            'title' => $revision->title ?? '',
            'body' => $revision->body,
            'excerpt' => Str::limit(trim(preg_replace('/\s+/u', ' ', $revision->body) ?? ''), (int) config('lavbe.seo_description_excerpt'), ''),
            'category_key' => $revision->category_key,
            'response_expectation' => $revision->response_expectation,
            'public_revision_id' => $revision->id,
            'published_at' => $confession->published_at ?? now(),
            'first_published_at' => $confession->first_published_at ?? $confession->published_at ?? now(),
            'public_updated_at' => now(),
            'ever_public' => true,
            'republish_requested_at' => null,
        ]);
    }

    private function publishParticipation(ConfessionComment|ConfessionContinuation|CommentResponse $target, ConfessionCommentRevision|ConfessionContinuationRevision|CommentResponseRevision $revision, string $type): void
    {
        $target->forceFill([
            'status' => 'public',
            'body' => $revision->body,
            'public_revision_id' => $revision->id,
            'published_at' => now(),
            ...($type === 'comment' ? ['first_published_at' => $target->first_published_at ?? now()] : []),
        ]);
    }

    /**
     * Restricted system principal. No user account, messages, category changes, adverse actions or ad privileges.
     * The caller can only supply an ephemeral observation ID from the current transaction.
     */
    public function approveReviewed(int $reviewId): bool
    {
        if (DB::transactionLevel() === 0) {
            return false;
        }
        $row = DB::table('ai_reviews')->where('id', $reviewId)->where('state', 'eligible')
            ->where('verdict', 'safe')->where('reason', 'acceptable')->lockForUpdate()->first();
        if (! $row || ! app(Engine::class)->enabled('approve', $row->locale, $row->kind)
            || $row->scope !== ReviewMonitor::scope($row->locale, $row->kind)) {
            return false;
        }

        $pilot = DB::table('ai_review_pilots')->where('scope', $row->scope)->lockForUpdate()->first();
        if (! $pilot || $pilot->stopped_at || ! ReviewMonitor::summary($row->locale, $row->kind)['qualified']) {
            return false;
        }
        $candidate = ReviewCandidate::lock($row);
        if (! $candidate || $candidate->risk() !== null) {
            return false;
        }
        $parent = $candidate->parent;
        $target = $candidate->target;
        $revision = $candidate->revision;
        $story = $target instanceof Confession;
        $revision->forceFill(['status' => 'approved', 'reviewed_by_user_id' => null, 'reviewed_at' => now()])->save();
        if ($story) {
            $this->publishStory($parent, $revision);
        } else {
            $this->publishParticipation($target, $revision, 'comment');
            $target->lock_version++;
            $target->visibility_version++;
            $target->save();
        }
        $parent->lock_version++;
        $parent->visibility_version++;
        $parent->save();

        ModerationAudit::query()->create([
            'actor_user_id' => null,
            'grant_snapshot' => [
                'role' => 'automation', 'locale' => $row->locale, 'review_id' => $row->id,
                'model' => $row->model, 'policy' => $row->policy,
            ],
            'target_type' => $row->kind, 'target_key' => (string) $target->id,
            'target_public_id' => $parent->public_id, 'revision_id' => $revision->id,
            'decision' => $story ? 'approve' : 'approve_comment',
            'reason_code' => 'acceptable', 'reason' => 'acceptable',
            'previous_state' => 'unpublished', 'new_state' => 'public',
            'expected_lock_version' => $row->target_version, 'resulting_lock_version' => $target->lock_version,
            'new_public_revision_hash' => $story ? $this->revisionHash($revision) : null,
            'idempotency_hash' => hash('sha256', 'pilot|'.$row->kind.'|'.$revision->id),
            'request_id' => (string) Str::uuid(), 'created_at' => now(),
        ]);
        if ($story) {
            $this->queueOutbox($parent, 'publish', $revision);
        }
        DB::table('ai_reviews')->where('id', $reviewId)->update([
            'state' => 'approved', 'sample' => random_int(1, 100) <= (int) config('review.sample_percent'),
            'wait_seconds' => ReviewMonitor::wait($revision->created_at),
        ]);

        return true;
    }

    /** @return array{confession_id: int} */
    private function participationTarget(string $type, int $targetId): array
    {
        if ($type === 'comment') {
            $target = ConfessionComment::query()->findOrFail($targetId);

            return ['confession_id' => (int) $target->confession_id];
        }
        if ($type === 'continuation') {
            $target = ConfessionContinuation::query()->findOrFail($targetId);

            return ['confession_id' => (int) $target->confession_id];
        }
        $response = CommentResponse::query()->with('comment')->findOrFail($targetId);

        return ['confession_id' => (int) $response->comment->confession_id];
    }

    /** @return array{0: ConfessionComment|ConfessionContinuation|CommentResponse, 1: ConfessionCommentRevision|ConfessionContinuationRevision|CommentResponseRevision} */
    private function lockParticipationTarget(string $type, int $targetId, int $revisionId, int $confessionId): array
    {
        if ($type === 'comment') {
            $target = ConfessionComment::query()->whereKey($targetId)->where('confession_id', $confessionId)->lockForUpdate()->firstOrFail();
            $revision = ConfessionCommentRevision::query()->whereKey($revisionId)->where('comment_id', $target->id)->lockForUpdate()->firstOrFail();
        } elseif ($type === 'continuation') {
            $target = ConfessionContinuation::query()->whereKey($targetId)->where('confession_id', $confessionId)->lockForUpdate()->firstOrFail();
            $revision = ConfessionContinuationRevision::query()->whereKey($revisionId)->where('continuation_id', $target->id)->lockForUpdate()->firstOrFail();
        } else {
            $target = CommentResponse::query()->whereKey($targetId)->whereHas('comment', fn ($query) => $query->where('confession_id', $confessionId))->lockForUpdate()->firstOrFail();
            $revision = CommentResponseRevision::query()->whereKey($revisionId)->where('response_id', $target->id)->lockForUpdate()->firstOrFail();
        }

        return [$target, $revision];
    }

    private function queueOutbox(Confession $confession, string $eventType, ?ConfessionRevision $revision): void
    {
        $revisionHash = $this->revisionHash($revision);
        $eventKey = hash('sha256', implode('|', [$confession->public_id, $confession->visibility_version, $eventType]));
        ModerationOutbox::query()->create([
            'event_key' => $eventKey,
            'target_public_id' => $confession->public_id,
            'event_type' => $eventType,
            'visibility_version' => $confession->visibility_version,
            'revision_id' => $revision?->id,
            'revision_hash' => $revisionHash,
            'locale' => $confession->locale,
            'category_key' => $confession->category_key,
            'occurred_at' => now(),
        ]);
    }

    private function revisionHash(?ConfessionRevision $revision): ?string
    {
        if (! $revision) {
            return null;
        }

        return hash_hmac('sha256', json_encode([
            'title' => $revision->title,
            'author_display_name' => $revision->author_display_name,
            'body' => $revision->body,
            'category_key' => $revision->category_key,
            ...($revision->subtopic_key !== null ? ['subtopic_key' => $revision->subtopic_key] : []),
        ], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR), (string) config('app.key'));
    }

    private function sanitizeMessage(string $value): string
    {
        $value = strip_tags($value);
        $value = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', $value) ?? '';

        return mb_substr(trim($value), 0, (int) config('lavbe.limits.sanitized_message'), 'UTF-8');
    }
}
