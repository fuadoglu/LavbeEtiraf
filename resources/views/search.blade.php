@extends('layouts.app')

@section('title', __('lavbe.search_title').' · '.config('app.name'))
@section('page-icon', 'search')

@push('head')
    <meta name="robots" content="noindex,nofollow">
@endpush

@section('content')
    <section class="search-page" aria-labelledby="search-title" data-search-page>
        <header class="page-heading">
            <h1 id="search-title">{{ __('lavbe.search_title') }}</h1>
        </header>
        <p class="field-error" role="alert" tabindex="-1" data-search-error
           data-failure="{{ __('ui.service_unavailable') }}" data-limited="{{ __('guest.write_too_many') }}"
           data-expired="{{ __('ui.session_expired') }}" data-refresh="{{ __('guest.validation_refresh') }}" hidden></p>
        <form method="post" action="{{ route('search', ['locale' => $lavbeLocale['segment']]) }}" class="form-field search-form" role="search" aria-labelledby="search-title">
            @csrf
            @php($limitHint = __('lavbe.search_limit', ['limit' => config('lavbe.limits.search_query')]))
            <label for="feed-search">{{ __('lavbe.search_label') }}</label>
            <input id="feed-search" type="search" name="q" value="{{ $query }}" pattern="{{ '\s*[\s\S]{0,'.config('lavbe.limits.search_query').'}\s*' }}" autocomplete="off" enterkeyhint="search" data-search-limit="{{ config('lavbe.limits.search_query') }}" data-over="{{ __('notebook.excess') }}" title="{{ $limitHint }}" aria-describedby="search-hint search-limit-error">
            <button class="button button-primary" type="submit"><x-icon name="search" class="icon-small" />{{ __('lavbe.search_submit') }}</button>
            <p class="field-error" id="search-limit-error" role="alert" hidden></p>
            <p class="field-description" id="search-hint">{{ $limitHint }} {{ __('lavbe.search_hint') }}</p>
            <x-topic-picker search :categories="$categories" :category="$category" :subtopic="$subtopic ?? null" />
        </form>
        @if($results !== null)
            @if($results->isEmpty())
                <section class="search-empty" aria-labelledby="search-empty-title">
                    <h2 id="search-empty-title" tabindex="-1">{{ __('lavbe.search_empty') }}</h2>
                    <p>{{ __('lavbe.search_retry_hint') }}</p>
                    @if($suggestion)
                        <div class="search-suggestions">
                            <a class="search-suggestion-topic" href="{{ route('topic.show', ['locale' => $lavbeLocale['segment'], 'category' => $suggestion['key']]) }}">
                                <span>{{ __('lavbe.suggested_topic') }}</span> <strong>{{ $suggestion['label'] }}</strong>
                            </a>
                            @if($suggestion['retry'] !== null)
                                <form method="post" action="{{ route('search', ['locale' => $lavbeLocale['segment']]) }}">
                                    @csrf
                                    <input type="hidden" name="q" value="{{ $suggestion['retry'] }}">
                                    <input type="hidden" name="category" value="{{ $category }}">
                                    <input type="hidden" name="subtopic" value="{{ $subtopic ?? '' }}">
                                    <button class="search-suggestion-retry" type="submit">
                                        <span>{{ __('lavbe.try_search') }}</span> <strong>{{ $suggestion['retry'] }}</strong>
                                    </button>
                                </form>
                            @endif
                        </div>
                    @endif
                </section>
            @else
                <p class="search-results-summary" id="search-results-summary" tabindex="-1">
                    {{ __('lavbe.search_results') }} <strong>{{ $results->total() }}</strong>
                </p>
                <div class="confession-feed feed-list" role="region" aria-labelledby="search-results-summary"><x-feed-items :confessions="$results" :search-query="$query" /></div>
                @if($results->hasPages())
                    <x-pagination :paginator="$results" method="post" :action="route('search', ['locale' => $lavbeLocale['segment']])" :fields="['q' => $query, 'category' => $category, 'subtopic' => $subtopic ?? '']" />
                @endif
            @endif
        @endif
        @if($results === null || $results->isEmpty())
            <section class="search-topics" aria-labelledby="search-topics-title">
                <h2 id="search-topics-title">{{ __('lavbe.browse_topics') }}</h2>
                <x-topic-links :categories="$categories" :current-locale="$lavbeLocale" :show-all="false" />
            </section>
        @endif
    </section>
@endsection
