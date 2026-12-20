<?php

namespace App\Support\Search;

use Illuminate\Http\Request;

final class FeedUrl
{
    /** Only navigation state belongs in generated links. */
    public static function filters(?string $sort, int $page = 1): array
    {
        $query = [];
        if ($sort !== null && $sort !== 'new' && array_key_exists($sort, config('lavbe.feed_orders'))) {
            $query['sort'] = $sort;
        }
        if ($page > 1) {
            $query['page'] = $page;
        }

        return $query;
    }

    public static function path(string $locale, ?string $category, ?string $subtopic, ?string $sort = null, int $page = 1): string
    {
        $name = $subtopic !== null ? 'subtopic.show' : ($category !== null ? 'topic.show' : 'home');

        return route($name, array_filter(compact('locale', 'category', 'subtopic')) + self::filters($sort, $page), false);
    }

    /** Called only after validating the route, filter and actual page range. */
    public static function destination(Request $request, string $locale, ?string $category, ?string $subtopic): string
    {
        $path = self::path($locale, $category, $subtopic, $request->query('sort'), (int) $request->query('page', 1));
        $extra = $request->query->all();
        unset($extra['category'], $extra['sort'], $extra['page']);
        $query = http_build_query($extra, '', '&', PHP_QUERY_RFC3986);

        return rtrim((string) config('app.url'), '/').$path.($query === '' ? '' : (str_contains($path, '?') ? '&' : '?').$query);
    }
}
