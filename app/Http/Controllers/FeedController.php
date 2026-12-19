<?php

namespace App\Http\Controllers;

use App\Support\Analytics\ExternalTags;
use App\Support\Analytics\FeedAds;
use App\Support\Http\ResponseHeaders;
use App\Support\Lavbe\FeedQuery;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\Subtopics;
use App\Support\Search\DiscoveryUrls;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

final class FeedController extends Controller
{
    public function __invoke(
        Request $request,
        LocaleRegistry $locales,
        FeedQuery $feed,
        DiscoveryUrls $discovery,
        Subtopics $topics,
        string $locale,
        ?string $category = null,
        ?string $subtopic = null,
    ): Response {
        $language = $locales->contentCode($locale);
        $sort = $request->query('sort', 'new');
        abort_unless(in_array($sort, array_keys(config('lavbe.feed_orders')), true), 404);

        if ($category === null && $request->query->has('category')) {
            $legacy = $request->query('category');
            abort_unless(is_string($legacy) && $locales->category($legacy), 404);

            return redirect()->route('topic.show', ['locale' => $locale, 'category' => $legacy, 'sort' => $sort]);
        }
        abort_if($category !== null && ! $locales->category($category), 404);
        abort_if($subtopic !== null && ! in_array($subtopic, $topics->keys($category), true), 404);

        // Other languages are needed only for alternates on the main subtopic URL.
        $alternatesNeeded = $subtopic !== null && $sort === 'new' && (int) $request->query('page', 1) === 1;
        $counts = $category === null ? [] : $topics->published($category, $alternatesNeeded ? null : $language);
        $available = $counts[$language][$category] ?? [];
        abort_if($subtopic !== null && ! isset($available[$subtopic]), 404);

        $pageSize = (int) config('feed.page_size');
        abort_if((int) $request->query('page', 1) > intdiv(PHP_INT_MAX, $pageSize), 404);
        // Ranking changes order, not membership. Only weekly narrows the
        // distinct, currently visible story count already read for a subtopic.
        $total = match (true) {
            $subtopic !== null && $sort !== 'weekly' => $available[$subtopic],
            $sort === 'popular' => $feed->countPublished($language, $category),
            default => null,
        };
        $confessions = $feed->build($language, $category, $sort, $subtopic)->paginate($pageSize, total: $total)
            ->appends($sort === 'new' ? [] : ['sort' => $sort]);
        abort_if($confessions->currentPage() > $confessions->lastPage(), 404);

        $canonical = route($request->route()->getName(), $request->route()->parameters(), false);
        if (! $confessions->onFirstPage()) {
            $canonical .= '?page='.$confessions->currentPage();
        }

        $indexable = $sort === 'new' && $confessions->total() >= match (true) {
            $subtopic !== null => $topics->indexingMinimum(),
            $category !== null => max(1, (int) config('seo.category_min_public_items')),
            default => 1,
        };
        $alternates = [];
        if ($indexable && $confessions->onFirstPage()) {
            $alternates = $subtopic === null
                ? $discovery->alternates($category)
                : $discovery->subtopicAlternates($category, $subtopic, $counts);
        }

        $labels = $category === null ? [] : $topics->labels($category, $language);

        $adSlot = $subtopic === null ? app(FeedAds::class)->forPage($request, $confessions, $category, $sort) : null;
        $response = response()->view('home', [
            'adSlot' => $adSlot,
            'category' => $category,
            'subtopic' => $subtopic,
            'subtopicLinks' => array_intersect_key($labels, $available),
            'subtopicIdeas' => array_diff_key($labels, $available),
            'sort' => $sort,
            'locale' => $request->attributes->get('lavbe.locale'),
            'categories' => collect($locales->catalog()['categories'])
                ->map(fn (array $item): array => ['key' => $item['key'], 'label' => $item['labels'][$language] ?? $item['labels']['en'], 'icon' => $item['icon']])
                ->all(),
            'confessions' => $confessions,
            'canonical' => $canonical,
            'hasFiction' => $subtopic === null && $feed->hasFiction($language, $category),
            'categoryIndexable' => $indexable,
            'alternates' => $alternates,
            'searchTitle' => $subtopic !== null ? $topics->pageTitle($category, $subtopic, $language)
                : ($category !== null ? $topics->title($category, $language) : __('lavbe.feed_title')),
            'subtopicDescription' => $subtopic !== null ? $topics->description($category, $subtopic, $language) : null,
        ]);

        return $subtopic !== null || $adSlot || app(ExternalTags::class)->analytics($request)
            ? $response->header('Cache-Control', ResponseHeaders::CACHE_PRIVATE_NO_STORE)
            : $response;
    }
}
