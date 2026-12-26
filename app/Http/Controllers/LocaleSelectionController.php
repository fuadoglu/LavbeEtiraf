<?php

namespace App\Http\Controllers;

use App\Models\Confession;
use App\Support\Http\ResponseHeaders;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\Subtopics;
use App\Support\Moderation\StaffDestination;
use App\Support\Search\FeedUrl;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

class LocaleSelectionController extends Controller
{
    private const RETURN_ROUTES = [
        'home', 'topic.show', 'subtopic.show', 'fiction', 'search', 'confessions.create', 'confessions.supported',
        'confessions.device', 'my.index', 'legacy.start', 'legal.page', 'publisher.page',
        'moderation.login', 'moderation.setup',
    ];

    public function __invoke(Request $request, string $locale, LocaleRegistry $locales): Response
    {
        $validated = $request->validate([
            'locale' => ['required', 'string', 'max:'.config('lavbe.limits.locale_segment')],
            'return_to' => ['nullable', 'string', 'max:2048'],
        ]);
        $selected = $locales->bySegment($validated['locale']);
        abort_unless($selected, 422);

        $destination = $this->destination($validated['return_to'] ?? '', $locale, $selected['segment'], $locales);

        return response('', 303)
            ->header('Location', $destination)
            ->header('Cache-Control', ResponseHeaders::CACHE_PRIVATE_NO_STORE)
            ->withCookie(cookie('lavbe_locale', $selected['segment'], (int) config('lavbe.cookies.locale_minutes'), '/', null, $request->isSecure(), true, false, 'lax'));
    }

    private function destination(string $returnTo, string $current, string $selected, LocaleRegistry $locales): string
    {
        $fallback = route('home', ['locale' => $selected], false);
        $parts = parse_url($returnTo);
        $path = $parts['path'] ?? '';
        if (! preg_match('#^/[a-z0-9_/-]+$#D', $path)
            || isset($parts['host']) || isset($parts['scheme'])
            || str_starts_with($returnTo, '//')
            || ! str_starts_with($path.'/', '/'.$current.'/')) {
            return $fallback;
        }

        try {
            $route = Route::getRoutes()->match(Request::create($path));
        } catch (HttpExceptionInterface) {
            return $fallback;
        }
        $name = $route->getName();
        parse_str($parts['query'] ?? '', $query);
        if ($staff = StaffDestination::url($route, $selected, $query)) {
            return $staff;
        }
        if (! in_array($name, self::RETURN_ROUTES, true)) {
            return $fallback;
        }

        $parameters = ['locale' => $selected] + $route->parameters();
        if (in_array($name, ['topic.show', 'subtopic.show', 'fiction'], true) && isset($parameters['category']) && ! $locales->category($parameters['category'])) {
            return $fallback;
        }
        if ($name === 'subtopic.show') {
            $category = $parameters['category'];
            $code = $locales->contentCode($selected);
            $available = app(Subtopics::class)->published($category, $code);
            if (! isset($available[$code][$category][$parameters['subtopic']])) {
                // An untranslated archive can still have relevant stories under its parent.
                return Confession::query()->public()->where('locale', $code)->where('category_key', $category)->exists()
                    ? route('topic.show', ['locale' => $selected, 'category' => $category], false)
                    : $fallback;
            }
        }
        if ($name === 'fiction') {
            return route(isset($parameters['category']) ? 'topic.show' : 'home', $parameters, false);
        }
        if (in_array($name, ['home', 'topic.show', 'subtopic.show'], true)) {
            if (is_string($query['sort'] ?? null) && array_key_exists($query['sort'], config('lavbe.feed_orders'))) {
                $parameters += FeedUrl::filters($query['sort']);
            }
            if ($current === $selected && is_string($query['page'] ?? null)
                && filter_var($query['page'], FILTER_VALIDATE_INT, ['options' => ['min_range' => 2]]) !== false) {
                $parameters['page'] = $query['page'];
            }
        }
        if ($name === 'confessions.create' && is_string($query['category'] ?? null) && $locales->category($query['category'])) {
            $parameters['category'] = $query['category'];
            if (is_string($query['subtopic'] ?? null) && app(Subtopics::class)->categoryFor($query['subtopic']) === $query['category']) {
                $parameters['subtopic'] = $query['subtopic'];
            }
        }
        if (in_array($name, ['my.index', 'confessions.device'], true)
            && in_array($query['section'] ?? null, ['confessions', 'comments', 'drafts'], true)) {
            $parameters['section'] = $query['section'];
        }

        return route($name, $parameters, false);
    }
}
