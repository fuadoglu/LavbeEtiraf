<?php

namespace App\Support\Lavbe;

use App\Models\Confession;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

class ConfessionRecommendations
{
    private const SESSION_KEY = 'confession_recommendations';

    /** @return Collection<int, Confession> */
    public function for(Request $request, Confession $confession, string $currentCategory): Collection
    {
        $storyId = (int) $confession->getKey();
        $interactive = $request->isMethod('GET')
            && ! preg_match('/prefetch|prerender/i', $request->header('Purpose').' '.$request->header('Sec-Purpose'));
        $history = $interactive ? $request->session()->get(self::SESSION_KEY, []) : [];
        $saved = collect($history[$storyId] ?? []);
        $poolSize = max(1, (int) config('lavbe.recommendation_pool_per_category'));
        $cacheKey = 'lavbe:recommendations:v2:'.$confession->locale.':'.$poolSize;
        $candidateIds = Cache::remember(
            $cacheKey,
            max(1, (int) config('lavbe.recommendation_pool_cache_seconds')),
            fn (): array => $this->candidateIdsByCategory((string) $confession->locale, $poolSize),
        );
        $ids = collect($candidateIds)->flatten()->merge($saved)->unique()->values();
        $candidates = $ids->isEmpty() ? collect() : Confession::query()->public()
            ->where('locale', $confession->locale)
            ->whereKeyNot($confession->getKey())
            ->whereNotNull('category_key')
            ->where('category_key', '!=', $currentCategory)
            ->whereIn('confessions.id', $ids)
            ->with(['publicRevision' => fn ($revision) => $revision
                ->where('status', 'approved')->select('id', 'confession_id', 'title')])
            ->get(['confessions.id', 'public_id', 'locale', 'category_key', 'public_revision_id', 'is_editorial_example'])
            ->toBase()
            ->filter(fn (Confession $story): bool => $story->publicRevision !== null)
            ->keyBy('id');

        $seen = array_keys($history);
        $unread = $candidates->except($seen);
        $limit = max(1, (int) config('lavbe.recommendation_count'));
        $selection = $saved->map(fn (int $id) => $unread->get($id))
            ->filter()->unique('category_key')->take($limit)->values();
        $relatedCategories = config('lavbe.recommendation_related_categories')[$currentCategory] ?? [];
        $terms = $this->titleTerms((string) $confession->publicRevision->title);
        $this->fill($selection, $unread, $relatedCategories, $terms, $limit);
        $visited = $candidates->only($seen);
        foreach ($saved->map(fn (int $id) => $visited->get($id))->filter() as $story) {
            if ($selection->count() < $limit && ! $selection->contains('category_key', $story->category_key)) {
                $selection->push($story);
            }
        }
        $this->fill($selection, $visited, $relatedCategories, $terms, $limit);

        if ($interactive) {
            unset($history[$storyId]);
            $history[$storyId] = $selection->pluck('id')->map(fn ($id): int => (int) $id)->all();
            $request->session()->put(self::SESSION_KEY, array_slice(
                $history, -max(1, (int) config('lavbe.recommendation_session_story_limit')), null, true,
            ));
        }

        return $selection;
    }

    private function fill(Collection $selection, Collection $candidates, array $relatedCategories, array $terms, int $limit): void
    {
        $remaining = $limit - $selection->count();
        if ($remaining <= 0) {
            return;
        }

        $groups = $candidates->groupBy('category_key')->except($selection->pluck('category_key')->all());
        $rank = fn (Collection $stories): Confession => $stories->shuffle()->sortByDesc(
            fn (Confession $story): int => count(array_intersect($terms, $this->titleTerms((string) $story->publicRevision->title))),
        )->first();
        $related = $groups->only($relatedCategories)->shuffle();
        $discovery = $groups->except($relatedCategories)->shuffle();
        $hasDiscovery = $selection->contains(fn (Confession $story): bool => ! in_array($story->category_key, $relatedCategories, true));
        $relatedSlots = ! $hasDiscovery && $discovery->isNotEmpty() && $limit > 1
            ? max(0, $remaining - 1)
            : $remaining;

        $related->take($relatedSlots)
            ->concat($discovery)
            ->concat($related->slice($relatedSlots))
            ->take($remaining)
            ->map($rank)
            ->each(fn (Confession $story) => $selection->push($story));
    }

    /** @return list<string> */
    private function titleTerms(string $title): array
    {
        preg_match_all('/[\p{L}\p{M}]{4,}/u', mb_strtolower($title), $matches);

        return array_values(array_unique($matches[0]));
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
