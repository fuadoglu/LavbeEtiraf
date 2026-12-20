<?php

namespace App\Support\Automation\Review;

use App\Models\ModerationAudit;
use App\Models\ModeratorGrant;
use App\Models\User;
use App\Support\Automation\Engine;
use Carbon\CarbonInterface;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class ReviewMonitor
{
    public static function scope(string $locale, string $kind): string
    {
        $version = [$locale, $kind, Engine::profile()['model'], config('automation.policy')];
        if ($kind === 'confession' && config('review.subtopics') === true) {
            // A different provider schema needs fresh independent review comparisons.
            $version[] = 'subtopics-v1';
        }

        return hash('sha256', json_encode($version, JSON_THROW_ON_ERROR));
    }

    public static function summary(string $locale, string $kind): array
    {
        $scope = self::scope($locale, $kind);
        $stopped = DB::table('ai_review_pilots')->where('scope', $scope)->whereNotNull('stopped_at')->exists();
        $base = DB::table('ai_reviews')->where('scope', $scope);
        $recent = (clone $base)->where('created_at', '>=', now()->subDays((int) config('review.evidence_days')))
            ->whereIn('state', ['shadow', 'approved'])->whereNotNull('wait_seconds')
            ->orderByDesc('id')->limit((int) config('review.observations'))
            ->get(['verdict', 'state', 'human_decision', 'wait_seconds']);
        $evidence = $recent->where('state', 'shadow')->whereIn('human_decision', ['approve', 'reject', 'request_changes']);
        $safe = $evidence->where('verdict', 'safe');
        $unsafe = $safe->where('human_decision', '!=', 'approve')->count();
        $referred = $evidence->where('verdict', '!=', 'safe')->where('human_decision', 'approve')->count();
        $latencies = $recent->pluck('wait_seconds')->sort()->values();
        $samples = self::cases([$locale])->where('review.scope', $scope)->count();
        $urgent = self::cases([$locale], 'urgent')->where('review.scope', $scope)->count();
        $qualified = ! $stopped && ! $unsafe && $safe->count() >= max(1, (int) config('review.min_safe_comparisons'))
            && $samples < (int) config('review.max_unchecked') && (int) config('review.sample_percent') > 0;

        $decisions = (clone $base)->where('state', 'approved')
            ->selectRaw('COUNT(*) AS total, COUNT(hidden_at) AS hidden, COUNT(restored_at) AS restored')->first();

        return [
            'compared' => $evidence->count(), 'safe' => $safe->count(), 'disagreements' => $unsafe + $referred,
            'unsafe' => $unsafe, 'referred' => $referred,
            'approved' => (int) $decisions->total, 'hidden' => (int) $decisions->hidden, 'restored' => (int) $decisions->restored,
            'samples' => $samples, 'urgent' => $urgent, 'stopped' => $stopped, 'qualified' => $qualified,
            'median' => $latencies->median(), 'p95' => $latencies->get((int) ceil(0.95 * $latencies->count()) - 1),
        ];
    }

    /** Only include a live, exact version. Never expose model suggestions in the ordinary decision queue. */
    public static function cases(array $locales, string $bucket = 'sample'): Builder
    {
        abort_unless(in_array($bucket, ['sample', 'urgent'], true), 422);
        $sample = $bucket === 'sample';
        $query = DB::table('ai_reviews as review')
            ->join('confessions as parent', 'parent.id', '=', 'review.confession_id')
            ->leftJoin('confession_revisions as story_revision', fn ($join) => $join
                ->on('story_revision.confession_id', '=', 'parent.id')->on('story_revision.id', '=', 'review.revision_id')
                ->where('review.kind', 'confession'))
            ->leftJoin('confession_comments as comment', fn ($join) => $join
                ->on('comment.confession_id', '=', 'parent.id')->on('comment.id', '=', 'review.target_id')
                ->where('review.kind', 'comment'))
            ->leftJoin('confession_comment_revisions as comment_revision', fn ($join) => $join
                ->on('comment_revision.comment_id', '=', 'comment.id')->on('comment_revision.id', '=', 'review.revision_id'))
            ->whereIn('review.locale', $locales)->whereColumn('parent.locale', 'review.locale')
            ->where(function (Builder $query) use ($sample) {
                $query->where(function (Builder $story) use ($sample) {
                    $story->where('review.kind', 'confession')
                        ->where('parent.status', $sample ? 'public' : 'unpublished')
                        ->where('story_revision.status', $sample ? 'approved' : 'pending')
                        ->when($sample, fn ($q) => $q->whereColumn('parent.public_revision_id', 'review.revision_id'));
                })->orWhere(function (Builder $comment) use ($sample) {
                    $comment->where('review.kind', 'comment')->where('parent.status', 'public')
                        ->where('comment.status', $sample ? 'public' : 'unpublished')
                        ->where('comment_revision.status', $sample ? 'approved' : 'pending')
                        ->when($sample, fn ($q) => $q->whereColumn('comment.public_revision_id', 'review.revision_id'));
                });
            });
        if ($sample) {
            $query->where('review.state', 'approved')->where('review.sample', true);
        } else {
            $query->whereIn('review.state', ['shadow', 'local'])->where('review.verdict', 'urgent');
        }

        return $query->select(['review.id', 'review.locale', 'review.kind', 'review.confession_id', 'review.target_id',
            'review.revision_id', 'review.reason', 'review.created_at', 'parent.title as parent_title',
            'story_revision.title as title', 'parent.lock_version as parent_lock_version'])
            ->selectRaw('COALESCE(story_revision.body, comment_revision.body) AS body, COALESCE(comment.lock_version, parent.lock_version) AS lock_version')
            ->orderBy('review.id');
    }

    /** A confirming second review cannot modify publication or overturn a hide. */
    public static function clearSample(User $actor, int $id): void
    {
        DB::transaction(function () use ($actor, $id) {
            $row = DB::table('ai_reviews')->where('id', $id)->firstOrFail();
            DB::table('confessions')->where('id', $row->confession_id)->lockForUpdate()->firstOrFail();
            $grant = ModeratorGrant::activeForLocale($actor, $row->locale)->lockForUpdate()->first();
            abort_unless($grant, 404);
            $current = self::cases([$row->locale])->where('review.id', $id)->lockForUpdate()->first();
            abort_unless($current, 409);
            DB::table('ai_reviews')->where('id', $id)->update(['sample' => false, 'human_decision' => 'approve']);
            ModerationAudit::query()->create([
                'actor_user_id' => $actor->id,
                'grant_snapshot' => ['grant_id' => $grant->id, 'role' => $grant->role, 'locale' => $grant->locale, 'review_id' => $id],
                'target_type' => $row->kind, 'target_key' => (string) $row->target_id,
                'revision_id' => $row->revision_id, 'decision' => 'sample_ok', 'reason_code' => 'acceptable',
                'previous_state' => 'public', 'new_state' => 'public',
                'expected_lock_version' => $current->lock_version, 'resulting_lock_version' => $current->lock_version,
                'request_id' => (string) Str::uuid(), 'created_at' => now(),
            ]);
        }, (int) config('database.transaction_retries'));
    }

    /** Called under the ordinary human decision lock. A corrected language/topic is not a safe match. */
    public static function observe(string $kind, int $revisionId, string $decision, ?CarbonInterface $submitted): void
    {
        if (! in_array($kind, ['comment', 'confession'], true)) {
            return;
        }
        $row = DB::table('ai_reviews')->where('kind', $kind)->where('revision_id', $revisionId)
            ->whereIn('state', ['shadow', 'approved'])->lockForUpdate()->first();
        if (! $row) {
            return;
        }
        $update = DB::table('ai_reviews')->where('id', $row->id);
        if ($decision === 'hide') {
            $update->update(['hidden_at' => now(), 'sample' => false]);
        } elseif ($decision === 'restore') {
            $update->update(['restored_at' => now()]);

            return;
        } elseif ($row->state === 'shadow' && $row->human_decision === null && $decision !== 'terminal_delete') {
            $update->update(['human_decision' => $decision, 'wait_seconds' => self::wait($submitted)]);
        } else {
            return;
        }
        if ($row->verdict === 'safe' && in_array($decision, ['hide', 'reject', 'request_changes'], true)) {
            $stopped = DB::table('ai_review_pilots')->where('scope', $row->scope)->whereNull('stopped_at')->update(['stopped_at' => now()]);
            if ($stopped) {
                // Re-open the entire affected pilot, including previously confirmed samples.
                DB::table('ai_reviews')->where('scope', $row->scope)->where('state', 'approved')
                    ->whereNull('hidden_at')->update(['sample' => true]);
            }
        }
    }

    public static function wait(?CarbonInterface $submitted): ?int
    {
        return $submitted ? max(0, now()->getTimestamp() - $submitted->getTimestamp()) : null;
    }
}
