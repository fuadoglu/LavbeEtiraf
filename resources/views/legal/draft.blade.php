@extends('layouts.app')

@section('title', $copy['title'].' · '.config('app.name'))

@push('head')
    <meta name="robots" content="noindex,nofollow">
@endpush

@section('content')
    <article class="reading-page" aria-labelledby="legal-title">
        <h1 id="legal-title">{{ $copy['title'] }}</h1>
        @if(\App\Support\Automation\Engine::reviewDisclosed() && in_array(request()->route('page'), ['privacy', 'terms','community'],true))
            <p class="field-description">{{ __('automation.notice') }}</p>
        @endif
        @include('legal._copy', ['copy' => $copy])
        @if(in_array(request()->route('page'), ['privacy', 'cookies'], true))
            <section class="legal-section">
                <h2>{{ __('legal.advertising.heading') }}</h2>
                <p>{{ __('legal.advertising.cookies') }}</p>
                <p>{{ __('legal.advertising.choice') }}</p>
                <p><a href="https://myadcenter.google.com/" rel="external nofollow noreferrer" referrerpolicy="no-referrer">{{ __('legal.advertising.settings') }}</a></p>
                <p><a href="https://policies.google.com/technologies/partner-sites" rel="external nofollow noreferrer" referrerpolicy="no-referrer">{{ __('legal.advertising.data') }}</a></p>
            </section>
        @endif
        @if(request()->route('page') === 'cookies')
            <p>{{ __('consent.preference_cookie_notice', ['consent_days' => config('analytics.reader_consent_days')]) }}</p>
            @include('components.reader-consent-settings')
            @include('components.external-consent-settings')
        @endif
        @if(in_array(request()->route('page'), ['privacy', 'data_request'], true))
            <p>{{ __('legal.rights') }}</p>
        @endif
        @if(request()->route('publisher') === 'contact' || in_array(request()->route('page'), ['privacy', 'data_request', 'operator'], true))
            @if(config('operations.legal_approved') && ($notice = \App\Support\Operations\ReleaseChecks::notices()[$lavbeLocale['code']] ?? null))
                @foreach(preg_split('/\R\R+/', $notice) as $paragraph)
                    <p>{{ $paragraph }}</p>
                @endforeach
            @endif
            @if(config('lavbe.operator_name'))
                <p>{{ __('legal.operator.title') }} · {{ config('lavbe.operator_name') }}</p>
            @endif
            @if($email = \App\Support\Operations\ReleaseChecks::publicPrivacyEmail())
                <p>{{ __('legal.contact_label') }} · <a href="mailto:{{ $email }}">{{ $email }}</a></p>
            @else
                <p>{{ __('legal.contact_unavailable') }}</p>
            @endif
        @endif
        @if(request()->routeIs('publisher.page'))
            @php
                $related = match (request()->route('publisher')) {
                    'about' => ['operator', 'community'],
                    'contact' => ['operator', 'data_request', 'illegal_content'],
                    'editorial-policy' => ['terms', 'community', 'illegal_content'],
                };
            @endphp
            <ul class="publisher-links">
                @foreach($related as $target)
                    <li><a href="{{ route('legal.page', ['locale' => request()->route('locale'), 'page' => $target]) }}">{{ __('legal.'.$target.'.title') }}</a></li>
                @endforeach
            </ul>
        @endif
        @if(request()->route('page') === 'privacy')
            <p><a href="{{ route('legal.page', ['locale' => request()->route('locale'), 'page' => 'data_request']) }}">{{ __('legal.data_request.title') }}</a></p>
            <p><a href="{{ route('legal.page', ['locale' => request()->route('locale'), 'page' => 'cookies']) }}">{{ __('legal.cookies.title') }}</a></p>
        @endif
    </article>
@endsection
