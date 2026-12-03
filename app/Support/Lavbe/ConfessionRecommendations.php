<?php

namespace App\Support\Lavbe;

use App\Models\Confession;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

class ConfessionRecommendations
{
    /** @return Collection<int, Confession> */
    public function for(Confession $confession, string $currentCategory): Collection
    {
        $poolSize = max(1, (int) config('lavbe.recommendation_pool_per_category'));
        $cacheKey = 'lavbe:recommendations:v2:'.$confession->locale.':'.$poolSize;
        $candidateIds = Cache::remember(
            $cacheKey,
            max(1, (int) config('lavbe.recommendation_pool_cache_seconds')),
            fn (): array => $this->candidateIdsByCategory((string) $confession->locale, $poolSize),
        );
        $ids = collect($candidateIds)->flatten()->unique()->values();

        if ($ids->isEmpty()) {
            return collect();
        }

        $candidates = Confession::query()->public()
            ->where('locale', $confession->locale)
            ->whereKeyNot($confession->getKey())
            ->whereNotNull('category_key')
            ->where('category_key', '!=', $currentCategory)
            ->whereIn('confessions.id', $ids)
            ->with(['publicRevision' => fn ($revision) => $revision
                ->where('status', 'approved')->select('id', 'confession_id', 'title')])
            ->get(['confessions.id', 'public_id', 'locale', 'category_key', 'public_revision_id'])
            ->toBase()
            ->filter(fn (Confession $story): bool => $story->publicRevision !== null)
            ->groupBy('category_key');

        $limit = max(1, (int) config('lavbe.recommendation_count'));
        $relatedCategories = config('lavbe.recommendation_related_categories')[$currentCategory] ?? [];
        $related = $candidates->only($relatedCategories)->shuffle();
        $discovery = $candidates->except($relatedCategories)->shuffle();
        $relatedSlots = $discovery->isNotEmpty() && $limit > 1 ? $limit - 1 : $limit;

        return $related->take($relatedSlots)
            ->concat($discovery)
            ->concat($related->slice($relatedSlots))
            ->take($limit)
            ->map(fn (Collection $stories): Confession => $stories->random())
            ->values();
    }

    /** @return array<string, list<int>> */
    private function candidateIdsByCategory(string $locale, int $poolSize): array
    {
        $ranked = Confession::query()->public()
            ->where('locale', $locale)
            ->whereNotNull('category_key')
            ->select(['confessions.id', 'confessions.category_key'])
            ->selectRaw('ROW_NUMBER() OVER (PARTITION BY confessions.category_key ORDER BY confessions.support_count DESC, confessions.published_at DESC, confessions.id DESC) AS support_rank')
            ->selectRaw('ROW_NUMBER() OVER (PARTITION BY confessions.category_key ORDER BY confessions.published_at DESC, confessions.id DESC) AS recency_rank');

        $recentSlots = intdiv($poolSize, 2);

        return DB::query()->fromSub($ranked, 'ranked_recommendations')
            ->where('support_rank', '<=', $poolSize)
            ->orWhere('recency_rank', '<=', $recentSlots)
            ->get(['id', 'category_key', 'support_rank', 'recency_rank'])
            ->groupBy('category_key')
            ->map(fn (Collection $stories): array => $stories
                ->where('recency_rank', '<=', $recentSlots)->sortBy('recency_rank')
                ->concat($stories->sortBy('support_rank'))
                ->unique('id')->take($poolSize)->pluck('id')->map(fn ($id): int => (int) $id)->all())
            ->all();
    }
}
