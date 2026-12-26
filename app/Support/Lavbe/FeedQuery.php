<?php

namespace App\Support\Lavbe;

use App\Models\Confession;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

class FeedQuery
{
    /** @return Builder<Confession> */
    private function collection(string $locale, ?string $category, string $order = 'new', ?string $subtopic = null): Builder
    {
        $query = $subtopic === null
            ? Confession::query()->public()->where('confessions.locale', $locale)
                ->when($category !== null, fn ($query) => $query->where('confessions.category_key', $category))
            : app(Subtopics::class)->stories($locale, $category, $subtopic);
        if ($order === 'weekly') {
            $now = now();
            $weekStart = $now->copy()->setTimezone(config('feed.week_timezone'))
                ->startOfWeek(CarbonInterface::MONDAY)->setTimezone($now->timezone);
            $query->whereBetween('confessions.published_at', [$weekStart, $now]);
        }

        return $query;
    }

    /** @return array<string, int> Story counts, including uncategorized rows for home pagination. */
    public function countsByCategory(string $locale, string $order): array
    {
        return $this->collection($locale, null, $order)
            ->select('confessions.category_key')->selectRaw('COUNT(*) AS story_count')
            ->groupBy('confessions.category_key')->toBase()->get()
            ->mapWithKeys(static fn ($row): array => [(string) $row->category_key => (int) $row->story_count])
            ->all();
    }

    public function countPublished(string $locale, ?string $category): int
    {
        return $this->collection($locale, $category)->count();
    }

    /** @return Builder<Confession> */
    public function build(string $locale, ?string $category, string $order, ?string $subtopic = null): Builder
    {
        $query = $this->collection($locale, $category, $order, $subtopic);
        $query->select('confessions.*')->withPublicActivity();

        if ($order === 'popular') {
            $eligible = DB::table('confessions as ranked_confessions')
                ->join('confession_revisions as ranked_revisions', function ($join): void {
                    $join->on('ranked_revisions.id', '=', 'ranked_confessions.public_revision_id')
                        ->on('ranked_revisions.confession_id', '=', 'ranked_confessions.id')
                        ->where('ranked_revisions.status', 'approved');
                })
                ->where('ranked_confessions.locale', $locale)
                ->when($category !== null, fn ($q) => $q->where('ranked_confessions.category_key', $category))
                ->where('ranked_confessions.status', 'public')
                ->whereNull('ranked_confessions.deleted_at')
                ->where('ranked_confessions.published_at', '<=', now());
            $supports = (clone $eligible)
                ->join('confession_support_reactions as reactions', 'reactions.confession_id', '=', 'ranked_confessions.id')
                ->select('reactions.confession_id')->selectRaw('COUNT(*) AS supports')
                ->where('reactions.is_active', true)
                ->groupBy('reactions.confession_id');
            $commenters = (clone $eligible)
                ->join('confession_comments as comments', 'comments.confession_id', '=', 'ranked_confessions.id')
                ->join('confession_comment_revisions as revisions', function ($join): void {
                    $join->on('revisions.id', '=', 'comments.public_revision_id')
                        ->on('revisions.comment_id', '=', 'comments.id')
                        ->where('revisions.status', 'approved');
                })
                ->select('comments.confession_id')->selectRaw('COUNT(DISTINCT comments.author_alias) AS commenters')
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
