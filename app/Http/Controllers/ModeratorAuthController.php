<?php

namespace App\Http\Controllers;

use App\Models\ModeratorMfa;
use App\Models\User;
use App\Support\Http\ResponseHeaders;
use App\Support\Moderation\LocalMfaBypass;
use App\Support\Moderation\ModeratorMfaService;
use App\Support\Moderation\StaffDestination;
use App\Support\Security\AccountSessions;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\Response;

class ModeratorAuthController extends Controller
{
    public function loginForm(string $locale): Response
    {
        return $this->privateView('moderation.login');
    }

    public function login(Request $request, string $locale): Response
    {
        $validator = Validator::make($request->all(), [
            'email' => ['required', 'email', 'max:'.config('lavbe.limits.moderator_email')],
            'password' => ['required', 'string', 'max:'.config('lavbe.limits.moderator_password')],
        ]);
        if ($validator->fails()) {
            throw (new ValidationException($validator))->redirectTo(route('moderation.login', ['locale' => $locale]));
        }
        $data = $validator->validated();
        $rateKey = 'moderator-login:'.hash_hmac('sha256', mb_strtolower($data['email']).'|'.$request->ip(), (string) config('app.key'));
        $limit = config('lavbe.rate_limits.actions.moderator_login');
        if (RateLimiter::tooManyAttempts($rateKey, $limit['attempts'])) {
            return redirect()->route('moderation.login', ['locale' => $locale])->withErrors(['email' => __('moderation.too_many')]);
        }
        RateLimiter::hit($rateKey, $limit['decay_seconds']);

        if (! Auth::attemptWhen(
            ['email' => $data['email'], 'password' => $data['password']],
            fn (User $user): bool => $user->hasVerifiedEmail()
                && $user->moderatorGrants()->where('is_active', true)->whereNull('revoked_at')->exists(),
        )) {
            return redirect()->route('moderation.login', ['locale' => $locale])->withErrors(['email' => __('moderation.login_failed')])->onlyInput('email');
        }
        $request->session()->regenerate();
        $user = $request->user();
        RateLimiter::clear($rateKey);
        $request->session()->forget([
            'moderator.mfa_verified_at', 'moderator.mfa_user_id', 'moderator.mfa_expires_at',
            'moderator.profile_email_change', 'legacy_transfer', StaffDestination::SESSION_KEY, StaffDestination::SEARCH_SCOPE,
        ]);
        AccountSessions::bind($request);

        if (LocalMfaBypass::enabled()) {
            return redirect()->route('moderation.queue', ['locale' => $locale]);
        }

        if ($user->moderatorMfa()->whereNotNull('confirmed_at')->exists()) {
            return redirect()->route('moderation.mfa.challenge', ['locale' => $locale]);
        }

        return redirect()->route('moderation.mfa.enroll', ['locale' => $locale]);
    }

    public function enroll(Request $request, string $locale, ModeratorMfaService $mfa): Response
    {
        $this->assertActiveAccount($request);
        if (LocalMfaBypass::enabled()) {
            return redirect()->route('moderation.queue', ['locale' => $locale]);
        }
        $record = ModeratorMfa::query()->firstOrCreate(['user_id' => $request->user()->id]);
        if ($record->confirmed_at) {
            return redirect()->route('moderation.mfa.challenge', ['locale' => $locale]);
        }
        if (! $record->pending_secret_ciphertext) {
            $record->pending_secret_ciphertext = $mfa->encryptSecret($secret = $mfa->newSecret());
            $record->save();
        } else {
            $secret = $mfa->decryptSecret($record->pending_secret_ciphertext);
        }

        return $this->privateView('moderation.enroll', [
            'secret' => $secret,
            'qr' => $mfa->provisioningQr($secret, (string) $request->user()->email),
        ]);
    }

    public function confirmEnrollment(Request $request, string $locale, ModeratorMfaService $mfa): Response
    {
        $this->assertActiveAccount($request);
        $data = $this->mfaInput($request, ['regex:/^[0-9]{6}$/D']);
        if ($data === null) {
            return redirect()->route('moderation.mfa.enroll', ['locale' => $locale])->withErrors(['code' => __('moderation.invalid_code')]);
        }
        $rateKey = $this->reserveMfaAttempt($request);
        if ($rateKey === null) {
            return redirect()->route('moderation.mfa.enroll', ['locale' => $locale])->withErrors(['code' => __('moderation.too_many')]);
        }
        $codes = $mfa->confirmEnrollment($request->user(), $data);
        if ($codes === []) {
            return redirect()->route('moderation.mfa.enroll', ['locale' => $locale])->withErrors(['code' => __('moderation.invalid_code')]);
        }
        RateLimiter::clear($rateKey);
        $this->markMfaFresh($request);

        return $this->privateView('moderation.recovery-codes', ['codes' => $codes]);
    }

