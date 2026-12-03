<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class RequireModeratorAccount
{
    public const GRANTS_ATTRIBUTE = 'moderation.active_grants';

    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        if (! $user) {
            return redirect()->route('moderation.login', ['locale' => $request->route('locale')]);
        }

        abort_unless($user->email_verified_at !== null, 404);
        $grants = $user->moderatorGrants()->where('is_active', true)->whereNull('revoked_at')->get(['role', 'locale']);
        abort_if($grants->isEmpty(), 404);
        $request->attributes->set(self::GRANTS_ATTRIBUTE, $grants);

        return $next($request);
    }
}
