@php
    $readerConsent = $readerConsentOverride ?? request()->cookie(config('analytics.reader_consent_cookie_name'));
    $hasChoice = in_array($readerConsent, ['accepted', 'declined'], true)
        || in_array(request()->cookie(\App\Support\Analytics\ExternalTags::ANALYTICS_COOKIE), ['accepted', 'declined'], true)
        || in_array(request()->cookie(\App\Support\Analytics\ExternalTags::ADS_COOKIE), ['accepted', 'declined'], true);
    $retainSearch = request()->routeIs('search') && isset($results);
    $hasPreferences = request()->routeIs('legal.page') && request()->route('page') === 'cookies';
    $canReturn = (request()->isMethod('GET') && ! request()->routeIs('legacy.*') && ! $hasPreferences) || $retainSearch;
    $localeSegment = $lavbeLocale['segment'] ?? app(App\Support\Lavbe\LocaleRegistry::class)->fallback()['segment'];
@endphp
@if($canReturn && ! $hasChoice && (config('analytics.unique_read_tracking_enabled') || app(\App\Support\Analytics\ExternalTags::class)->enabled()))
    <aside class="reader-consent-banner" data-cookie-notice="{{ config('analytics.reader_consent_days') }}" @if(request()->routeIs('confessions.public') && ! request()->getQueryString()) data-notice-detail @endif role="region" aria-labelledby="reader-consent-banner-title">
        <button class="reader-notice-close" type="button" aria-label="{{ __('ui.close') }}" data-dismiss-notice><x-icon name="x" /></button>
        <div class="reader-consent-copy" data-nosnippet>
            <h2 id="reader-consent-banner-title">{{ __('consent.all_title') }}</h2>
            <p>
                {{ __('consent.all_short') }}
                <a href="{{ route('legal.page', ['locale' => $localeSegment, 'page' => 'cookies']) }}#cookie-choices">{{ __('consent.manage') }}</a>
            </p>
        </div>
        <details class="reader-notice-options">
            <summary>{{ __('placements.choices') }}</summary>
            <p>{{ __('consent.all_body') }}</p>
            @include('components.consent-actions')
        </details>
        <p data-consent-failed role="alert" hidden>{{ __('guest.write_unavailable') }}</p>
    </aside>
@endif
@if(request()->routeIs('home', 'topic.show', 'confessions.public') && (app(\App\Support\Analytics\ExternalTags::class)->enabled() || \App\Support\Analytics\PublicTraffic::enabled()))
    <div class="reader-choice-links" data-nosnippet>
        <a href="{{ route('legal.page', ['locale' => $localeSegment, 'page' => 'cookies']) }}#cookie-choices">{{ __('placements.choices') }}</a>
        <button type="button" hidden data-cmp-renew>{{ config('external_tags.provider') === 'google' ? __('consent.external_ads') : 'Cookiebot' }}</button>
    </div>
@endif
