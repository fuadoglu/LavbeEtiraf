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
    public static function isFresh(Request $request): bool
    {
        $user = $request->user();
        if (! $user?->hasVerifiedEmail()) {
            return false;
        }

        $hasGrant = $request->attributes->get(RequireModeratorAccount::GRANTS_ATTRIBUTE)?->isNotEmpty()
            ?? $user->moderatorGrants()->where('is_active', true)->whereNull('revoked_at')->exists();
        if (! $hasGrant) {
            return false;
        }
        if (LocalMfaBypass::enabled()) {
            return true;
        }

        $verifiedAt = (int) $request->session()->get('moderator.mfa_verified_at', 0);
        $verifiedUser = (int) $request->session()->get('moderator.mfa_user_id', 0);
        $age = time() - $verifiedAt;

        return $verifiedUser === (int) $user->id && $age >= 0 && $age <= (int) config('moderation.mfa_fresh_seconds')
            && $user->moderatorMfa()->whereNotNull('confirmed_at')->exists();
    }

    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        if (! self::isFresh($request)) {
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