    public function challenge(Request $request, string $locale): Response
    {
        $this->assertActiveAccount($request);
        if (LocalMfaBypass::enabled()) {
            return redirect()->route('moderation.queue', ['locale' => $locale]);
        }
        if (! $request->user()->moderatorMfa()->whereNotNull('confirmed_at')->exists()) {
            return redirect()->route('moderation.mfa.enroll', ['locale' => $locale]);
        }

        return $this->privateView('moderation.challenge', [
            'retryAction' => (bool) $request->session()->get(StaffDestination::SESSION_KEY.'.action'),
        ]);
    }

    public function verifyChallenge(Request $request, string $locale, ModeratorMfaService $mfa): Response
    {
        $this->assertActiveAccount($request);
        $data = $this->mfaInput($request, [
            'min:'.config('lavbe.limits.moderator_code_min'), 'max:'.config('lavbe.limits.moderator_code'), 'regex:/^[A-Za-z0-9_-]+$/D',
        ]);
        if ($data === null) {
            return redirect()->route('moderation.mfa.challenge', ['locale' => $locale])->withErrors(['code' => __('moderation.invalid_code')]);
        }
        $rateKey = $this->reserveMfaAttempt($request);
        if ($rateKey === null) {
            return redirect()->route('moderation.mfa.challenge', ['locale' => $locale])->withErrors(['code' => __('moderation.too_many')]);
        }

        if (! $mfa->verify($request->user(), $data)) {
            return redirect()->route('moderation.mfa.challenge', ['locale' => $locale])->withErrors(['code' => __('moderation.invalid_code')]);
        }
        RateLimiter::clear($rateKey);
        $this->markMfaFresh($request);

        $destination = $request->session()->pull(StaffDestination::SESSION_KEY);
        if (($destination['user'] ?? null) === $request->user()->id && ($destination['locale'] ?? null) === $locale && isset($destination['url'])) {
            return redirect($destination['url'], 303);
        }

        return redirect()->route('moderation.queue', ['locale' => $locale]);
    }

    public function logout(Request $request, string $locale): Response
    {
        Auth::logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return redirect()->route('moderation.login', ['locale' => $locale]);
    }

    private function assertActiveAccount(Request $request): void
    {
        abort_unless($request->user() && $request->user()->email_verified_at, 404);
        abort_unless($request->user()->moderatorGrants()->where('is_active', true)->whereNull('revoked_at')->exists(), 404);
    }

    /** Do not flash malformed one-time codes or recovery codes to the session. */
    private function mfaInput(Request $request, array $rules): ?string
    {
        $validator = Validator::make($request->only('code'), ['code' => ['bail', 'required', 'string', ...$rules]]);

        return $validator->fails() ? null : $validator->validated()['code'];
    }

    private function reserveMfaAttempt(Request $request): ?string
    {
        $key = 'moderator-mfa:'.hash_hmac('sha256', $request->user()->id.'|'.$request->ip(), (string) config('app.key'));
        $limit = config('lavbe.rate_limits.actions.moderator_mfa');
        if (RateLimiter::tooManyAttempts($key, $limit['attempts'])) {
            return null;
        }

        return RateLimiter::hit($key, $limit['decay_seconds']) <= $limit['attempts'] ? $key : null;
    }

    private function markMfaFresh(Request $request): void
    {
        $request->session()->regenerate(true);
        $verifiedAt = now()->timestamp;
        $request->session()->put([
            'moderator.mfa_verified_at' => $verifiedAt,
            'moderator.mfa_expires_at' => $verifiedAt + (int) config('moderation.mfa_session_hours') * 3600,
            'moderator.mfa_user_id' => (int) $request->user()->id,
        ]);
    }

    private function privateView(string $view, array $data = [], int $status = 200): Response
    {
        return response()->view($view, $data, $status)
            ->header('Cache-Control', ResponseHeaders::CACHE_PRIVATE_NO_STORE)
            ->header('Pragma', 'no-cache')
            ->header('X-Robots-Tag', ResponseHeaders::ROBOTS_PRIVATE)
            ->header('Referrer-Policy', ResponseHeaders::REFERRER_NO_REFERRER);
    }
}
