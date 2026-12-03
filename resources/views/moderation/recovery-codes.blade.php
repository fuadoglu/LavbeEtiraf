@extends('layouts.app')

@section('title', __('moderation.recovery_title'))

@section('content')
    <x-moderation-auth :title="__('moderation.recovery_title')" :intro="__('moderation.recovery_body')">
        <ul>@foreach($codes as $code)<li><code dir="ltr">{{ $code }}</code></li>@endforeach</ul>
        <a class="button button-primary" href="{{ route('moderation.queue', ['locale' => request()->route('locale')]) }}">{{ __('moderation.queue_title') }}</a>
    </x-moderation-auth>
@endsection
