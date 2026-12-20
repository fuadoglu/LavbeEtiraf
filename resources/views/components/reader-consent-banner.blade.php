@php
    $readerConsent = $readerConsentOverride ?? request()->cookie(config('analytics.reader_consent_cookie_name'));
    $retainSearch = request()->routeIs('search') && isset($results);
    $hasPreferences = request()->routeIs('legal.page') && request()->route('page') === 'cookies';
    $canReturn = (request()->isMethod('GET') && ! request()->routeIs('legacy.*') && ! $hasPreferences) || $retainSearch;
    $localeSegment = $lavbeLocale['segment'] ?? app(App\Support\Lavbe\LocaleRegistry::class)->fallback()['segment'];
@endphp
@if($canReturn && config('analytics.unique_read_tracking_enabled') && ! in_array($readerConsent, ['accepted', 'declined'], true))
    <aside class="reader-consent-banner" role="region" aria-labelledby="reader-consent-banner-title">
        <div class="reader-consent-copy" data-nosnippet>
            <h2 id="reader-consent-banner-title">{{ __('consent.banner_title') }}</h2>
            <p>
                {{ __('consent.banner_body', ['retention_days' => config('analytics.unique_read_retention_days')]) }}
                <a href="{{ route('legal.page', ['locale' => $localeSegment, 'page' => 'cookies']) }}">{{ __('legal.cookies.title') }}</a>
            </p>
        </div>
        <form method="post" action="{{ route($retainSearch ? 'search' : 'reader-consent.update', ['locale' => $localeSegment]) }}" class="reader-consent-actions">
            @csrf
            @if($retainSearch)
                <input type="hidden" name="q" value="{{ $query }}">
                <input type="hidden" name="category" value="{{ $category }}">
                <input type="hidden" name="subtopic" value="{{ $subtopic ?? '' }}">
                <input type="hidden" name="page" value="{{ $results->currentPage() }}">
            @else
                <input type="hidden" name="return_to" value="{{ request()->routeIs('home', 'topic.show', 'subtopic.show', 'fiction') ? request()->getRequestUri() : request()->getPathInfo() }}">
            @endif
            <button class="button button-secondary" type="submit" name="choice" value="accept">{{ __('consent.allow') }}</button>
            <button class="button button-secondary" type="submit" name="choice" value="decline">{{ __('consent.decline') }}</button>
        </form>
    </aside>
@endif
@if(request()->routeIs('home', 'topic.show', 'confessions.public') && (app(\App\Support\Analytics\ExternalTags::class)->enabled() || \App\Support\Analytics\PublicTraffic::enabled()))
    <div class="reader-choice-links" data-nosnippet>
        <a href="{{ route('legal.page', ['locale' => $localeSegment, 'page' => 'cookies']) }}#cookie-choices">{{ __('placements.choices') }}</a>
        <button type="button" hidden data-cmp-renew>{{ config('external_tags.provider') === 'google' ? __('consent.external_ads') : 'Cookiebot' }}</button>
    </div>
@endif
