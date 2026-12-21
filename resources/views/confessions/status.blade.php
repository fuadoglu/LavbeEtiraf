@extends('layouts.app')

@section('title', __('guest.write_status_title').' · '.config('app.name'))

@section('content')
    <section class="write-page submission-result">
        <h1>{{ __('guest.write_status_title') }}</h1>
        @if(session('status'))<x-status tone="success">{{ session('status') }}</x-status>@endif
        @php($latest = $confession->revisions->first())
        @php($state = $confession->status === 'unpublished' ? ($latest?->status ?? 'unpublished') : $confession->status)
        <p>{{ $state === 'withdrawn' ? __('guest.write_withdrawn') : __('state.'.$state) }}</p>
        @if($confession->status === 'hidden')<p><a href="{{ route('appeals.create', ['locale' => $lavbeLocale['segment'], 'type' => 'confession', 'targetPublicId' => $confession->public_id]) }}">{{ __('reports.appeal_title') }}</a></p>@endif
        <p class="submission-alias">{{ $confession->author_alias }}</p>
        @php($contentLanguage = app(\App\Support\Lavbe\LocaleRegistry::class)->resolveTag($confession->locale))
        <p>{{ __('guest.content_language') }} · <span lang="{{ $contentLanguage['code'] }}">{{ $contentLanguage['native'] }}</span></p>
        @if($confession->status === 'public')
            <p><a href="{{ route('confessions.public', ['locale' => $contentLanguage['segment'], 'publicId' => $confession->public_id]) }}">{{ __('guest.read_published') }}</a></p>
        @endif
        @if($confession->revisions->isNotEmpty())
            <article class="owner-revision" lang="{{ $contentLanguage['code'] }}">
                @if($confession->revisions->first()->title)<h2>{{ $confession->revisions->first()->title }}</h2>@endif
                <p>{{ $confession->revisions->first()->body }}</p>
            </article>
        @endif
        @if($latest?->status === 'pending' && $confession->status === 'public')
            <x-status>{{ __(\App\Support\Automation\Engine::reviewDisclosed() ? 'automation.notice' : 'guest.write_pending_body') }}</x-status>
        @endif
        @if($latest && in_array($latest->status, ['changes_requested', 'rejected'], true))
            <x-status>
                <strong>{{ __($latest->status === 'rejected' ? 'moderation.reject' : 'moderation.request_changes') }}</strong>
                @if($latest->moderator_message)<p>{{ $latest->moderator_message }}</p>@endif
            </x-status>
        @endif
        @if($latest && $confession->canSubmitRevision($latest))
            <details @if($errors->hasAny(['title', 'body', 'author_display_name'])) open @endif>
                <summary>{{ __('guest.revise_confession') }}</summary>
                <form class="write-form" method="post" action="{{ route('confessions.revise', ['locale' => $lavbeLocale['segment'], 'publicId' => $confession->public_id]) }}">
                    @csrf
                    <input type="hidden" name="expected_lock_version" value="{{ $confession->lock_version }}">
                    <x-form-field name="title" :label="__('guest.write_subject')">
                        <input id="title" name="title" required data-codepoint-limit="{{ config('lavbe.limits.confession_title') }}" data-over="{{ __('notebook.excess') }}" value="{{ old('title', $latest->title) }}">
                    </x-form-field>
                    <x-form-field name="author_display_name" :label="__('guest.author_name_label')" :hint="__('guest.author_name_hint')">
                        <input id="author_display_name" name="author_display_name" autocomplete="off" data-codepoint-limit="{{ config('lavbe.limits.author_display_name') }}" data-over="{{ __('notebook.excess') }}" value="{{ old('author_display_name', $latest->author_display_name) }}" aria-describedby="author_display_name-description">
                    </x-form-field>
                    <x-form-field name="body" :label="__('guest.write_body')">
                        <textarea id="body" name="body" required rows="8" data-codepoint-limit="{{ config('lavbe.limits.confession_body') }}" data-over="{{ __('notebook.excess') }}">{{ old('body', $latest->body) }}</textarea>
                    </x-form-field>
                    <button class="button button-primary" type="submit">{{ __('guest.write_submit') }}</button>
                </form>
            </details>
        @endif
        <a href="{{ route('confessions.recovery.form', ['locale' => $lavbeLocale['segment'], 'publicId' => $confession->public_id]) }}">{{ __('guest.write_recover_title') }}</a>
        @if(in_array($confession->status, ['public', 'unpublished'], true))
            <form method="post" action="{{ route('confessions.reviews', ['locale' => $lavbeLocale['segment'], 'publicId' => $confession->public_id]) }}">
                @csrf
                <input type="hidden" name="open" value="{{ $confession->reviews_open ? '0' : '1' }}">
                <input type="hidden" name="idempotency_key" value="{{ \App\Support\Security\IdempotencyKey::generate() }}">
                <button class="button button-secondary" type="submit">{{ $confession->reviews_open ? __('participation.reviews_close') : __('participation.reviews_open') }}</button>
            </form>
        @endif
        @if(in_array($confession->status, ['unpublished', 'public'], true))
            <form method="post" action="{{ route('confessions.withdraw', ['locale' => $lavbeLocale['segment'], 'publicId' => $confession->public_id]) }}">
                @csrf
                <input type="hidden" name="expected_lock_version" value="{{ $confession->lock_version }}">
                <input type="hidden" name="idempotency_key" value="{{ \App\Support\Security\IdempotencyKey::generate() }}">
                <x-form-field :label="__('guest.write_confirm_withdraw')" name="confirm_withdraw"><input @if($errors->has('confirm_withdraw')) aria-describedby="confirm_withdraw-description" @endif aria-invalid="{{ $errors->has('confirm_withdraw') ? 'true' : 'false' }}" type="checkbox" id="confirm_withdraw" name="confirm_withdraw" value="1" required></x-form-field>
                <button class="button button-secondary" type="submit">{{ __('guest.write_withdraw') }}</button>
            </form>
        @elseif($confession->status === 'withdrawn')
            @if($confession->republish_requested_at)<p>{{ __('guest.write_republish_pending') }}</p>@endif
            @if($confession->public_revision_id && ! $confession->republish_requested_at)
                <form method="post" action="{{ route('confessions.republish', ['locale' => $lavbeLocale['segment'], 'publicId' => $confession->public_id]) }}">
                    @csrf
                    <input type="hidden" name="expected_lock_version" value="{{ $confession->lock_version }}">
                    <input type="hidden" name="idempotency_key" value="{{ \App\Support\Security\IdempotencyKey::generate() }}">
                    <x-form-field :label="__('guest.write_confirm_republish')" name="confirm_republish"><input @if($errors->has('confirm_republish')) aria-describedby="confirm_republish-description" @endif aria-invalid="{{ $errors->has('confirm_republish') ? 'true' : 'false' }}" type="checkbox" id="confirm_republish" name="confirm_republish" value="1" required></x-form-field>
                    <button class="button button-primary" type="submit">{{ __('guest.write_republish') }}</button>
                </form>
            @endif
        @endif
    </section>
@endsection
