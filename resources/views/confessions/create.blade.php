@extends('layouts.app')

@section('title', __('guest.write_title').' · '.config('app.name'))
@section('page-icon', 'pen-line')

@section('content')
    <section class="write-page composer-page" aria-labelledby="write-title">
        <header class="page-heading">
            <h1 id="write-title">{{ __('guest.write_title') }}</h1>
            <div class="write-disclosure" role="note">
                <x-icon name="shield-check" />
                <p><strong>{{ __('guest.write_anonymous') }}</strong> {{ __(\App\Support\Automation\Engine::reviewDisclosed() ? 'automation.notice' : 'guest.write_public_search_notice') }}</p>
            </div>
        </header>

        @include('confessions._form', ['formAction' => route('confessions.store', ['locale' => $lavbeLocale['segment']])])
    </section>
@endsection
