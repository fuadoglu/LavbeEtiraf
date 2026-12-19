@extends('layouts.app')

@section('title', __('guest.write_too_many').' · '.config('app.name'))

@section('content')
    <section class="write-page submission-result" role="status">
        <h1>{{ __('guest.write_too_many') }}</h1>
        <a href="{{ route('home', ['locale' => $lavbeLocale['segment']]) }}"><x-icon name="arrow-left" class="icon-small" />{{ __('lavbe.feed_title') }}</a>
    </section>
@endsection
