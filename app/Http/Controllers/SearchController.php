<?php

namespace App\Http\Controllers;

use App\Support\Analytics\ConsentChoice;
use App\Support\Http\ResponseHeaders;
use App\Support\Lavbe\ConfessionSearch;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\SearchSuggestions;
use App\Support\Lavbe\Subtopics;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

final class SearchController extends Controller
{
    private const HEADERS = [
        'X-Robots-Tag' => ResponseHeaders::ROBOTS_NO_INDEX,
        'Cache-Control' => ResponseHeaders::CACHE_NO_STORE_PRIVATE,
        'Referrer-Policy' => ResponseHeaders::REFERRER_NO_REFERRER,
    ];

    public function __invoke(
        Request $request,
        LocaleRegistry $locales,
        Subtopics $topics,
        string $locale,
    ): Response {
        $language = $locales->contentCode($locale);
        // Do not merge URL parameters into search or flash private criteria on validation errors.
        $fields = $request->isMethod('post') ? $request->post() : [];
        $value = $fields['choice'] ?? null;
        $choice = is_string($value) ? ConsentChoice::tryFrom($value) : null;
        abort_if($value !== null && $choice === null, 422, '', self::HEADERS);

        $query = $fields['q'] ?? '';
        abort_unless(is_string($query) && mb_strlen(trim($query)) <= (int) config('lavbe.limits.search_query'), 422, '', self::HEADERS);
        $query = trim($query);
        $category = $fields['category'] ?? '';
        abort_unless(is_string($category) && ($category === '' || $locales->category($category)), 422, '', self::HEADERS);
        $subtopic = $fields['subtopic'] ?? null;
        if ($subtopic === '') {
            $subtopic = null;
        }
        if ($subtopic !== null) {
            abort_unless(is_string($subtopic), 422, '', self::HEADERS);
            if ($category === '') {
                $category = $topics->categoryFor($subtopic) ?? '';
            }
            abort_unless(in_array($subtopic, $topics->keys($category), true), 422, '', self::HEADERS);
        }

        $pageSize = (int) config('feed.page_size');
        $page = array_key_exists('page', $fields) ? $fields['page'] : 1;
        abort_unless((is_string($page) || is_int($page)) && preg_match('/^[1-9][0-9]*$/D', (string) $page)
            && filter_var($page, FILTER_VALIDATE_INT, ['options' => ['max_range' => intdiv(PHP_INT_MAX, $pageSize)]]) !== false,
            404, '', self::HEADERS);
        $results = null;
        if ($query !== '' || $category !== '') {
            $results = ConfessionSearch::query($language, $category !== '' ? $category : null, $query, $subtopic)
                ->paginate($pageSize, ['*'], 'page', (int) $page);
            abort_if($results->currentPage() > $results->lastPage(), 404, '', self::HEADERS);
        }

        $categories = array_map(fn (array $topic): array => [
            'key' => $topic['key'],
            'label' => $topic['labels'][$language],
            'icon' => $topic['icon'],
        ], $locales->catalog()['categories']);
        $suggestion = $query !== '' && $results?->isEmpty()
            ? SearchSuggestions::find($query, $language, $categories, $topics)
            : null;
        $readerConsentOverride = $choice?->status();
        $response = response()->view('search', compact(
            'query', 'results', 'categories', 'category', 'subtopic', 'suggestion', 'readerConsentOverride',
        ), 200, self::HEADERS);
        $choice?->applyReaderPreferences($request, $response);

        return $response;
    }
}
