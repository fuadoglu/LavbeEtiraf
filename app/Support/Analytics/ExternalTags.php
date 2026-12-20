<?php

namespace App\Support\Analytics;

use App\Models\Confession;
use App\Models\SiteIntegrationSetting;
use App\Support\Http\CanonicalOrigin;
use App\Support\Lavbe\LocaleRegistry;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

class ExternalTags
{
    public const ANALYTICS_COOKIE = 'lavbe_analytics_consent';

    public const ADS_COOKIE = 'lavbe_ads_consent';

    public const GA_ID = '/^G-[A-Z0-9]{6,20}$/D';

    public const CLIENT_ID = '/^ca-pub-[0-9]{16}$/D';

    public const SLOT_ID = '/^[0-9]{6,20}$/D';

    public static function permittedEnvironment(): bool
    {
        if (app()->runningInConsole() && app()->runningUnitTests()) {
            return true;
        }

        return CanonicalOrigin::isProductionRequest(request());
    }

    public function providerConfigured(): bool
    {
        return match (config('external_tags.provider')) {
            'google' => true,
            'cookiebot' => Str::isUuid(config('external_tags.cookiebot_domain_group')),
            default => false,
        };
    }

    public function enabled(): bool
    {
        return self::permittedEnvironment() && config('external_tags.ready') === true
            && $this->providerConfigured();
    }

    public function adsReady(): bool
    {
        return $this->enabled() && (config('external_tags.provider') !== 'google'
            || config('external_tags.google_cmp_ready') === true);
    }

    public function publisherRecord(SiteIntegrationSetting $settings): ?string
    {
        if (! self::permittedEnvironment() || ! $settings->ads_txt_enabled || ! preg_match(self::CLIENT_ID, (string) $settings->adsense_client_id)) {
            return null;
        }

        return 'google.com, '.substr($settings->adsense_client_id, 3).', DIRECT, f08c47fec0942fa0';
    }

    public function analyticsBlock(SiteIntegrationSetting $settings): ?string
    {
        return match (true) {
            ! $this->enabled() => 'growth.environment',
            ! $settings->ga4_enabled => 'moderation.workspace_disabled',
            ! preg_match(self::GA_ID, (string) $settings->ga4_measurement_id) => 'growth.invalid',
            default => null,
        };
    }

    public function eligibleRequest(Request $request): bool
    {
        return $this->enabled() && $request->isMethod('GET')
            && ! UniqueReadCounter::isPrefetch($request);
    }

    public function analytics(Request $request): ?string
    {
        if (! $this->eligibleRequest($request) || $request->cookie(self::ANALYTICS_COOKIE) !== 'accepted') {
            return null;
        }
        $settings = SiteIntegrationSetting::current();

        return $this->analyticsBlock($settings) ? null : $settings->ga4_measurement_id;
    }

    private function adLocales(): array
    {
        return array_diff(array_column(app(LocaleRegistry::class)->all(), 'code'), config('external_tags.excluded_ad_locales'));
    }

    public function awaitingAdReview(Builder $query): Builder
    {
        $settings = SiteIntegrationSetting::current();

        return $query->whereIn('confessions.locale', $this->adLocales())
            ->where(function ($q) use ($settings): void {
                $q->where('confessions.reviews_open', false);
                if ($settings->home_slot_enabled || $settings->topic_slot_enabled) {
                    $q->orWhere('confessions.origin', '!=', 'ai');
                }
            })
            ->where(fn ($q) => $q->whereNull('confessions.ad_review_visibility_version')
                ->orWhereColumn('confessions.ad_review_visibility_version', '!=', 'confessions.visibility_version'))
            ->where(fn ($q) => $q->whereNull('confessions.ad_rejection_visibility_version')
                ->orWhereColumn('confessions.ad_rejection_visibility_version', '!=', 'confessions.visibility_version'));
    }

    public function decision(Confession $confession): string
    {
        $version = $confession->visibility_version;
        if ($confession->ad_rejection_visibility_version !== null && (int) $confession->ad_rejection_visibility_version === $version) {
            return 'rejected';
        }

        return $confession->ad_review_visibility_version !== null && (int) $confession->ad_review_visibility_version === $version
            ? 'approved' : 'pending';
    }

    public function contentBlock(Confession $confession): ?string
    {
        if (! in_array($confession->locale, $this->adLocales(), true)) {
            return 'language';
        }

        return $confession->reviews_open ? 'form' : null;
    }

    public function feedReviewAllowed(Confession $story, SiteIntegrationSetting $settings): bool
    {
        return ($settings->home_slot_enabled || $settings->topic_slot_enabled)
            && $story->origin !== 'ai' && in_array($story->locale, $this->adLocales(), true);
    }

    public function settingsBlock(SiteIntegrationSetting $settings, string $surface = 'story'): ?string
    {
        $mobile = $settings->{'mobile_'.$surface.'_slot_id'};

        return match (true) {
            ! $this->adsReady() => 'environment',
            ! $settings->ads_enabled => 'ads',
            ! $settings->{$surface.'_slot_enabled'} => 'slot',
            ! $this->publisherRecord($settings),
            ! preg_match(self::SLOT_ID, (string) $settings->{$surface.'_slot_id'}),
            $mobile !== null && ! preg_match(self::SLOT_ID, $mobile) => 'invalid',
            default => null,
        };
    }

    public function anySettingsBlock(SiteIntegrationSetting $settings): ?string
    {
        $reason = 'slot';
        foreach (PublicTraffic::SURFACES as $surface) {
            $block = $this->settingsBlock($settings, $surface);
            if (! $block) {
                return null;
            }
            if ($block !== 'slot') {
                $reason = $block;
            }
        }

        return $reason;
    }

    /** Aggregate eligible HTML responses only. Provider impressions are a separate metric. */
    public function countResponse(Request $request, Confession $confession, bool $owner, bool $withAd): void
    {
        if (! $this->eligibleRequest($request) || $owner || $confession->reviews_open
            || $request->cookie(self::ANALYTICS_COOKIE) !== 'accepted'
            || $request->cookie(self::ADS_COOKIE) !== 'accepted') {
            return;
        }
        $settings = SiteIntegrationSetting::current();
        if ($this->analyticsBlock($settings) || $this->settingsBlock($settings)) {
            return;
        }

        MonthlyReports::recordResponse($confession->locale, $withAd);
    }

    public function adSlot(Request $request, Confession $confession, bool $ownerCanParticipate): ?array
    {
        if (! $this->eligibleRequest($request) || $request->cookie(self::ADS_COOKIE) !== 'accepted'
            || $ownerCanParticipate || $confession->status !== 'public'
            || $this->contentBlock($confession) || $this->decision($confession) !== 'approved') {
            return null;
        }
        $settings = SiteIntegrationSetting::current();

        return $this->settingsBlock($settings) ? null : [
            'client' => $settings->adsense_client_id,
            'slot' => $settings->story_slot_id,
            'mobile' => $settings->mobile_story_slot_id,
            'version' => $settings->lock_version.'-'.$confession->visibility_version,
            'check' => route('confessions.ad-check', ['locale' => $request->route('locale'), 'publicId' => $confession->public_id], false),
        ];
    }
}
