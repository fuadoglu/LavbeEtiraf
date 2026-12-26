<?php

namespace App\Support\Operations;

use App\Models\ModeratorGrant;
use App\Models\SiteIntegrationSetting;
use App\Support\Analytics\ExternalTags;
use App\Support\Analytics\PublicTraffic;
use App\Support\Automation\Budget;
use App\Support\Automation\Engine;
use App\Support\Http\CanonicalOrigin;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Moderation\ModeratorMfaService;
use App\Support\Search\IndexNowDispatcher;
use App\Support\Search\SearchConsoleClient;
use DateTimeImmutable;
use DateTimeZone;
use Illuminate\Database\Migrations\Migrator;
use Illuminate\Encryption\Encrypter;
use Illuminate\Support\Facades\DB;

final class ReleaseChecks
{
    // Shared with the Worker. Only simple, unquoted addresses can be placed directly in a mailto link.
    public const PUBLIC_EMAIL_PATTERN = '^(?=.{1,254}$)(?=.{1,64}@)[a-z0-9_+-]+(?:\.[a-z0-9_+-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$';

    public static function publicPrivacyEmail(): ?string
    {
        $email = trim((string) config('lavbe.privacy_email'));

        return preg_match('/'.self::PUBLIC_EMAIL_PATTERN.'/iD', $email) ? $email : null;
    }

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
        foreach (['rejected_days', 'resolved_days', 'deleted_participation_days'] as $key) {
            $days = config('retention.'.$key);
            if (! is_int($days) || $days <= 0) {
                return false;
            }
        }

        return config('operations.retention_approved') === true;
    }

    public static function migrated(Migrator $migrator): bool
    {
        $repository = $migrator->getRepository();
        $required = array_keys($migrator->getMigrationFiles(database_path('migrations')));

        return $required !== [] && $repository->repositoryExists() && ! array_diff($required, $repository->getRan());
    }

    /** The production package must work without a development server. */
    public static function assets(string $public): bool
    {
        $path = $public.'/build/manifest.json';
        if (file_exists($public.'/hot') || ! is_readable($path)) {
            return false;
        }
        $manifest = json_decode((string) file_get_contents($path), true);
        if (! is_array($manifest)) {
            return false;
        }
        $required = ['resources/css/app.css', 'resources/css/lavbe.css', 'resources/css/staff.css', 'resources/js/app.js', 'resources/js/bulk-plan.js'];
        foreach (app(LocaleRegistry::class)->catalog()['categories'] as $category) {
            foreach (['left', 'right'] as $side) {
                $required[] = 'resources/images/category-art/'.$category['key'].'-'.$side.'.webp';
            }
        }
        if (array_diff($required, array_keys($manifest))) {
            return false;
        }
        foreach ($manifest as $entry) {
            $file = $entry['file'] ?? null;
            if (! is_string($file) || ! str_starts_with($file, 'assets/') || str_contains($file, '..')
                || ! is_file($public.'/build/'.$file) || ! is_readable($public.'/build/'.$file) || ! filesize($public.'/build/'.$file)) {
                return false;
            }
        }

        return true;
    }

    private static function mailbox(string $email): bool
    {
        return filter_var($email, FILTER_VALIDATE_EMAIL) !== false
            && ! preg_match('/@(?:[^@]*\.)?(?:example\.(?:com|org|net)|test|invalid|example|localhost|local)$/iD', $email);
    }

    private static function integrations(): array
    {
        $settings = SiteIntegrationSetting::current();
        $tags = app(ExternalTags::class);
        $ads = ! $settings->ads_txt_enabled || $tags->publisherRecord($settings) !== null;
        if ($settings->ads_enabled) {
            $ads = $ads && ! $tags->anySettingsBlock($settings);
            foreach (PublicTraffic::SURFACES as $surface) {
                if ($settings->{$surface.'_slot_enabled'} && $tags->settingsBlock($settings, $surface)) {
                    $ads = false;
                }
            }
        }

        return [
            'consent' => ! config('external_tags.ready') || $tags->providerConfigured(),
            'ga4' => ! $settings->ga4_enabled || ! $tags->analyticsBlock($settings),
            'adsense' => $ads,
            'search_verification' => blank(config('services.search_console.verification')) || SearchConsoleClient::verificationToken() !== null,
            'search_console' => ! config('services.search_console.automation') || app(SearchConsoleClient::class)->configured(),
            'indexnow' => blank(config('services.indexnow.key')) || app(IndexNowDispatcher::class)->configurationIsValid(),
        ];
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
        $appKey = (string) config('app.key');
        if (str_starts_with($appKey, 'base64:')) {
            $appKey = (string) base64_decode(substr($appKey, 7), true);
        }
        $url = (string) config('app.url');
        $email = self::publicPrivacyEmail();

        return [
            'production' => app()->environment('production') && ! config('app.debug'),
            'app_key' => Encrypter::supported($appKey, config('app.cipher')) && trim($appKey, "\0") !== '',
            'https' => CanonicalOrigin::host($url) !== null,
            'sessions' => config('session.secure') === true && config('session.encrypt') === true
                && config('session.http_only') === true && in_array(config('session.same_site'), ['lax', 'strict'], true)
                && config('session.driver') !== 'array',
            'assets' => self::assets(public_path()),
            'database' => in_array(DB::getDriverName(), ['mysql', 'mariadb'], true),
            'migrations' => self::migrated(app(Migrator::class)),
            'demo_free' => ! self::hasDemo(),
            'staff' => (clone $grants)->where('role', 'admin')->where('locale', '*')->whereHas('user', fn ($q) => $q->whereNotNull('email_verified_at'))->exists(),
            'mfa' => ! config('moderation.local_skip_mfa') && ! config('moderation.allow_bootstrap')
                && strlen((string) $mfa) === 32 && trim($mfa, "\0") !== '' && $appKey !== $mfa
                && (clone $grants)->exists()
                && self::readableMfa(),
            'alerts' => self::mailbox((string) config('operations.alert_to')),
            'ai_configuration' => ! config('automation.enabled') || (Engine::ready()
                && Budget::monthly()['cap'] > 0),
            'mail' => config('mail.default') === 'smtp' && filled(config('mail.mailers.smtp.host'))
                && self::mailbox((string) config('mail.from.address')),
            'operator' => filled(config('lavbe.operator_name')) && $email !== null && self::mailbox($email),
            'legal' => config('operations.legal_approved') === true
                && ! array_diff(array_column(app(LocaleRegistry::class)->all(), 'code'), array_keys(self::notices())),
            'retention' => config('retention.scheduled') && self::retention(),
            'restore' => self::recent('growth.restore_checked_on', 'Y-m-d', config('operations.restore_max_days') * 86400),
            'backup' => self::recent('operations.last_backup', 'Y-m-d H:i:s', config('operations.backup_max_hours') * 3600),
            'scheduler' => Monitor::heartbeat(),
        ] + self::integrations();
    }
}
