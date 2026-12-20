@extends('layouts.app')

@section('title', __('moderation.challenge_title'))

@section('content')
    <x-moderation-auth :title="__('moderation.challenge_title')" :intro="__('moderation.challenge_body', ['hours' => config('moderation.mfa_session_hours')])">
        @if($retryAction)
            <x-status tone="warning">{{ __('moderation.mfa_retry_action') }}</x-status>
        @endif
        <form method="post" action="{{ route('moderation.mfa.verify', ['locale' => request()->route('locale')]) }}">
            @csrf
            <x-form-field :label="__('moderation.verify_code')" name="code"><input @if($errors->has('code')) aria-describedby="code-description" @endif aria-invalid="{{ $errors->has('code') ? 'true' : 'false' }}" id="code" type="text" name="code" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="one-time-code" required></x-form-field>
            <button class="button button-primary" type="submit">{{ __('moderation.verify') }}</button>
        </form>
        <form method="post" action="{{ route('moderation.logout', ['locale' => request()->route('locale')]) }}">@csrf<button class="button button-secondary" type="submit">{{ __('moderation.logout') }}</button></form>
    </x-moderation-auth>
@endsection
