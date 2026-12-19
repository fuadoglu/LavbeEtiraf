@extends('layouts.app')

@php
    $statusCode = $exception->getStatusCode();
    $message = __(match ($statusCode) {
        403 => 'ui.forbidden',
        404 => 'ui.missing',
        410 => 'ui.gone',
        419 => 'ui.session_expired',
        429 => 'guest.write_too_many',
        default => 'ui.request_failed',
    });
@endphp
@section('title', $message.' · '.config('app.name'))
@push('head')<meta name="robots" content="noindex,nofollow">@endpush

@section('content')
    <section class="not-found" aria-labelledby="not-found-title">
        <p class="not-found-code" aria-hidden="true">{{ $statusCode }}</p>
        <h1 id="not-found-title">{{ $message }}</h1>
        @if($statusCode === 404)
            <p class="muted">{{ __('ui.missing_body') }}</p>
        @endif
        <a class="button" href="{{ route('home', ['locale' => $lavbeLocale['segment']]) }}"><x-icon name="arrow-left" /> {{ __('ui.back') }}</a>
    </section>
@endsection
