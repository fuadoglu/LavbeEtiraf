@extends('layouts.app')

@section('title', __('guest.write_pending_title').' · '.config('app.name'))
@section('page-icon', 'pen-line')

@section('content')
    <section class="write-page submission-result" data-submission="{{ hash_hmac('sha256', (string) request()->input('idempotency_key'), config('app.key')) }}" data-clear-confession-draft="{{ \App\Support\Security\DraftScope::key(request()) }}">
        <h1>{{ __('guest.write_pending_title') }}</h1>
        <p>{{ __(\App\Support\Automation\Engine::reviewDisclosed() ? 'automation.notice' : 'guest.write_pending_body') }}</p>
        <p class="submission-alias">{{ $confession->author_alias }}</p>
        <p data-public-signature>{{ __($hasPublicName ? 'guest.write_signature_named' : 'guest.write_signature_anonymous') }}</p>
        @php($contentLanguage = app(\App\Support\Lavbe\LocaleRegistry::class)->resolveTag($confession->locale))
        <p>{{ __('guest.content_language') }} · <span lang="{{ $contentLanguage['code'] }}">{{ $contentLanguage['native'] }}</span></p>
        @if($recoveryCode)
        <div class="recovery-code" aria-labelledby="recovery-heading">
            <h2 id="recovery-heading">{{ __('guest.write_recovery_title') }}</h2>
            <p>{{ __('guest.write_recovery_once') }}</p>
            <code dir="ltr">{{ $recoveryCode }}</code>
            <button type="button" class="button button-secondary" data-copy-recovery hidden
                data-copied="{{ __('guest.write_copied') }}" data-manual="{{ __('guest.write_copy_manual') }}">{{ __('guest.write_copy_code') }}</button>
            <p role="status" data-copy-status></p>
        </div>
        @endif
        <a href="{{ route('confessions.status', ['locale' => $lavbeLocale['segment'], 'publicId' => $confession->public_id]) }}">{{ __('guest.write_owner_link') }}</a>
    </section>
@endsection
