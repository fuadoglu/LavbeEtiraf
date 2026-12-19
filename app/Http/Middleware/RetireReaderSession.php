<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

final class RetireReaderSession
{
    public function handle(Request $request, Closure $next): Response
    {
        $guard = Auth::guard('web');
        // Existing staff sessions keep their normal grant and MFA checks.
        // Remove only the old login, not this browser's guest ownership.
        if (! $request->routeIs('moderation.*')
            && ($request->session()->has($guard->getName()) || $request->hasCookie($guard->getRecallerName()))
            && ($user = $guard->user()) && ! $user->moderatorGrants()->exists()) {
            $guard->logoutCurrentDevice();
            $request->session()->forget(['password_hash_web', 'moderator', 'legacy_transfer']);
            $request->session()->regenerateToken();
        }

        return $next($request);
    }
}
