@extends('layouts.app')

@section('title', __('guest.write_duplicate_title').' · '.config('app.name'))

@section('content')
    <section class="write-page submission-result" data-submission="{{ hash_hmac('sha256', (string) request()->input('idempotency_key'), config('app.key')) }}" data-clear-confession-draft="{{ \App\Support\Security\DraftScope::key(request()) }}">
        <h1>{{ __('guest.write_duplicate_title') }}</h1>
        <p>{{ __('guest.write_duplicate_body') }}</p>
        @if(request()->cookie('lavbe_owner_'.$confession->public_id))
            <a href="{{ route('confessions.status', ['locale' => $lavbeLocale['segment'], 'publicId' => $confession->public_id]) }}">{{ __('guest.write_owner_link') }}</a>
        @else
            <a href="{{ route('home', ['locale' => $lavbeLocale['segment']]) }}"><x-icon name="arrow-left" class="icon-small" />{{ __('ui.back') }}</a>
        @endif
    </section>
@endsection
