@extends('layouts.app')
@section('title', __('transition.transfer'))
@section('page-icon', 'user-round')

@section('content')
    <section class="write-page account-page" aria-labelledby="transfer-title">
        <header class="page-heading">
            <h1 id="transfer-title">{{ __('transition.transfer') }}</h1>
            <p>{{ __('transition.intro') }}</p>
        </header>
        @if(session('status'))<x-status tone="success">{{ session('status') }}</x-status>@endif
        @if($step === 'verify')
            <form class="write-form" method="post" action="{{ route('legacy.verify') }}">
                @csrf
                <x-form-field :label="__('account.email')" name="email">
                    <input id="email" type="email" name="email" autocomplete="username" required @error('email') aria-invalid="true" aria-describedby="email-description" @enderror>
                </x-form-field>
                <x-form-field :label="__('moderation.password')" name="password">
                    <input id="password" type="password" name="password" autocomplete="current-password" required @error('password') aria-invalid="true" aria-describedby="password-description" @enderror>
                </x-form-field>
                <button class="button button-primary" type="submit">{{ __('transition.verify') }}</button>
            </form>
            <a href="{{ route('my.index') }}">{{ __('ui.back') }}</a>
        @else
            @if($step === 'select')
                @error('recovery_code')<x-status tone="error">{{ $message }}</x-status>@enderror
                @foreach(['confession' => $stories, 'comment' => $comments] as $kind => $items)
                    @if($items->isNotEmpty())
                        <section class="account-panel">
                            <h2>{{ $kind === 'comment' ? __('account.my_comments') : __('account.my_confessions') }}</h2>
                            @foreach($items as $item)
                                <article class="account-item">
                                    <div class="account-item-copy">
                                        <bdi>{{ $kind === 'comment' ? $item->author_alias : ($item->revisions->first()?->title ?: $item->author_alias) }}</bdi>
                                        <span class="account-item-meta">{{ $item->created_at?->toDateString() }}</span>
                                    </div>
                                    <form method="post" action="{{ route('legacy.select') }}">
                                        @csrf
                                        <input type="hidden" name="kind" value="{{ $kind }}">
                                        <input type="hidden" name="item" value="{{ $item->public_id }}">
                                        <button class="button button-secondary" type="submit">{{ __('guest.write_recovery_code') }}</button>
                                    </form>
                                </article>
                            @endforeach
                            <x-pagination :paginator="$items" />
                        </section>
                    @endif
                @endforeach
            @else
                <section class="submission-result">
                    <p>{{ __('transition.confirm') }}</p>
                    <code dir="ltr">{{ $link }}</code>
                    <code dir="ltr">{{ $code }}</code>
                    <form class="write-form" method="post" action="{{ route('legacy.confirm') }}">
                        @csrf
                        <x-form-field :label="__('guest.write_recovery_code')" name="recovery_code">
                            <input id="recovery_code" name="recovery_code" type="password" autocomplete="off" required>
                        </x-form-field>
                        <button class="button button-primary" type="submit">{{ __('transition.transfer') }}</button>
                    </form>
                    <a href="{{ route('legacy.start') }}">{{ __('ui.back') }}</a>
                </section>
            @endif
            <form method="post" action="{{ route('legacy.exit') }}">
                @csrf
                <button class="button button-secondary" type="submit">{{ __('account.logout') }}</button>
            </form>
        @endif
    </section>
@endsection
