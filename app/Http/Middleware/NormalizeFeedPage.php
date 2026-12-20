<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class NormalizeFeedPage
{
    public function handle(Request $request, Closure $next): Response
    {
        // PHP merges duplicate query keys. Reject ambiguous navigation before redirecting.
        $seen = [];
        foreach (explode('&', (string) $request->server->get('QUERY_STRING')) as $pair) {
            [$key, $value] = array_pad(explode('=', $pair, 2), 2, '');
            $key = urldecode($key);
            if (! preg_match('/^(page|sort|category)(?:\[|$)/D', $key, $matches)) {
                continue;
            }
            abort_if($key !== $matches[1] || isset($seen[$key]) || urldecode($value) !== $request->query($key), 404);
            $seen[$key] = true;
        }

        $sort = $request->query('sort', 'new');
        abort_unless(is_string($sort) && array_key_exists($sort, config('lavbe.feed_orders')), 404);
        abort_if($request->query->has('category') && ! $request->routeIs('home'), 404);

        return $next($request);
    }
}
