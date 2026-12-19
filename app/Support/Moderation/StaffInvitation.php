<?php

namespace App\Support\Moderation;

use App\Models\ModerationAudit;
use App\Models\User;
use App\Support\Security\AccountSessions;
use App\Support\Security\PrivateMailer;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Mail\Message;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Str;
use Symfony\Component\Mailer\Exception\TransportExceptionInterface;

final class StaffInvitation
{
    public function send(#[\SensitiveParameter] string $email, #[\SensitiveParameter] string $name, string $locale, bool $reset): bool
    {
        $mailer = PrivateMailer::resolve((string) config('mail.default'));
        $root = rtrim((string) config('app.url'), '/');
        $parts = parse_url($root);
        if ($mailer === null || ! isset($parts['host'], $parts['scheme'])
            || array_intersect_key($parts, array_flip(['user', 'pass', 'query', 'fragment']))
            || ($parts['scheme'] !== 'https' && ! ($parts['scheme'] === 'http' && app()->environment('testing', 'local')))) {
            return false;
        }
        $member = User::query()->where('email', $email)->first();
        if ($reset ? ! $this->active($member) : $member !== null) {
            return false;
        }

        $code = Str::random(40);
        $minutes = (int) config('moderation.invitation_minutes');
        $expires = now()->addMinutes($minutes);
        $key = $this->cacheKey($email);
        $payload = Crypt::encrypt([
            'code' => $this->digest($code), 'name' => $name, 'locale' => $locale,
            'expires' => $expires->timestamp, 'id' => $member?->id,
            'proof' => $member ? $this->digest($member->getAuthPassword()) : null,
        ]);
        if (! Cache::put($key, $payload, $expires)) {
            return false;
        }
        try {
            $address = $root.route('moderation.setup', ['locale' => $locale], false);
            $text = __('transition.invitation', ['minutes' => $minutes])."\n\n".$address."\n\n".$code;
            Mail::mailer($mailer)->raw($text, fn (Message $mail) => $mail->to($email)->subject(__('transition.staff')));
        } catch (TransportExceptionInterface) {
            Cache::forget($key);

            return false;
        }

        return true;
    }

    public function accept(#[\SensitiveParameter] string $email, #[\SensitiveParameter] string $code, #[\SensitiveParameter] string $password): bool
    {
        $key = $this->cacheKey($email);
        try {
            return Cache::lock($key.':lock', 15)->block(2, function () use ($key, $email, $code, $password): bool {
                $encrypted = Cache::get($key);
                $payload = $encrypted ? Crypt::decrypt($encrypted) : null;
                if (! $payload || now()->timestamp >= $payload['expires']
                    || ! hash_equals($payload['code'], $this->digest($code))) {
                    return false;
                }

                $user = DB::transaction(function () use ($email, $password, $payload): ?User {
                    $member = User::query()->where('email', $email)->lockForUpdate()->first();
                    if ($payload['id'] !== null) {
                        if ($member?->id !== $payload['id'] || ! $this->active($member)
                            || ! hash_equals($payload['proof'], $this->digest($member->getAuthPassword()))
                            || Hash::check($password, $member->getAuthPassword())) {
                            return null;
                        }
                    } elseif ($member) {
                        return null;
                    } else {
                        $member = new User(['email' => $email, 'name' => $payload['name'], 'preferred_locale' => $payload['locale']]);
                    }
                    $member->forceFill([
                        'email_verified_at' => $member->email_verified_at ?? now(),
                        'staff_enrolled_at' => $member->staff_enrolled_at ?? now(),
                        'password' => Hash::make($password),
                        'remember_token' => Str::random(60), 'in_app_notifications' => false, 'email_notifications' => false,
                    ])->save();
                    Password::deleteToken($member);
                    ModerationAudit::query()->create([
                        'actor_user_id' => null, 'grant_snapshot' => ['source' => 'staff_cli'],
                        'target_type' => 'staff_profile', 'target_key' => (string) $member->id,
                        'decision' => $payload['id'] === null ? 'staff_invitation_accepted' : 'staff_password_reset',
                        'request_id' => (string) Str::uuid(), 'created_at' => now(),
                    ]);

                    return $member;
                }, (int) config('database.transaction_retries'));
                if (! $user) {
                    return false;
                }

                Cache::forget($key);
                AccountSessions::revokeStored($user);

                return true;
            });
        } catch (LockTimeoutException) {
            return false;
        }
    }

    private function active(?User $member): bool
    {
        return $member && $member->hasVerifiedEmail()
            && $member->moderatorGrants()->where('is_active', true)->whereNull('revoked_at')->exists();
    }

    private function cacheKey(#[\SensitiveParameter] string $email): string
    {
        return 'staff-invite:'.$this->digest($email);
    }

    private function digest(#[\SensitiveParameter] string $input): string
    {
        return hash_hmac('sha256', 'staff-invite|'.$input, config('app.key'));
    }
}
