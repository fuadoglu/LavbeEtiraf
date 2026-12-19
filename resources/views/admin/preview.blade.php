@extends('layouts.app')

@section('title', __('ui.preview').' · '.config('app.name'))

@section('content')
    <section class="admin-preview stack" aria-labelledby="admin-title">
        <div class="page-heading">
            <h1 id="admin-title">{{ __('moderation.queue_title') }}</h1>
        </div>
        <x-status tone="warning" :title="__('ui.preview')">
            {{ __('ui.preview_hint') }}
        </x-status>
        <nav class="admin-tabs" aria-label="{{ __('moderation.queue_title') }}">
            <a href="#confessions">{{ __('reports.target_confession') }}</a>
            <a href="#comments">{{ __('reports.target_comment') }}</a>
            <a href="#reports">{{ __('moderation.reports_queue') }}</a>
        </nav>
        <article class="story-card stack" id="confessions">
            <div class="hstack muted"><x-icon name="book-open" /> <span>{{ __('reports.target_confession') }}</span></div>
            <h2 class="story-title">{{ __('ui.sample_title') }}</h2>
            <p class="story-excerpt">{{ __('ui.sample_text') }}</p>
            <div class="hstack">
                <button class="button" type="button" disabled>{{ __('moderation.approve') }}</button>
                <button class="button button-secondary" type="button" disabled>{{ __('moderation.request_changes') }}</button>
                <button class="button button-secondary" type="button" data-dialog-open="preview-note">{{ __('moderation.internal_note') }}</button>
            </div>
        </article>
        <article class="story-card stack" id="comments">
            <h2 class="story-title hstack"><x-icon name="message-circle" />{{ __('moderation.pending_comments') }}</h2>
            <x-moderation-empty compact>{{ __('moderation.workspace_empty') }}</x-moderation-empty>
        </article>
        <article class="story-card stack" id="reports">
            <h2 class="story-title hstack"><x-icon name="triangle-alert" />{{ __('moderation.reports_queue') }}</h2>
            <x-moderation-empty compact>{{ __('moderation.reports_empty') }}</x-moderation-empty>
        </article>
        <details class="component-sample">
            <summary>{{ __('ui.loading') }}</summary>
            <x-feed-skeleton :count="2" />
        </details>
        <x-form-field :label="__('lavbe.search_title')" name="preview-search" :hint="__('ui.preview_hint')">
            <input aria-describedby="preview-search-description" aria-invalid="{{ $errors->has('preview-search') ? 'true' : 'false' }}" id="preview-search" type="search" placeholder="{{ __('lavbe.search_title') }}" disabled name="preview-search">
        </x-form-field>
    </section>
@endsection

@push('dialogs')
    <x-dialog id="preview-note" :title="__('moderation.internal_note')">
        {{ __('ui.preview_hint') }}
    </x-dialog>
@endpush
