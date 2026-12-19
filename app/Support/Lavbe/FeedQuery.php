<?php

namespace App\Support\Lavbe;

use App\Models\Confession;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

class FeedQuery
{
    /** @return Builder<Confession> */
    private function collection(string $locale, ?string $category, bool $fiction): Builder
    {
        return Confession::query()->public()->where('confessions.locale', $locale)
            ->where('confessions.origin', $fiction ? '=' : '!=', 'ai')
            ->when($category !== null, fn ($query) => $query->where('confessions.category_key', $category));
    }

    public function hasFiction(string $locale, ?string $category): bool
    {
        return $this->collection($locale, $category, true)->exists();
    }

    /** @return Builder<Confession> */
    public function fiction(string $locale, ?string $category): Builder
    {
        return $this->collection($locale, $category, true)->select('confessions.*')->withPublicActivity()
            ->orderByDesc('confessions.published_at')->orderByDesc('confessions.id');
    }

    /** @return Builder<Confession> */
    public function build(string $locale, ?string $category, string $order, ?string $subtopic = null): Builder
    {
        $query = $subtopic === null ? $this->collection($locale, $category, false)
            : app(Subtopics::class)->stories($locale, $category, $subtopic);
        $query->select('confessions.*')->withPublicActivity();

        if ($order === 'weekly') {
            $now = now();
            $weekStart = $now->copy()->setTimezone(config('feed.week_timezone'))
                ->startOfWeek(CarbonInterface::MONDAY)->setTimezone($now->timezone);
            $query->whereBetween('confessions.published_at', [$weekStart, $now]);
        } elseif ($order === 'popular') {
            $supports = DB::table('confession_support_reactions as reactions')
                ->join('confessions as ranked_confessions', 'ranked_confessions.id', '=', 'reactions.confession_id')
                ->join('confession_revisions as ranked_revisions', function ($join): void {
                    $join->on('ranked_revisions.id', '=', 'ranked_confessions.public_revision_id')
                        ->on('ranked_revisions.confession_id', '=', 'ranked_confessions.id')
                        ->where('ranked_revisions.status', 'approved');
                })
                ->select('reactions.confession_id')->selectRaw('COUNT(*) AS supports')
                ->where('ranked_confessions.locale', $locale)
                ->where('ranked_confessions.origin', '!=', 'ai')
                ->where('ranked_confessions.status', 'public')
                ->whereNotNull('ranked_confessions.published_at')
                ->where('reactions.is_active', true)
                ->groupBy('reactions.confession_id');
            $commenters = DB::table('confession_comments as comments')
                ->join('confessions as ranked_confessions', 'ranked_confessions.id', '=', 'comments.confession_id')
                ->join('confession_revisions as ranked_parent_revisions', function ($join): void {
                    $join->on('ranked_parent_revisions.id', '=', 'ranked_confessions.public_revision_id')
                        ->on('ranked_parent_revisions.confession_id', '=', 'ranked_confessions.id')
                        ->where('ranked_parent_revisions.status', 'approved');
                })
                ->join('confession_comment_revisions as revisions', function ($join): void {
                    $join->on('revisions.id', '=', 'comments.public_revision_id')
                        ->on('revisions.comment_id', '=', 'comments.id')
                        ->where('revisions.status', 'approved');
                })
                ->select('comments.confession_id')->selectRaw('COUNT(DISTINCT comments.author_alias) AS commenters')
                ->where('ranked_confessions.locale', $locale)
                ->where('ranked_confessions.origin', '!=', 'ai')
                ->where('ranked_confessions.status', 'public')
                ->whereNotNull('ranked_confessions.published_at')
                ->where('comments.origin', '!=', 'ai')
                ->where('comments.status', 'public')
                ->whereNotNull('comments.published_at')
                ->groupBy('comments.confession_id');

            $query->leftJoinSub($supports, 'ranked_supports', 'ranked_supports.confession_id', '=', 'confessions.id')
                ->leftJoinSub($commenters, 'ranked_commenters', 'ranked_commenters.confession_id', '=', 'confessions.id');

            $query->reorder()->orderByRaw('COALESCE(ranked_supports.supports, 0) * ? + COALESCE(ranked_commenters.commenters, 0) * ? DESC', [
                (int) config('feed.support_weight'), (int) config('feed.commenter_weight'),
            ]);
        }

        return $query->orderByDesc('confessions.published_at')->orderByDesc('confessions.id');
    }
}
