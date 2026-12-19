@extends('layouts.app')
@section('title', __('participation.supported_heading').' · '.config('app.name'))
@section('page-icon', 'heart')
@push('head')<meta name="robots" content="noindex,nofollow">@endpush
@section('content')
<section class="supported-page" aria-labelledby="supported-title">
    <header class="page-heading supported-heading">
        <h1 id="supported-title">{{ __('participation.supported_heading') }}</h1>
        @if($confessions->total() > 0)
            <span class="supported-count">{{ $confessions->total() }}</span>
        @endif
    </header>

    @if($confessions->isEmpty())
        <div class="supported-empty">
            <span class="empty-mark" aria-hidden="true"></span>
            <h2>{{ __('participation.supported_empty') }}</h2>
            <p>{{ __('participation.supported_hint') }}</p>
            <div class="supported-actions">
                <a class="button button-primary" href="{{ route('home', ['locale' => $lavbeLocale['segment']]) }}"><x-icon name="book-open" class="icon-small" />{{ __('ui.back') }}</a>
                <a class="button button-secondary" href="{{ route('search', ['locale' => $lavbeLocale['segment']]) }}"><x-icon name="search" class="icon-small" />{{ __('lavbe.search_title') }}</a>
            </div>
        </div>
    @else
        <p class="muted">{{ __('participation.supported_hint') }}</p>
        <div class="confession-feed feed-list"><x-feed-items :confessions="$confessions" /></div>
        <x-pagination :paginator="$confessions" />
    @endif
</section>
@endsection
