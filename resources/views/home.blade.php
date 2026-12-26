@extends('layouts.app')

@php
    $topic = $category ? app(App\Support\Lavbe\LocaleRegistry::class)->category($category) : null;
    $languageCode = $lavbeLocale['code'];
    $heading = $subtopic !== null ? $subtopicLinks[$subtopic] : ($topic['labels'][$languageCode] ?? __('lavbe.feed_title'));
    $description = $subtopicDescription ?? $topic['descriptions'][$languageCode] ?? __('lavbe.feed_meta_description');
    if ($confessions->currentPage() > 1) {
        $description .= ' · '.__('lavbe.pagination_page', ['page' => $confessions->currentPage()]);
    }
    $title = $searchTitle.($confessions->currentPage() > 1 ? ' · '.__('lavbe.pagination_page', ['page' => $confessions->currentPage()]) : '');
    $topicParams = ['locale' => $lavbeLocale['segment'], 'category' => $category];
    $writeUrl = route('confessions.create', $topicParams + ['subtopic' => $subtopic]);
    $scope = $topicParams + \App\Support\Search\FeedUrl::filters($sort);
    $sortLabels = config('lavbe.feed_orders');
    $sortIcons = ['new' => 'sparkles', 'weekly' => 'calendar-days', 'popular' => 'flame'];
@endphp

@section('title', $title.' · '.config('app.name'))
@section('reader-consent-in-feed', 'true')
@if($topic)
    @section('category-icon', $topic['icon'])
@elseif(request()->query->has('sort'))
    @section('page-icon', $sortIcons[$sort])
@endif

@push('head')
    @if(! $topic && $confessions->onFirstPage() && ! request()->query->has('sort') && \App\Support\Http\CanonicalOrigin::isProductionRequest(request()))
        @if($verification = \App\Support\Search\SearchConsoleClient::verificationToken())
            <meta name="google-site-verification" content="{{ $verification }}">
        @endif
    @endif
    @if($subtopic === null)
        @include('components.public-analytics', ['pageType' => $topic ? 'topic' : 'home'])
    @endif
    <x-public-search-meta :canonical="rtrim((string) config('app.url'), '/').$canonical" :title="$title" :description="$description" />
    @if(! $categoryIndexable)
        <meta name="robots" content="noindex,follow">
    @else
        @if($subtopic !== null && $confessions->onFirstPage())
            <x-subtopic-search-meta :canonical="rtrim((string) config('app.url'), '/').$canonical" :title="$title" :heading="$heading" :category="$topic" />
        @endif
        @foreach($alternates as $code => $href)
            <link rel="alternate" hreflang="{{ $code }}" href="{{ $href }}">
        @endforeach
    @endif
    @if($confessions->nextPageUrl())<link rel="next" href="{{ $confessions->nextPageUrl() }}">@endif
@endpush

