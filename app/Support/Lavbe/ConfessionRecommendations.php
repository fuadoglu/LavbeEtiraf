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

    public function __construct(private readonly LocaleRegistry $locales) {}

    /** @return Collection<int, Confession> */
    public function for(Request $request, Confession $confession, string $currentCategory): Collection
    {
        $storyId = (int) $confession->getKey();
        $interactive = $request->isMethod('GET')
            && ! preg_match('/prefetch|prerender/i', $request->header('Purpose').' '.$request->header('Sec-Purpose'));
        $history = $interactive ? $request->session()->get(self::SESSION_KEY, []) : [];
        $saved = collect($history[$storyId] ?? []);
        $poolSize = max(1, (int) config('lavbe.recommendation_pool_per_category'));
        $fiction = $confession->origin === 'ai';
        $cacheKey = 'lavbe:recommendations:v3:'.$confession->locale.':'.(int) $fiction.':'.$poolSize;
        $candidateIds = Cache::remember(
            $cacheKey,
            max(1, (int) config('lavbe.recommendation_pool_cache_seconds')),
            fn (): array => $this->candidateIdsByCategory((string) $confession->locale, $poolSize, $fiction),
        );
        $ids = collect($candidateIds)->flatten()->merge($saved)->unique()->values();
        $candidates = $ids->isEmpty() ? collect() : Confession::query()->public()
            ->where('locale', $confession->locale)
            ->where('origin', $fiction ? '=' : '!=', 'ai')
            ->whereKeyNot($confession->getKey())
            ->whereNotNull('category_key')
            ->where('category_key', '!=', $currentCategory)
            ->whereIn('confessions.id', $ids)
            ->with(['publicRevision' => fn ($revision) => $revision
                ->where('status', 'approved')->select('id', 'confession_id', 'title')])
            ->get(['confessions.id', 'public_id', 'locale', 'category_key', 'public_revision_id', 'support_count', 'unique_read_count'])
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
            fn (Confession $story): float => count(array_intersect($terms, $this->titleTerms((string) $story->publicRevision->title)))
                + $this->engagement($story),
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

    // Consented reads and active supports have different denominators. Saturate
    // them separately, so a single support on a new story is never a 100% rate.
    private function engagement(Confession $story): float
    {
        $reads = $story->unique_read_count;
        $support = $story->support_count;
        $weight = min(1, max(0, (float) config('feed.recommendation_support_weight')));

        return $weight * ($support / ($support + max(1, (int) config('feed.recommendation_support_prior'))))
            + (1 - $weight) * ($reads / ($reads + max(1, (int) config('feed.recommendation_read_prior'))));
    }

    /** @return array<string, list<int>> */
    private function candidateIdsByCategory(string $locale, int $poolSize, bool $fiction): array
    {
        $recentSlots = intdiv($poolSize, 2);
        $batch = null;
        // Limit each ordered index lookup before UNION. Ranking an entire language
        // on every cache miss scales with all historical publications.
        foreach ($this->locales->catalog()['categories'] as $topic) {
            foreach (['recent' => $recentSlots, 'supported' => $poolSize] as $order => $limit) {
                if (! $limit) {
                    continue;
                }
                $pool = Confession::query()->public()
                    ->where('locale', $locale)->where('category_key', $topic['key'])
                    ->where('origin', $fiction ? '=' : '!=', 'ai')
                    ->select(['id', 'category_key', 'support_count', 'published_at'])
                    ->selectRaw('? AS pool', [$order])
                    ->when($order === 'supported', fn ($query) => $query->orderByDesc('support_count'))
                    ->orderByDesc('published_at')->orderByDesc('id')->limit($limit);
                $part = DB::query()->fromSub($pool, 'recommendation_candidates');
                $batch = $batch ? $batch->unionAll($part) : $part;
            }
        }

        return $batch->get()->groupBy('category_key')
            ->map(fn (Collection $stories): array => $stories
                ->where('pool', 'recent')->sortBy([['published_at', 'desc'], ['id', 'desc']])
                ->concat($stories->where('pool', 'supported')->sortBy([
                    ['support_count', 'desc'], ['published_at', 'desc'], ['id', 'desc'],
                ]))
                ->unique('id')->take($poolSize)->pluck('id')->map(fn ($id): int => (int) $id)->all())
            ->all();
    }
}
