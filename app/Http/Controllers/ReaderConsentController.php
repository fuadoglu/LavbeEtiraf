<?php

namespace App\Http\Controllers;

use App\Support\Analytics\UniqueReadCounter;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

class ReaderConsentController extends Controller
{
    public function update(Request $request, string $locale): RedirectResponse
    {
        $data = $request->validate([
            'choice' => ['required', 'in:accept,decline'],
            'return_to' => ['nullable', 'string', 'max:2048'],
        ]);
        $target = $this->destination($data['return_to'] ?? '', $locale);
        $response = redirect($target, 303);
        $this->applyChoice($request, $response, $data['choice']);

        return $response;
    }

    public function applyChoice(Request $request, Response $response, string $choice): void
    {
        $response->headers->setCookie(cookie(
            (string) config('analytics.reader_consent_cookie_name'),
            $choice === 'accept' ? 'accepted' : 'declined',
            max(1, (int) config('analytics.reader_consent_days')) * 1440,
            '/',
            null,
            $request->isSecure() || (bool) config('session.secure'),
            true,
            false,
            'lax',
        ));

        if ($choice === 'decline') {
            $response->headers->setCookie(cookie()->forget(UniqueReadCounter::COOKIE_NAME, '/'));
        }
    }

    private function destination(string $returnTo, string $locale): string
    {
        $parts = parse_url($returnTo);
        $path = $parts['path'] ?? '';
        if (! str_starts_with($returnTo, '/')
            || str_starts_with($returnTo, '//')
            || isset($parts['host']) || isset($parts['scheme'])
            || ! preg_match('#^/[a-z0-9/-]+$#D', $path)
            || ! str_starts_with($path.'/', '/'.$locale.'/')) {
            return route('home', ['locale' => $locale], false);
        }

        try {
            $route = Route::getRoutes()->match(Request::create($path));
        } catch (HttpExceptionInterface $exception) {
            if ($exception->getStatusCode() === Response::HTTP_METHOD_NOT_ALLOWED) {
                return route('home', ['locale' => $locale], false);
            }

            return $path;
        }

        if ($route->getName() === 'fiction') {
            $category = $route->parameter('category');

            return route($category === null ? 'home' : 'topic.show', compact('locale', 'category'), false);
        }
        if (! in_array($route->getName(), ['home', 'topic.show', 'subtopic.show'], true)) {
            return $path;
        }

        parse_str($parts['query'] ?? '', $query);
        $filters = [];
        if (is_string($query['sort'] ?? null) && array_key_exists($query['sort'], config('lavbe.feed_orders'))) {
            $filters['sort'] = $query['sort'];
        }
        if (is_string($query['page'] ?? null) && preg_match('/^[1-9][0-9]*$/D', $query['page'])
            && filter_var($query['page'], FILTER_VALIDATE_INT, ['options' => ['min_range' => 2]]) !== false) {
            $filters['page'] = $query['page'];
        }

        return $filters === [] ? $path : $path.'?'.http_build_query($filters);
    }
}
