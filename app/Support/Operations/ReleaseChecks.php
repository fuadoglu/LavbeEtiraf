<?php

namespace App\Support\Operations;

use App\Models\ModeratorGrant;
use App\Support\Automation\Budget;
use App\Support\Automation\Engine;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Moderation\ModeratorMfaService;
use DateTimeImmutable;
use DateTimeZone;
use Illuminate\Support\Facades\DB;

final class ReleaseChecks
{
    public static function hasDemo(): bool
    {
        // Includes the keys used by older local seeders. Never infer origin from a title.
        $keys = [];
        foreach (array_column(app(LocaleRegistry::class)->catalog()['categories'], 'key') as $category) {
            foreach ([1, 2] as $version) {
                $keys[] = hash('sha256', 'lavbe-local-az-demo-v'.$version.'|'.$category);
            }
        }
        foreach ([1, 2] as $slot) {
            $keys[] = hash('sha256', 'lavbe-local-az-demo-v3|parenthood|'.$slot);
        }

        return DB::table('confessions')->whereIn('submission_key_hash', $keys)->exists();
    }

    public static function recent(string $key, string $format, int $seconds): bool
    {
        $value = (string) config($key);
        $date = DateTimeImmutable::createFromFormat('!'.$format, $value, new DateTimeZone('UTC'));
        if (! $date || $date->format($format) !== $value) {
            return false;
        }
        $age = now()->timestamp - $date->getTimestamp();

        return $age >= 0 && $age <= $seconds;
    }

    public static function retention(): bool
    {
        return config('operations.retention_approved') === true
            && min(config('retention.rejected_days'), config('retention.resolved_days'), config('retention.deleted_participation_days')) > 0;
    }

    /** The private file contains public disclosure text only, never credentials or private evidence. */
    public static function notices(): array
    {
        $file = storage_path('app/private/operator-notices.json');
        if (! is_file($file) || ! is_readable($file) || filesize($file) > 512000) {
            return [];
        }
        $notices = json_decode((string) file_get_contents($file), true);

        return is_array($notices) ? array_filter($notices, fn ($v) => is_string($v) && trim($v) !== '') : [];
    }

    private static function readableMfa(): bool
    {
        $service = app(ModeratorMfaService::class);
        $grants = ModeratorGrant::query()->where('is_active', true)->whereNull('revoked_at')
            ->with('user.moderatorMfa')->lazyById(100);
        try {
            foreach ($grants as $grant) {
                $mfa = $grant->user?->moderatorMfa;
                if (! $mfa?->confirmed_at || ! $mfa->secret_ciphertext
                    || ! preg_match('/^[A-Z2-7]{32}$/D', $service->decryptSecret($mfa->secret_ciphertext))) {
                    return false;
                }
            }
        } catch (\RuntimeException) {
            return false;
        }

        return true;
    }

    public static function checks(): array
    {
        $grants = ModeratorGrant::query()->where('is_active', true)->whereNull('revoked_at');
        $mfa = base64_decode((string) config('moderation.mfa_key'), true);
        $url = (string) config('app.url');
        $email = (string) config('lavbe.privacy_email');

        return [
            'production' => app()->environment('production') && ! config('app.debug'),
            'https' => filter_var($url, FILTER_VALIDATE_URL) && preg_match('~^https://[a-z0-9.-]+\.[a-z]+/?$~iD', $url),
            'sessions' => config('session.secure') && config('session.encrypt'),
            'database' => in_array(DB::getDriverName(), ['mysql', 'mariadb'], true),
            'demo_free' => ! self::hasDemo(),
            'staff' => (clone $grants)->where('role', 'admin')->where('locale', '*')->whereHas('user', fn ($q) => $q->whereNotNull('email_verified_at'))->exists(),
            'mfa' => ! config('moderation.local_skip_mfa') && ! config('moderation.allow_bootstrap')
                && strlen((string) $mfa) === 32 && config('app.key') !== 'base64:'.base64_encode($mfa)
                && (clone $grants)->exists()
                && self::readableMfa(),
            'alerts' => filter_var(config('operations.alert_to'), FILTER_VALIDATE_EMAIL) !== false,
            'ai_configuration' => ! config('automation.enabled') || (Engine::ready()
                && Budget::monthly()['cap'] > 0),
            'mail' => config('mail.default') === 'smtp' && filled(config('mail.mailers.smtp.host')),
            'operator' => filled(config('lavbe.operator_name')) && filter_var($email, FILTER_VALIDATE_EMAIL)
                && ! preg_match('/@(example\.(com|org|net)|.+\.(test|invalid|example))$/iD', $email),
            'legal' => config('operations.legal_approved') === true
                && ! array_diff(array_column(app(LocaleRegistry::class)->all(), 'code'), array_keys(self::notices())),
            'retention' => config('retention.scheduled') && self::retention(),
            'restore' => self::recent('growth.restore_checked_on', 'Y-m-d', config('operations.restore_max_days') * 86400),
            'backup' => self::recent('operations.last_backup', 'Y-m-d H:i:s', config('operations.backup_max_hours') * 3600),
            'scheduler' => Monitor::heartbeat(),
        ];
    }
}
