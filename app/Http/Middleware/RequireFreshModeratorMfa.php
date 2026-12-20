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
        $now = now()->timestamp;
        $age = $now - $verifiedAt;
        $expiresAt = $request->session()->get('moderator.mfa_expires_at');
        // A deployment must never extend sessions issued under the previous policy.
        $withinWindow = $expiresAt === null
            ? $age <= (int) config('moderation.mfa_fresh_seconds')
            : is_int($expiresAt) && $now < $expiresAt && $age < (int) config('moderation.mfa_session_hours') * 3600;

        return $verifiedUser === (int) $user->id && $age >= 0 && $withinWindow
            && $user->moderatorMfa()->whereNotNull('confirmed_at')->exists();
    }

    private function needsReverification(Request $request): bool
    {
        if (($request->isMethodSafe() && ! $request->routeIs('moderation.growth', 'moderation.growth.evidence.*')) || LocalMfaBypass::enabled()
            || now()->timestamp - (int) $request->session()->get('moderator.mfa_verified_at') <= (int) config('moderation.mfa_fresh_seconds')) {
            return false;
        }

        return $request->routeIs('moderation.profile.*', 'moderation.grants.store', 'moderation.grants.revoke',
            'moderation.settings.update', 'moderation.growth', 'moderation.growth.import', 'moderation.growth.evidence.*', 'moderation.automation.rule')
            || ($request->routeIs('moderation.automation.settings') && $request->input('action') !== 'stop')
            || ($request->routeIs('moderation.decide') && $request->input('decision') === 'terminal_delete');
    }

    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        $verified = self::isFresh($request);
        if (! $verified || $this->needsReverification($request)) {
            if (! $verified) {
                $request->session()->forget(['moderator.mfa_verified_at', 'moderator.mfa_user_id', 'moderator.mfa_expires_at']);
            }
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
