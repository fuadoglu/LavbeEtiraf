<?php

namespace App\Http\Middleware;

use App\Support\Http\ResponseHeaders;
use App\Support\Operations\ReleaseChecks;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

final class IsolateEnvironment
{
    public function handle(Request $request, Closure $next): Response
    {
        $headers = ['X-Robots-Tag' => ResponseHeaders::ROBOTS_PRIVATE, 'Cache-Control' => ResponseHeaders::CACHE_PRIVATE_NO_STORE];
        if (app()->environment('restore', 'staging')) {
            if ($request->is('robots.txt') && $request->isMethod('GET')) {
                return response("User-agent: *\nDisallow: /\n", 200, $headers + ['Content-Type' => ResponseHeaders::CONTENT_TYPE_TEXT]);
            }
            $user = (string) config('operations.staging_user');
            if (app()->environment('restore') || config('app.debug') || ! $request->isSecure() || trim($user) === ''
                || ! hash_equals($user, (string) $request->server('REMOTE_USER'))) {
                return response('', 403, $headers);
            }
            $response = $next($request);
            $response->headers->add($headers);

            return $response;
        }
        if (app()->environment('production') && ! $request->is('up', 'ready') && ReleaseChecks::hasDemo()) {
            return response('', 503, $headers);
        }

        return $next($request);
    }
}
