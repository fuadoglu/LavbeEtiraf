@extends('layouts.app')

@section('title', __('transition.staff'))

@section('content')
    <x-moderation-auth :title="__('transition.staff')" :intro="__('transition.invitation', ['minutes' => config('moderation.invitation_minutes')])">
        <form method="post" action="{{ route('moderation.setup.store') }}">
            @csrf
            <x-form-field :label="__('moderation.email')" name="email">
                <input id="email" type="email" name="email" autocomplete="username" required @error('email') aria-invalid="true" aria-describedby="email-description" @enderror>
            </x-form-field>
            <x-form-field :label="__('moderation.profile_email_code')" name="confirmation_code">
                <input id="confirmation_code" name="confirmation_code" autocomplete="one-time-code" autocapitalize="none" spellcheck="false" required @error('confirmation_code') aria-invalid="true" aria-describedby="confirmation_code-description" @enderror>
            </x-form-field>
            <x-form-field :label="__('account.password')" name="password">
                <input id="password" type="password" name="password" autocomplete="new-password" required @error('password') aria-invalid="true" aria-describedby="password-description" @enderror>
            </x-form-field>
            <x-form-field :label="__('account.password_confirmation')" name="password_confirmation">
                <input id="password_confirmation" type="password" name="password_confirmation" autocomplete="new-password" required @error('password_confirmation') aria-invalid="true" aria-describedby="password_confirmation-description" @enderror>
            </x-form-field>
            <button class="button button-primary" type="submit">{{ __('account.reset_password') }}</button>
            <a href="{{ route('moderation.login') }}">{{ __('moderation.login_title') }}</a>
        </form>
    </x-moderation-auth>
@endsection
