<?php

namespace App\Support\Automation\Review;

use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Models\ConfessionCommentRevision;
use App\Models\ConfessionRevision;
use App\Support\Lavbe\LocaleRegistry;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

final readonly class ReviewCandidate
{
    private function __construct(
        public Confession $parent,
        public Confession|ConfessionComment $target,
        public ConfessionRevision|ConfessionCommentRevision $revision,
    ) {}

    /** Select IDs only. Repeat all checks under the same parent lock used by human decisions. */
    public static function pending(string $kind, array $locales): Builder
    {
        $comments = $kind === 'comment';
        $target = $comments ? 'c' : 'p';
        $query = DB::table('confessions as p');
        if ($comments) {
            $query->join('confession_comments as c', 'c.confession_id', '=', 'p.id')
                ->join('confession_comment_revisions as r', 'r.comment_id', '=', 'c.id')
                ->whereNull('c.parent_comment_id')->where('p.status', 'public')->where('p.reviews_open', true)
                ->whereNotNull('p.published_at')->whereNotNull('p.public_revision_id');
        } else {
            $query->join('confession_revisions as r', 'r.confession_id', '=', 'p.id')
                ->where('p.ever_public', false)->whereNotNull('p.age_confirmed_at');
        }

        return $query->whereIn('p.locale', $locales)->whereNull('p.staff_assignee_id')
            ->whereNull('p.deleted_at')->whereNull('p.republish_requested_at')
            ->where($target.'.origin', 'guest')->where($target.'.status', 'unpublished')
            ->whereNull($target.'.published_at')->whereNull($target.'.first_published_at')->whereNull($target.'.public_revision_id')
            ->where('r.revision', 1)->where('r.status', 'pending')
            ->when(config('automation.notice_since'), fn (Builder $q, $date) => $q->where('r.created_at', '>=', $date))
            ->where('r.created_at', '>=', now()->subMinutes((int) config('review.max_age_minutes')))
            ->whereNotExists(fn (Builder $q) => $q->from('ai_reviews')->where('kind', $kind)->whereColumn('revision_id', 'r.id'))
            ->whereNotExists(fn (Builder $q) => $q->from('report_groups')->where('status', 'pending')->whereColumn('confession_id', 'p.id'))
            ->whereNotExists(fn (Builder $q) => $q->from('moderation_appeals')->where('status', 'pending')->whereColumn('confession_id', 'p.id'))
            ->select(['p.id as confession_id', 'p.locale', 'p.lock_version as parent_version',
                $target.'.id as target_id', $target.'.lock_version as target_version', 'r.id as revision_id', 'r.created_at'])
            ->orderBy('r.created_at')->orderBy('r.id');
    }

    public static function lock(object $row): ?self
    {
        $parent = Confession::query()->whereKey($row->confession_id)->lockForUpdate()->first();
        if (! $parent || $parent->locale !== $row->locale || $parent->lock_version !== (int) $row->parent_version
            || $parent->deleted_at || $parent->staff_assignee_id || $parent->republish_requested_at) {
            return null;
        }

        if ($row->kind === 'comment') {
            if (! $parent->reviews_open || ! Confession::query()->public()->whereKey($parent->id)->exists()) {
                return null;
            }
            $target = $parent->comments()->whereKey($row->target_id)->whereNull('parent_comment_id')->lockForUpdate()->first();
        } else {
            if ($row->kind !== 'confession' || ! $parent->age_confirmed_at || $parent->ever_public || (int) $row->target_id !== $parent->id) {
                return null;
            }
            $target = $parent;
        }
        if (! $target || $target->origin !== 'guest' || $target->status !== 'unpublished' || $target->public_revision_id
            || $target->first_published_at || $target->published_at || $target->lock_version !== (int) $row->target_version) {
            return null;
        }

        $revision = $target->revisions()->orderByDesc('revision')->lockForUpdate()->first();
        if (! $revision || $revision->id !== (int) $row->revision_id || (int) $revision->revision !== 1 || $revision->status !== 'pending'
            || ! $revision->created_at || (config('automation.notice_since') && $revision->created_at->lt(config('automation.notice_since')))
            || $revision->created_at->lt(now()->subMinutes((int) config('review.max_age_minutes')))) {
            return null;
        }
        foreach (['report_groups', 'moderation_appeals'] as $table) {
            if (DB::table($table)->where('confession_id', $parent->id)->where('status', 'pending')->lockForUpdate()->first()) {
                return null;
            }
        }

        return new self($parent, $target, $revision);
    }

    public function risk(): ?string
    {
        $story = $this->revision instanceof ConfessionRevision;
        $category = $story ? $this->revision->category_key : $this->parent->category_key;
        if ($story && $this->revision->author_display_name !== null) {
            return 'privacy';
        }
        $risk = LocalRisk::reason(($this->revision->title ?? '')."\n".$this->revision->body);
        if ($risk !== null) {
            return $risk;
        }
        if (! app(LocaleRegistry::class)->category($category ?? '') || trim((string) $this->revision->body) === ''
            || ($story && trim((string) $this->revision->title) === '')) {
            return 'other';
        }

        // A comment can depend on sensitive context. Never forward its parent to a provider.
        return $story ? null : LocalRisk::reason($this->parent->title."\n".$this->parent->body);
    }
}
