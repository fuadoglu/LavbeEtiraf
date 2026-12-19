@extends('layouts.app')

@section('title', __('moderation.setup_title'))

@section('content')
    <x-moderation-auth :title="__('moderation.setup_title')" :intro="__('moderation.setup_body')">
        <figure class="moderation-setup">
            <svg class="moderation-setup-qr" xmlns="http://www.w3.org/2000/svg" role="img"
                 aria-label="{{ __('moderation.setup_qr') }}" shape-rendering="crispEdges"
                 viewBox="0 0 {{ $qr['size'] }} {{ $qr['size'] }}">
                <rect width="100%" height="100%" fill="#fff"/>
                <path d="{{ $qr['path'] }}" fill="#000"/>
            </svg>
            <figcaption>{{ __('moderation.setup_private') }}</figcaption>
        </figure>
        <details class="moderation-setup-manual">
            <summary>{{ __('moderation.setup_manual') }}</summary>
            <strong>{{ __('moderation.secret') }}</strong>
            <code dir="ltr">{{ $secret }}</code>
        </details>
        <form method="post" action="{{ route('moderation.mfa.confirm', ['locale' => request()->route('locale')]) }}">
            @csrf
            <x-form-field :label="__('moderation.verify_code')" name="code"><input @if($errors->has('code')) aria-describedby="code-description" @endif aria-invalid="{{ $errors->has('code') ? 'true' : 'false' }}" id="code" type="text" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" required></x-form-field>
            <button class="button button-primary" type="submit">{{ __('moderation.confirm_setup') }}</button>
        </form>
    </x-moderation-auth>
@endsection
