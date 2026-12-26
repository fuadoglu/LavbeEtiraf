<?php

namespace App\Support\Moderation;

use App\Http\Controllers\GuestConfessionController;
use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Models\ModerationAppeal;
use App\Models\ModerationAudit;
use App\Models\ModeratorGrant;
use App\Models\User;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Participation\ParticipationService;
use Illuminate\Database\QueryException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class AppealService
{
    public function commentAppealState(ConfessionComment $comment): string
    {
        $hide = $this->currentCommentHide($comment);
        if (! $hide) {
            return $comment->status === 'hidden' && $comment->parent_comment_id !== null ? 'inherited' : 'unavailable';
        }
        if ($this->hasAppeal($hide)) {
            return 'submitted';
        }

        return $this->liveThread($comment) ? 'available' : 'unavailable';
    }

    private function currentCommentHide(ConfessionComment $comment, bool $lock = false): ?ModerationAudit
    {
        if ($comment->status !== 'hidden' || ! $comment->confession()->public()->exists()) {
            return null;
        }

        // A parent hide increments the reply version without a separate decision on the reply.
        return ModerationAudit::query()->where('target_type', 'comment')
            ->where('target_key', (string) $comment->id)->where('decision', 'hide_comment')
            ->where('revision_id', $comment->public_revision_id)
            ->where('new_state', 'hidden')->where('resulting_lock_version', $comment->lock_version)
            ->when($lock, fn ($query) => $query->lockForUpdate())->latest('id')->first();
    }

    private function liveThread(ConfessionComment $comment): bool
    {
        return $comment->parent_comment_id === null
            || $comment->parent()->publicApproved()->where('confession_id', $comment->confession_id)->exists();
    }

    private function hasAppeal(ModerationAudit $hide): bool
    {
        return ModerationAppeal::query()->where('hide_audit_id', $hide->id)->exists();
    }

    public function submit(Request $request, string $locale, string $type, string $publicId, string $details, string $idempotencyKey): ModerationAppeal
    {
        abort_unless(in_array($type, ['confession', 'comment'], true), 404);
        $meta = $this->targetMeta($locale, $type, $publicId);
        $ownerHash = $this->assertOwnerAndHash($request, $type, $meta['target']);
        $idempotencyHash = $this->keyedHash('appeal-submit|'.$ownerHash.'|'.$idempotencyKey);
        $details = mb_substr(trim(strip_tags($details)), 0, (int) config('lavbe.limits.appeal_details'), 'UTF-8');
        abort_unless($details !== '', 422);
        $fingerprint = $this->keyedHash(json_encode([
            $type, $meta['target']->id, $meta['confession']->id, $details,
        ], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));

        try {
            return DB::transaction(function () use ($request, $locale, $type, $meta, $ownerHash, $idempotencyHash, $fingerprint, $details): ModerationAppeal {
                $confession = Confession::query()->whereKey($meta['confession']->id)->lockForUpdate()->firstOrFail();
                if ($type === 'confession') {
                    $target = Confession::query()->whereKey($meta['target']->id)->lockForUpdate()->firstOrFail();
                    abort_unless($target->locale === app(LocaleRegistry::class)->contentCode($locale) && $target->status === 'hidden', 404);
                    abort_unless(app(GuestConfessionController::class)->canManage($request, $target), 404);
                    $targetType = 'confession';
                } else {
                    $target = ConfessionComment::query()->whereKey($meta['target']->id)->where('confession_id', $confession->id)->lockForUpdate()->firstOrFail();
                    abort_unless(app(ParticipationService::class)->ownsComment($request, $target), 404);
                    $targetType = 'comment';
                    $hideAudit = $this->currentCommentHide($target, true);
                    abort_unless($hideAudit && $this->liveThread($target), 404);
                }

                $existing = ModerationAppeal::query()->where('idempotency_hash', $idempotencyHash)->first();
                if ($existing) {
                    abort_unless(hash_equals((string) $existing->payload_fingerprint, $fingerprint), 409);
                    if ($targetType === 'comment') {
                        abort_unless((int) $existing->hide_audit_id === (int) $hideAudit->id, 409);
                    }

                    return $existing;
                }
                if ($targetType === 'confession') {
                    $hideAudit = ModerationAudit::query()->where('target_type', 'confession')
                        ->where('target_key', (string) $target->id)->where('decision', 'hide')
                        ->where('new_state', 'hidden')->orderByDesc('id')->lockForUpdate()->first();
                    abort_unless($hideAudit && (int) $hideAudit->resulting_lock_version <= (int) $target->lock_version, 404);
                }
                abort_if($this->hasAppeal($hideAudit), 409);

                return ModerationAppeal::query()->create([
                    'target_type' => $targetType,
                    'target_id' => $target->id,
                    'confession_id' => $confession->id,
                    'hide_audit_id' => $hideAudit->id,
                    'owner_hash' => $ownerHash,
                    'idempotency_hash' => $idempotencyHash,
                    'payload_fingerprint' => $fingerprint,
                    'details' => $details,
                    'status' => 'pending',
                    'lock_version' => 1,
                ]);
            }, (int) config('database.transaction_retries'));
        } catch (QueryException $exception) {
            $existing = ModerationAppeal::query()->where('idempotency_hash', $idempotencyHash)->first();
            if ($existing) {
                abort_unless(hash_equals((string) $existing->payload_fingerprint, $fingerprint), 409);

                return $existing;
            }
            if (ModerationAppeal::query()->where('target_type', $type)->where('target_id', $meta['target']->id)
                ->whereHas('hideAudit', fn ($query) => $query->where('decision', $type === 'confession' ? 'hide' : 'hide_comment'))
                ->exists()) {
                abort(409);
            }
            throw $exception;
        }
    }

    public static function superseded(ModerationAppeal $appeal, Confession|ConfessionComment $target, Confession $confession): bool
    {
        if ($target->status !== 'hidden' || ($appeal->target_type === 'comment' && $confession->status !== 'public')) {
            return true;
        }

        // A previous appeal never authorizes undoing a more recent moderation decision.
        return ModerationAudit::query()->where('target_type', $appeal->target_type)
            ->where('target_key', (string) $target->id)
            ->whereIn('decision', ['hide', 'restore', 'hide_comment', 'restore_comment'])
            ->where('id', '>', $appeal->hide_audit_id)->exists();
    }

    public function resolve(
        User $actor,
        int $appealId,
        int $expectedAppealLockVersion,
        int $expectedParentLockVersion,
        int $expectedTargetLockVersion,
        int $revisionId,
        string $decision,
        string $reasonCode,
        string $idempotencyKey,
        string $requestId,
    ): void {
        abort_unless(in_array($decision, ['uphold', 'restore', 'close'], true), 422);
        abort_unless(in_array($reasonCode, ['privacy', 'harassment', 'threat', 'spam', 'explicit', 'legal', 'other'], true), 422);
        $meta = ModerationAppeal::query()->findOrFail($appealId);
        $idempotencyHash = hash_hmac('sha256', 'appeal-resolution|'.$actor->id.'|'.$idempotencyKey, (string) config('app.key'));
        $fingerprint = $this->keyedHash(json_encode([
            $appealId, $expectedAppealLockVersion, $expectedParentLockVersion, $expectedTargetLockVersion,
            $revisionId, $decision, $reasonCode,
        ], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));

        DB::transaction(function () use ($actor, $appealId, $expectedAppealLockVersion, $expectedParentLockVersion, $expectedTargetLockVersion, $revisionId, $decision, $reasonCode, $idempotencyKey, $requestId, $idempotencyHash, $fingerprint, $meta): void {
            $confession = Confession::query()->whereKey($meta->confession_id)->lockForUpdate()->firstOrFail();
            $appeal = ModerationAppeal::query()->whereKey($appealId)->where('confession_id', $confession->id)->lockForUpdate()->firstOrFail();
            $existing = ModerationAudit::query()->where('idempotency_hash', $idempotencyHash)->first();
            if ($existing) {
                abort_unless(hash_equals((string) $existing->idempotency_fingerprint, $fingerprint), 409);

                return;
            }
            $grant = ModeratorGrant::activeForLocale($actor, $confession->locale)->lockForUpdate()->first();
            abort_if(! $grant, 404);
            abort_unless($appeal->status === 'pending' && $appeal->lock_version === $expectedAppealLockVersion, 409);
            abort_unless($confession->lock_version === $expectedParentLockVersion, 409);
            $this->assertDifferentReviewerWhenAvailable($actor, $appeal);
            $target = $appeal->target_type === 'confession'
                ? $confession
                : ConfessionComment::query()->whereKey($appeal->target_id)->where('confession_id', $confession->id)->lockForUpdate()->firstOrFail();
            abort_unless((int) $target->id === (int) $appeal->target_id
                && $target->lock_version === $expectedTargetLockVersion
                && (int) $target->public_revision_id === $revisionId, 409);
            abort_unless(($decision === 'close') === self::superseded($appeal, $target, $confession), 409);
            if ($decision === 'restore') {
                if ($appeal->target_type === 'confession') {
                    app(ModerationService::class)->decide(
                        $actor, $target->id, $revisionId, $expectedParentLockVersion, 'restore', $reasonCode, null, null,
                        $idempotencyKey, true, $requestId,
                    );
                } else {
                    app(ModerationService::class)->decideParticipation(
                        $actor, 'comment', $target->id, $revisionId, $expectedTargetLockVersion, $expectedParentLockVersion,
                        'restore', $reasonCode, $idempotencyKey, $requestId,
                    );
                }
                $target->refresh();
            }

            $audit = ModerationAudit::query()->create([
                'actor_user_id' => $actor->id,
                'grant_snapshot' => ['grant_id' => $grant->id, 'role' => $grant->role, 'locale' => $grant->locale],
                'target_type' => 'appeal',
                'target_key' => (string) $appeal->id,
                'target_public_id' => $confession->public_id,
                'revision_id' => $revisionId ?: null,
                'decision' => $decision.'_appeal',
                'reason_code' => $reasonCode,
                'reason' => $reasonCode,
                'previous_state' => 'pending',
                'new_state' => $target->status,
                'expected_lock_version' => $expectedAppealLockVersion,
                'resulting_lock_version' => $expectedAppealLockVersion + 1,
                'idempotency_hash' => $idempotencyHash,
                'idempotency_fingerprint' => $fingerprint,
                'request_id' => $requestId,
                'created_at' => now(),
            ]);
            $appeal->forceFill([
                'status' => 'resolved',
                'staff_assignee_id' => null,
                'resolution' => $decision,
                'reviewed_by_user_id' => $actor->id,
                'resolution_audit_id' => $audit->id,
                'reviewed_at' => now(),
                'lock_version' => $appeal->lock_version + 1,
            ])->save();
        }, (int) config('database.transaction_retries'));
    }

    /** @return array{confession: Confession, target: Confession|ConfessionComment} */
    private function targetMeta(string $locale, string $type, string $publicId): array
    {
        if ($type === 'confession') {
            $confession = Confession::query()->where('public_id', $publicId)->where('locale', app(LocaleRegistry::class)->contentCode($locale))->firstOrFail();

            return ['confession' => $confession, 'target' => $confession];
        }
        $target = ConfessionComment::query()->with('confession')
            ->where('public_id', $publicId)->whereHas('confession', fn ($query) => $query->where('locale', app(LocaleRegistry::class)->contentCode($locale)))
            ->firstOrFail();

        return ['confession' => $target->confession, 'target' => $target];
    }

    private function assertOwnerAndHash(Request $request, string $type, Confession|ConfessionComment $target): string
    {
        $owned = $target instanceof Confession
            ? app(GuestConfessionController::class)->canManage($request, $target)
            : app(ParticipationService::class)->ownsComment($request, $target);
        abort_unless($owned, 404);

        // Ownership is checked again under lock. A device change is not a new appellant.
        return $this->keyedHash('appeal-owner|'.$type.'|'.$target->getKey());
    }

    private function assertDifferentReviewerWhenAvailable(User $actor, ModerationAppeal $appeal): void
    {
        $originalActorId = (int) $appeal->hideAudit?->actor_user_id;
        if ($originalActorId !== (int) $actor->id) {
            return;
        }
        $otherQualifiedReviewerExists = ModeratorGrant::query()->where('is_active', true)->whereNull('revoked_at')
            ->where(fn ($query) => $query->where(fn ($moderator) => $moderator->where('role', 'moderator')->where('locale', $appeal->confession->locale))
                ->orWhere(fn ($admin) => $admin->where('role', 'admin')->where('locale', '*')))
            ->where('user_id', '<>', $actor->id)
            ->whereHas('user.moderatorMfa', fn ($query) => $query->whereNotNull('confirmed_at'))
            ->exists();
        abort_if($otherQualifiedReviewerExists, 409);
    }

    private function keyedHash(string $value): string
    {
        return hash_hmac('sha256', $value, (string) config('app.key'));
    }
}
