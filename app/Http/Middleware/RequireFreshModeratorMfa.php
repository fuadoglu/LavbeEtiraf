<?php

namespace App\Http\Middleware;

use App\Support\Moderation\BulkConfessionPreview;
use App\Support\Moderation\LocalMfaBypass;
use App\Support\Moderation\StaffDestination;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class RequireFreshModeratorMfa
{
    public function handle(Request $request, Closure $next): Response
    {
        if (LocalMfaBypass::enabled()) {
            return $next($request);
        }

        $user = $request->user();
        $verifiedAt = (int) $request->session()->get('moderator.mfa_verified_at', 0);
        $verifiedUser = (int) $request->session()->get('moderator.mfa_user_id', 0);
        $freshFor = (int) config('moderation.mfa_fresh_seconds');

        if (! $user
            || ! $user->moderatorMfa()->whereNotNull('confirmed_at')->exists()
            || $verifiedUser !== (int) $user->id
            || $verifiedAt <= 0
            || time() - $verifiedAt > $freshFor) {
            $request->session()->forget(['moderator.mfa_verified_at', 'moderator.mfa_user_id']);
            $action = ! $request->isMethodSafe();
            $locale = $request->route('locale');
            if ($user && $request->routeIs('moderation.bulk.publish')) {
                BulkConfessionPreview::remember($request, $locale);
            }
            $request->session()->put(StaffDestination::SESSION_KEY, [
                'url' => StaffDestination::url($request->route(), $locale, $request->query(), $action),
                'user' => $user?->id,
                'locale' => $locale,
                'action' => $action,
            ]);

            return redirect()->route('moderation.mfa.challenge', ['locale' => $locale], $action ? 303 : 302);
        }

        return $next($request);
    }
}
