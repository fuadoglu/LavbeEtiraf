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
        <form method="post" action="{{ route('search', ['locale' => $lavbeLocale['segment']]) }}" class="form-field search-form" role="search" aria-labelledby="search-title">
            @csrf
            <label for="feed-search">{{ __('lavbe.search_label') }}</label>
            <input id="feed-search" type="search" name="q" value="{{ $query }}" maxlength="{{ config('lavbe.limits.search_query') }}" autocomplete="off" enterkeyhint="search" aria-describedby="search-hint" required>
            <button class="button button-primary" type="submit"><x-icon name="search" class="icon-small" />{{ __('lavbe.search_submit') }}</button>
            <p class="field-description" id="search-hint">{{ __('lavbe.search_hint') }}</p>
            <div class="search-topic-filter">
                <label for="search-category">{{ __('lavbe.search_topic_filter') }}</label>
                <div class="write-select">
                    <select id="search-category" name="category">
                        <option value="">{{ __('lavbe.all_categories') }}</option>
                        @foreach($categories as $topic)
                            <option value="{{ $topic['key'] }}" @selected($category === $topic['key'])>{{ $topic['label'] }}</option>
                        @endforeach
                    </select>
                    <x-icon name="chevron-down" class="icon-small" />
                </div>
            </div>
        </form>
        @if($results !== null)
            @if($results->isEmpty())
                <section class="search-empty" aria-labelledby="search-empty-title">
                    <h2 id="search-empty-title" tabindex="-1">{{ __('lavbe.search_empty') }}</h2>
                    <p>{{ __('lavbe.search_retry_hint') }}</p>
                </section>
            @else
                <p class="search-results-summary" id="search-results-summary" tabindex="-1">
                    {{ __('lavbe.search_results') }} <strong>{{ $results->total() }}</strong>
                </p>
                <div class="confession-feed feed-list" role="region" aria-labelledby="search-results-summary"><x-feed-items :confessions="$results" :search-query="$query" /></div>
                @if($results->hasPages())
                    <x-pagination :paginator="$results" method="post" :action="route('search', ['locale' => $lavbeLocale['segment']])" :fields="['q' => $query, 'category' => $category]" />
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