@section('content')
    <section class="feed-page" aria-labelledby="feed-title">
        <header @class([
            'feed-heading',
            'feed-heading--illustrated' => ! $topic,
            'feed-heading--populated' => $confessions->isNotEmpty() && ! $topic,
        ])>
            <div class="feed-introduction" @if($topic) data-category-art="{{ $category }}" @endif>
                @if($topic)
                    <x-category-art :category="$category" />
                @endif
                @if($subtopic !== null)
                    <nav class="subtopic-trail" aria-label="{{ __('lavbe.breadcrumb') }}">
                        <a href="{{ route('home', ['locale' => $lavbeLocale['segment']]) }}">{{ __('lavbe.feed_title') }}</a>
                        <span aria-hidden="true">/</span>
                        <a href="{{ route('topic.show', ['locale' => $lavbeLocale['segment'], 'category' => $category]) }}">{{ $topic['labels'][$languageCode] }}</a>
                    </nav>
                @endif
                <h1 id="feed-title" @if($topic) class="category-title" data-topic="{{ $category }}" @endif>@if($topic)<x-icon :name="$topic['icon']" />@endif{{ $heading }}</h1>
                <p>{{ $topic ? $description : __('lavbe.feed_subtitle') }}</p>
                @if($topic && $subtopic === null)
                    <div class="topic-volume">
                        <span>{{ __('lavbe.topic_count') }} <strong>{{ $confessions->total() }}</strong></span>
                        @if($confessions->total() > 0 && $confessions->total() < 5)
                            <a href="{{ route('home', ['locale' => $lavbeLocale['segment']]) }}">{{ __('lavbe.all_confessions') }}</a>
                        @endif
                    </div>
                @endif
            </div>
            @if($subtopicLinks)
                <nav class="subtopic-links" aria-label="{{ __('topics.browse') }}">
                    @if($subtopic !== null)
                        <a href="{{ route('topic.show', $scope) }}">{{ __('topics.all') }}</a>
                    @endif
                    @foreach($subtopicLinks as $key => $label)
                        <a href="{{ route('subtopic.show', $scope + ['subtopic' => $key]) }}"
                           @if($key === $subtopic) aria-current="page" @endif>{{ $label }}</a>
                    @endforeach
                </nav>
            @endif
            @if($subtopicIdeas)
                <div class="subtopic-ideas">
                    <strong><x-icon name="pen-line" class="icon-small" />{{ __('topics.ideas') }}</strong>
                    <span>
                        @foreach($subtopicIdeas as $key => $label)
                            <a href="{{ route('confessions.create', $topicParams + ['subtopic' => $key]) }}">{{ $label }}</a>@unless($loop->last) · @endunless
                        @endforeach
                    </span>
                </div>
            @endif
        </header>
        <div class="feed-layout">
            <aside class="feed-topic-sidebar" aria-labelledby="feed-topics-heading">
                <h2 id="feed-topics-heading">{{ __('lavbe.topics_button') }}</h2>
                <x-topic-panel variant="desktop" :selected="$category" :categories="$categories" />
            </aside>
            <div class="feed-main">
                <div class="feed-controls">
                    <x-topic-panel :selected="$category" :categories="$categories" class="feed-topic-picker-mobile" />
                    <nav class="sort-panel" aria-label="{{ __('lavbe.sort_label') }}">
                        @foreach($sortLabels as $key => $label)
                            @php
                                $href = route(request()->route()->getName(), request()->route()->parameters() + \App\Support\Search\FeedUrl::filters($key));
                            @endphp
                            <a class="sort-link" href="{{ $href }}" @if($sort === $key) aria-current="page" @endif><x-icon :name="$sortIcons[$key]" class="icon-small" /><span class="sort-label-full">{{ __($label) }}</span><span class="sort-label-short">{{ $key === 'popular' ? __('lavbe.sort_popular_short') : __($label) }}</span></a>
                        @endforeach
                    </nav>
                </div>

                @if($confessions->isEmpty())
                    <div class="empty-state">
                        <span class="empty-mark" aria-hidden="true"></span>
                        @if($sort === 'weekly')
                            <h2>{{ __('lavbe.feed_weekly_empty') }}</h2>
                            <p><a class="text-link" href="{{ url()->current() }}">{{ __('telemetry.latest') }}</a></p>
                        @else
                            <h2>{{ $category ? __('lavbe.category_empty') : __('lavbe.feed_empty') }}</h2>
                            <p>{{ __('lavbe.feed_empty_description') }}</p>
                        @endif
                        <a class="button" href="{{ $writeUrl }}"><x-icon name="pen-line" />{{ __('guest.write_title') }}</a>
                    </div>
                    @include('components.reader-consent-banner')
                @else
                    <div class="confession-feed feed-list" aria-label="{{ __('lavbe.feed_title') }}">
                        <x-feed-items :confessions="$confessions" :sort="$sort" :active-category="$category" :ad-slot="$adSlot ?? null" show-reader-consent />
                    </div>
                    @if($confessions->hasPages())
                        <x-pagination :paginator="$confessions" :first-url="$confessions->path().($sort === 'new' ? '' : '?sort='.$sort)" />
                    @endif
                @endif
            </div>
        </div>
    </section>
@endsection
