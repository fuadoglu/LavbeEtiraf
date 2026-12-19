<?php

namespace App\Support\Analytics;

use App\Models\Confession;
use App\Models\SiteIntegrationSetting;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\Request;

class ExternalTags
{
    public const ANALYTICS_COOKIE = 'lavbe_analytics_consent';

    public const ADS_COOKIE = 'lavbe_ads_consent';

    public function analytics(Request $request): ?string
    {
        if (! config('external_tags.ready')) {
            return null;
        }
        $settings = SiteIntegrationSetting::current();

        return $settings->ga4_enabled && $request->cookie(self::ANALYTICS_COOKIE) === 'accepted'
            ? $settings->ga4_measurement_id : null;
    }

    public function awaitingAdReview(Builder $query): Builder
    {
        return $query->whereNotIn('confessions.locale', config('external_tags.excluded_ad_locales'))
            ->where('confessions.reviews_open', false)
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
        if (in_array($confession->locale, config('external_tags.excluded_ad_locales'), true)) {
            return 'language';
        }

        return $confession->reviews_open ? 'form' : null;
    }

    public function settingsBlock(SiteIntegrationSetting $settings): ?string
    {
        return match (true) {
            ! config('external_tags.ready') => 'environment',
            ! $settings->ads_enabled => 'ads',
            ! $settings->story_slot_enabled => 'slot',
            ! $settings->adsense_client_id || ! $settings->story_slot_id => 'invalid',
            default => null,
        };
    }

    /** Aggregate eligible HTML responses only. Provider impressions are a separate metric. */
    public function countResponse(Request $request, Confession $confession, bool $owner, bool $withAd): void
    {
        if (! config('external_tags.ready') || $owner || $confession->reviews_open
            || ! $request->isMethod('GET') || UniqueReadCounter::isPrefetch($request)
            || $request->cookie(self::ANALYTICS_COOKIE) !== 'accepted'
            || $request->cookie(self::ADS_COOKIE) !== 'accepted') {
            return;
        }
        $settings = SiteIntegrationSetting::current();
        if (! $settings->ga4_enabled || ! $settings->ga4_measurement_id || $this->settingsBlock($settings)) {
            return;
        }

        MonthlyReports::recordResponse($confession->locale, $withAd);
    }

    public function adSlot(Request $request, Confession $confession, bool $ownerCanParticipate): ?array
    {
        if (! config('external_tags.ready') || $request->cookie(self::ADS_COOKIE) !== 'accepted'
            || $ownerCanParticipate || $confession->status !== 'public'
            || $this->contentBlock($confession) || $this->decision($confession) !== 'approved') {
            return null;
        }
        $settings = SiteIntegrationSetting::current();

        return $this->settingsBlock($settings) ? null : ['client' => $settings->adsense_client_id, 'slot' => $settings->story_slot_id];
    }
}
