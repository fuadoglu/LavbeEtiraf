<?php

namespace App\Http\Controllers;

use App\Models\ModerationAudit;
use App\Models\User;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Mail\Message;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Illuminate\View\View;
use Symfony\Component\Mailer\Exception\TransportExceptionInterface;

class ModeratorProfileController extends Controller
{
    private const EMAIL_CHANGE = 'moderator.profile_email_change';

    public function edit(Request $request): View
    {
        return view('moderation.profile', [
            'member' => $request->user(),
            'pendingEmail' => $this->pendingEmailChange($request)['email'] ?? null,
        ]);
    }

    public function updateName(Request $request, string $locale): RedirectResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:'.config('lavbe.limits.account_name')],
        ]);

        DB::transaction(function () use ($request, $data): void {
            $member = User::query()->lockForUpdate()->findOrFail($request->user()->id);
            if ($member->name !== $data['name']) {
                $member->update(['name' => $data['name']]);
                $this->audit($member, 'change_profile_name');
            }
        }, (int) config('database.transaction_retries'));

        return redirect()->route('moderation.profile', ['locale' => $locale])->with('status', __('moderation.profile_name_saved'));
    }

    public function updatePassword(Request $request, string $locale): RedirectResponse
    {
        $data = $request->validateWithBag('profilePassword', [
            'current_password' => ['required', 'string', 'max:'.config('lavbe.limits.moderator_password')],
            'password' => [
                'required', 'string', 'confirmed', 'not_regex:/\x00/',
                'min:'.config('lavbe.limits.account_password_min'), 'max:'.config('lavbe.limits.account_password'),
            ],
        ], ['password.not_regex' => __('validation.regex')]);

        if (config('hashing.driver') === 'bcrypt' && strlen($data['password']) > (int) config('moderation.profile.bcrypt_password_bytes')) {
            throw ValidationException::withMessages(['password' => __('moderation.profile_password_long')])->errorBag('profilePassword');
        }

        $this->changeCredentials($request, $data['current_password'], $data['password']);

        return $this->signOut($request, $locale, 'account.password_reset');
    }

    public function requestEmailChange(Request $request, string $locale): RedirectResponse
    {
        if (is_string($request->input('email'))) {
            $request->merge(['email' => mb_strtolower(trim($request->string('email')->toString()))]);
        }
        $data = $request->validateWithBag('profileEmail', [
            'email' => ['required', 'email:rfc', 'max:'.config('lavbe.limits.account_email'), Rule::unique(User::class)],
            'current_password' => ['required', 'string', 'max:'.config('lavbe.limits.moderator_password')],
        ]);

        $member = $request->user();
        $this->checkPassword($member, $data['current_password'], 'profileEmail');
        $mailer = $this->deliveryMailer((string) config('mail.default'));
        if ($mailer === null) {
            return back()->withErrors(['email' => __('moderation.profile_email_unavailable')], 'profileEmail')->onlyInput('email');
        }

        $digits = (int) config('moderation.profile.email_code_digits');
        $minutes = (int) config('moderation.profile.email_code_minutes');
        $code = Str::padLeft((string) random_int(0, 10 ** $digits - 1), $digits, '0');

        try {
            Mail::mailer($mailer)->raw(
                __('moderation.profile_email_message', ['code' => $code, 'minutes' => $minutes]),
                fn (Message $message) => $message->to($data['email'])->subject(__('account.verification_title')),
            );
        } catch (TransportExceptionInterface) {
            return back()->withErrors(['email' => __('moderation.profile_email_unavailable')], 'profileEmail')->onlyInput('email');
        }

        $request->session()->put(self::EMAIL_CHANGE, [
            'user_id' => $member->id,
            'email' => $data['email'],
            'code_hash' => $this->fingerprint($code),
            'credential_hash' => $this->fingerprint($member->getAuthPassword()),
            'expires' => now()->addMinutes($minutes)->timestamp,
        ]);

        return redirect()->route('moderation.profile', ['locale' => $locale])->with('status', __('moderation.profile_email_sent'));
    }

    public function confirmEmailChange(Request $request, string $locale): RedirectResponse
    {
        $data = $request->validateWithBag('profileEmailConfirmation', [
            'confirmation_code' => ['required', 'string', 'digits:'.config('moderation.profile.email_code_digits')],
            'current_password' => ['required', 'string', 'max:'.config('lavbe.limits.moderator_password')],
        ], ['confirmation_code.digits' => __('moderation.profile_email_bad_code')]);

        $pending = $this->pendingEmailChange($request);
        if (! $pending || ! hash_equals($pending['code_hash'], $this->fingerprint($data['confirmation_code']))) {
            throw ValidationException::withMessages(['confirmation_code' => __('moderation.profile_email_bad_code')])->errorBag('profileEmailConfirmation');
        }

        try {
            $this->changeCredentials($request, $data['current_password'], $data['current_password'], $pending);
        } catch (UniqueConstraintViolationException) {
            $request->session()->forget(self::EMAIL_CHANGE);

            return back()->withErrors(['email' => __('validation.unique', ['attribute' => __('account.email')])], 'profileEmail');
        }

        return $this->signOut($request, $locale, 'moderation.profile_email_saved');
    }

    private function pendingEmailChange(Request $request): ?array
    {
        $pending = $request->session()->get(self::EMAIL_CHANGE);
        if (! $pending) {
            return null;
        }

        if ($pending['user_id'] !== $request->user()->id || $pending['expires'] <= now()->timestamp
            || ! hash_equals($pending['credential_hash'], $this->fingerprint($request->user()->getAuthPassword()))) {
            $request->session()->forget(self::EMAIL_CHANGE);

            return null;
        }

        return $pending;
    }

    private function fingerprint(#[\SensitiveParameter] string $value): string
    {
        return hash_hmac('sha256', 'moderator-profile|'.$value, (string) config('app.key'));
    }

    private function deliveryMailer(string $mailer, array $visited = []): ?string
    {
        if (in_array($mailer, $visited, true)) {
            return null;
        }
        $settings = config('mail.mailers.'.$mailer, []);
        $transport = $settings['transport'] ?? null;
        if (in_array($transport, ['failover', 'roundrobin'], true)) {
            $children = $settings['mailers'] ?? [];
            $delivery = array_values(array_filter(array_map(
                fn (string $child) => $this->deliveryMailer($child, [...$visited, $mailer]),
                $children,
            )));

            return $delivery && $delivery === $children ? $mailer : ($delivery[0] ?? null);
        }

        return match ($transport) {
            null, 'log' => null,
            'array' => app()->environment('testing') ? $mailer : null,
            default => $mailer,
        };
    }

    private function checkPassword(User $member, #[\SensitiveParameter] string $password, string $bag): void
    {
        if (! Hash::check($password, $member->getAuthPassword())) {
            throw ValidationException::withMessages(['current_password' => __('moderation.profile_password_wrong')])->errorBag($bag);
        }
    }

    private function changeCredentials(
        Request $request,
        #[\SensitiveParameter] string $currentPassword,
        #[\SensitiveParameter] string $nextPassword,
        ?array $pendingEmail = null,
    ): void {
        DB::transaction(function () use ($request, $currentPassword, $nextPassword, $pendingEmail): void {
            $member = User::query()->lockForUpdate()->findOrFail($request->user()->id);
            $this->checkPassword($member, $currentPassword, $pendingEmail ? 'profileEmailConfirmation' : 'profilePassword');
            if ($pendingEmail && ($pendingEmail['expires'] <= now()->timestamp
                || ! hash_equals($pendingEmail['credential_hash'], $this->fingerprint($member->getAuthPassword())))) {
                throw ValidationException::withMessages(['confirmation_code' => __('moderation.profile_email_bad_code')])->errorBag('profileEmailConfirmation');
            }

            if (! $pendingEmail && Hash::check($nextPassword, $member->getAuthPassword())) {
                throw ValidationException::withMessages(['password' => __('moderation.profile_password_different')])->errorBag('profilePassword');
            }

            Password::deleteToken($member);
            $member->forceFill(['password' => Hash::make($nextPassword), 'remember_token' => Str::random(60)]);
            if ($pendingEmail) {
                $member->forceFill(['email' => $pendingEmail['email'], 'email_verified_at' => now()]);
                Password::deleteToken($member);
            }
            $member->save();

            $this->audit($member, $pendingEmail ? 'change_profile_email' : 'change_profile_password');
        }, (int) config('database.transaction_retries'));
    }

    private function audit(User $member, string $decision): void
    {
        ModerationAudit::query()->create([
            'actor_user_id' => $member->id,
            'grant_snapshot' => ['role' => 'admin', 'locale' => '*'],
            'target_type' => 'staff_profile',
            'target_key' => (string) $member->id,
            'decision' => $decision,
            'request_id' => (string) Str::uuid(),
            'created_at' => now(),
        ]);
    }

    private function signOut(Request $request, string $locale, string $status): RedirectResponse
    {
        if (config('session.driver') === 'database') {
            DB::connection(config('session.connection'))->table(config('session.table'))
                ->where('user_id', $request->user()->id)->delete();
        }
        Auth::logoutCurrentDevice();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return redirect()->route('moderation.login', ['locale' => $locale])->with('status', __($status));
    }
}
