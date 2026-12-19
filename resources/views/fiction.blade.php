@extends('layouts.app')

@php
    $segment = $lavbeLocale['segment'];
    $heading = __('automation.story_label').($topic ? ' · '.$topic['labels'][$lavbeLocale['code']] : '');
    $title = $heading.($confessions->onFirstPage() ? '' : ' · '.__('lavbe.pagination_page', ['page' => $confessions->currentPage()]));
@endphp

@section('title', $title.' · '.config('app.name'))
@section('reader-consent-in-feed', 'true')
@if($topic)
    @section('category-icon', $topic['icon'])
@endif

@push('head')
    <x-public-search-meta :canonical="rtrim((string) config('app.url'), '/').$canonical" :title="$title" :description="$heading" />
    @if($topic || $confessions->isEmpty())<meta name="robots" content="noindex,follow">@endif
    @if($confessions->nextPageUrl())<link rel="next" href="{{ $confessions->nextPageUrl() }}">@endif
@endpush

@section('content')
    <section class="search-page" aria-labelledby="fiction-title">
        <nav class="confession-breadcrumb" aria-label="{{ __('lavbe.breadcrumb') }}">
            <a href="{{ route('home', ['locale' => $segment]) }}">{{ __('lavbe.feed_title') }}</a>
            @if($topic)
                <span aria-hidden="true">›</span>
                <a href="{{ route('fiction', ['locale' => $segment]) }}">{{ __('lavbe.all_categories') }}</a>
            @endif
        </nav>
        <header class="page-heading" @if($topic) data-category-art="{{ $category }}" @endif>
            @if($topic)
                <x-category-art :category="$category" />
            @endif
            <h1 id="fiction-title">{{ $heading }}</h1>
        </header>
        @if($confessions->isEmpty())
            <p class="search-empty">{{ __($topic ? 'lavbe.category_empty' : 'lavbe.feed_empty') }}</p>
            @include('components.reader-consent-banner')
        @else
            <div class="confession-feed feed-list">
                <x-feed-items :confessions="$confessions" :active-category="$category" show-reader-consent />
            </div>
            <x-pagination :paginator="$confessions" :first-url="$confessions->path()" />
        @endif
    </section>
@endsection
