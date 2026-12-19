@extends('layouts.app')

@section('title', __('moderation.profile_title'))

@section('content')
    <x-moderation-shell :title="__('moderation.profile_title')">
        <div class="moderation-profile">
            <section class="moderation-panel moderation-profile-name" aria-labelledby="profile-name-heading">
                <header class="moderation-panel-heading">
                    <h2 id="profile-name-heading">{{ __('moderation.profile_name') }}</h2>
                </header>
                <form class="moderation-profile-name-form" method="post" action="{{ route('moderation.profile.name', ['locale' => request()->route('locale')]) }}">
                    @csrf
                    <x-form-field name="name" :label="__('account.name')">
                        <input id="name" name="name" value="{{ old('name', $member->name) }}" autocomplete="name" maxlength="{{ config('lavbe.limits.account_name') }}" @error('name') aria-invalid="true" aria-describedby="name-description" @enderror required>
                    </x-form-field>
                    <button class="button button-primary" type="submit">{{ __('moderation.settings_save') }}</button>
                </form>
            </section>

            <section class="moderation-panel" aria-labelledby="profile-email-heading">
                <header class="moderation-panel-heading">
                    <h2 id="profile-email-heading">{{ __('moderation.profile_email') }}</h2>
                    <p><bdi>{{ $member->email }}</bdi></p>
                    <p>{{ __('moderation.profile_email_hint') }}</p>
                </header>
                <div class="moderation-content-column">
                    <form class="moderation-decision-form" method="post" action="{{ route('moderation.profile.email', ['locale' => request()->route('locale')]) }}">
                        @csrf
                        <x-form-field name="email" :label="__('moderation.profile_email_new')" :error="$errors->profileEmail->first('email')">
                            <input id="email" name="email" type="email" dir="ltr" autocomplete="email" value="{{ old('email', $pendingEmail) }}" maxlength="{{ config('lavbe.limits.account_email') }}" @error('email', 'profileEmail') aria-invalid="true" aria-describedby="email-description" @enderror required>
                        </x-form-field>
                        <x-form-field name="current_password" :label="__('moderation.profile_current_password')" id="email-current-password" :error="$errors->profileEmail->first('current_password')">
                            <input id="email-current-password" name="current_password" type="password" autocomplete="current-password" maxlength="{{ config('lavbe.limits.moderator_password') }}" @error('current_password', 'profileEmail') aria-invalid="true" aria-describedby="email-current-password-description" @enderror required>
                        </x-form-field>
                        <button class="button button-secondary" type="submit">{{ __('moderation.profile_email_send') }}</button>
                    </form>

                    @if($pendingEmail)
                        <form class="moderation-decision-form moderation-profile-confirmation" method="post" action="{{ route('moderation.profile.email.confirm', ['locale' => request()->route('locale')]) }}">
                            @csrf
                            <x-form-field name="confirmation_code" :label="__('moderation.profile_email_code')" :error="$errors->profileEmailConfirmation->first('confirmation_code')">
                                <input id="confirmation_code" name="confirmation_code" type="text" inputmode="numeric" autocomplete="one-time-code" dir="ltr" maxlength="{{ config('moderation.profile.email_code_digits') }}" @error('confirmation_code', 'profileEmailConfirmation') aria-invalid="true" aria-describedby="confirmation_code-description" @enderror required>
                            </x-form-field>
                            <x-form-field name="current_password" :label="__('moderation.profile_current_password')" id="confirmation-current-password" :error="$errors->profileEmailConfirmation->first('current_password')">
                                <input id="confirmation-current-password" name="current_password" type="password" autocomplete="current-password" maxlength="{{ config('lavbe.limits.moderator_password') }}" @error('current_password', 'profileEmailConfirmation') aria-invalid="true" aria-describedby="confirmation-current-password-description" @enderror required>
                            </x-form-field>
                            <button class="button button-primary" type="submit">{{ __('account.verification_title') }}</button>
                        </form>
                    @elseif($errors->profileEmailConfirmation->has('confirmation_code'))
                        <x-status tone="error">{{ $errors->profileEmailConfirmation->first('confirmation_code') }}</x-status>
                    @endif
                </div>
            </section>

            <section class="moderation-panel" aria-labelledby="profile-password-heading">
                <header class="moderation-panel-heading">
                    <h2 id="profile-password-heading">{{ __('moderation.profile_password') }}</h2>
                    <p>{{ __('moderation.profile_password_hint') }}</p>
                </header>
                <form class="moderation-decision-form" method="post" action="{{ route('moderation.profile.password', ['locale' => request()->route('locale')]) }}">
                    @csrf
                    <x-form-field name="current_password" :label="__('moderation.profile_current_password')" id="password-current-password" :error="$errors->profilePassword->first('current_password')">
                        <input id="password-current-password" name="current_password" type="password" autocomplete="current-password" maxlength="{{ config('lavbe.limits.moderator_password') }}" @error('current_password', 'profilePassword') aria-invalid="true" aria-describedby="password-current-password-description" @enderror required>
                    </x-form-field>
                    <x-form-field name="password" :label="__('account.password')" :error="$errors->profilePassword->first('password')">
                        <input id="password" name="password" type="password" autocomplete="new-password" minlength="{{ config('lavbe.limits.account_password_min') }}" maxlength="{{ config('lavbe.limits.account_password') }}" @error('password', 'profilePassword') aria-invalid="true" aria-describedby="password-description" @enderror required>
                    </x-form-field>
                    <x-form-field name="password_confirmation" :label="__('account.password_confirmation')" :error="$errors->profilePassword->first('password_confirmation')">
                        <input id="password_confirmation" name="password_confirmation" type="password" autocomplete="new-password" maxlength="{{ config('lavbe.limits.account_password') }}" @error('password_confirmation', 'profilePassword') aria-invalid="true" aria-describedby="password_confirmation-description" @enderror required>
                    </x-form-field>
                    <button class="button button-primary" type="submit">{{ __('account.reset_password') }}</button>
                </form>
            </section>
        </div>
    </x-moderation-shell>
@endsection
