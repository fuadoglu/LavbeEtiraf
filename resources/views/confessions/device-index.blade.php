@extends('layouts.app')

@section('title', __('guest.device_title').' · '.config('app.name'))
@section('page-icon', 'user-round')

@section('content')
    <section class="write-page device-page" aria-labelledby="device-title">
        <header class="page-heading">
            <h1 id="device-title">{{ __('guest.device_title') }}</h1>
            <p>{{ __('guest.device_intro') }}</p>
        </header>

        @if(session('status'))<x-status tone="success">{{ session('status') }}</x-status>@endif

        <nav class="device-tabs" aria-label="{{ __('guest.device_title') }}">
            @foreach(['confessions' => 'pen-line', 'comments' => 'message-circle'] as $section => $icon)
                <a class="button {{ ($section === 'comments') === $comments ? 'button-primary' : 'button-secondary' }}"
                    @if(($section === 'comments') === $comments) aria-current="page" @endif
                    href="{{ route('confessions.device', ['locale' => $lavbeLocale['segment'], 'section' => $section]) }}">
                    <x-icon :name="$icon" />{{ __('account.my_'.$section) }}
                </a>
            @endforeach
            <a class="button button-secondary" href="{{ route('confessions.create', ['locale' => $lavbeLocale['segment']]) }}" data-device-draft="{{ \App\Support\Security\DraftScope::key(request()) }}" hidden>
                <x-icon name="pen-line" />{{ __('state.draft') }}
            </a>
        </nav>
        @if($items->isEmpty())
            <div class="empty-state device-empty">
                <span class="empty-mark" aria-hidden="true"></span>
                <p>{{ __($comments ? 'notebook.empty' : 'guest.device_empty') }}</p>
                <a class="button" href="{{ route($comments ? 'home' : 'confessions.create', ['locale' => $lavbeLocale['segment']]) }}">{{ __($comments ? 'lavbe.feed_title' : 'guest.write_title') }}</a>
            </div>
        @else
            <div class="device-confession-list">
                @foreach($items as $item)
                    @php
                        $revision = $item->revisions->first();
                        $state = $item->status === 'unpublished' ? ($revision?->status ?? 'unpublished') : $item->status;
                        $language = $comments ? $item->confession->locale : $item->locale;
                        $segment = app(App\Support\Lavbe\LocaleRegistry::class)->urlSegment($language);
                        $url = $comments ? route('participation.comment.status', ['locale' => $segment, 'commentPublicId' => $item->public_id])
                            : route('confessions.status', ['locale' => $segment, 'publicId' => $item->public_id]);
                    @endphp
                    <article class="feed-card">
                        <p class="device-confession-status">{{ __('state.'.$state) }} · <time datetime="{{ $item->created_at->toAtomString() }}">{{ $item->created_at->toDateString() }}</time></p>
                        <h2><a href="{{ $url }}" @unless($comments) lang="{{ $language }}" @endunless>{{ $comments ? __('participation.manage_comment').' · '.$item->author_alias : ($revision?->title ?: __('lavbe.untitled_confession')) }}</a></h2>
                    </article>
                @endforeach
            </div>
            @if($items->hasPages())
                <x-pagination :paginator="$items" />
            @endif
        @endif
        <div class="device-page-actions">
            @if($items->isNotEmpty())
                <a class="button" href="{{ route('confessions.create', ['locale' => $lavbeLocale['segment']]) }}"><x-icon name="pen-line" />{{ __('guest.write_title') }}</a>
            @endif
            @if($canTransfer)
                <a class="button button-secondary" href="{{ route('legacy.start', ['locale' => $lavbeLocale['segment']]) }}">{{ __('transition.transfer') }}</a>
            @endif
        </div>
        <details class="device-recover" @if($errors->has('recovery_code')) open @endif>
            <summary>{{ __('notebook.restore') }}</summary>
            <form class="write-form" method="post" action="{{ route('confessions.recovery.lookup', ['locale' => $lavbeLocale['segment']]) }}">
                @csrf
                <x-form-field name="recovery_code" :label="__('guest.write_recovery_code')">
                    <input id="recovery_code" type="password" name="recovery_code" autocomplete="off" autocapitalize="none" spellcheck="false" dir="ltr" required minlength="{{ config('lavbe.limits.recovery_code_min') }}" maxlength="{{ config('lavbe.limits.recovery_code') }}">
                </x-form-field>
                <label class="age-confirmation"><input type="checkbox" name="remember_device" value="1"><span>{{ __('participation.remember_device') }}</span></label>
                <button class="button button-primary" type="submit">{{ __('guest.write_recover_submit') }}</button>
            </form>
        </details>
        @if($canForgetDevice)
            <details class="device-access">
                <summary>{{ __('guest.device_forget') }}</summary>
                <form method="post" action="{{ route('confessions.device.forget', ['locale' => $lavbeLocale['segment']]) }}">
                    @csrf
                    <p id="device-forget-hint">{{ __('guest.device_forget_hint') }} {{ __('notebook.separate') }}</p>
                    <button class="button button-secondary" type="submit" aria-describedby="device-forget-hint">{{ __('guest.device_forget') }}</button>
                </form>
            </details>
        @endif
    </section>
@endsection
