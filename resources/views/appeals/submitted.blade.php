@extends('layouts.app')
@section('title', __('reports.appeal_title'))
@section('content')
    <section class="write-page submission-result">
        <h1>{{ __('reports.appeal_title') }}</h1>
        <x-status tone="success">{{ __('reports.appeal_received') }}</x-status>
        <a href="{{ route('home', ['locale' => $lavbeLocale['segment']]) }}"><x-icon name="arrow-left" class="icon-small" />{{ __('lavbe.feed_title') }}</a>
    </section>
@endsection
