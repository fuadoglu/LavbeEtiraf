@extends('layouts.app')

@section('title', __('ui.preview').' · '.config('app.name'))

@section('content')
    <section class="admin-preview moderation-main" aria-labelledby="admin-title">
        <x-moderation-heading :title="__('moderation.queue_title')" icon="book-open" id="admin-title" />
        <x-status tone="warning" :title="__('ui.preview')">
            {{ __('ui.preview_hint') }}
        </x-status>
        <nav class="workspace-tabs" aria-label="{{ __('moderation.queue_title') }}">
            <a href="#confessions">{{ __('reports.target_confession') }}</a>
            <a href="#comments">{{ __('reports.target_comment') }}</a>
            <a href="#reports">{{ __('moderation.reports_queue') }}</a>
        </nav>
        <article class="moderation-panel" id="confessions">
            <div class="hstack muted"><x-icon name="book-open" /> <span>{{ __('reports.target_confession') }}</span></div>
            <h2>{{ __('ui.sample_title') }}</h2>
            <p>{{ __('ui.sample_text') }}</p>
            <div class="moderation-actions">
                <button class="button" type="button" disabled>{{ __('moderation.approve') }}</button>
                <button class="button button-secondary" type="button" disabled>{{ __('moderation.request_changes') }}</button>
                <button class="button button-secondary" type="button" data-dialog-open="preview-note">{{ __('moderation.internal_note') }}</button>
            </div>
        </article>
        <article class="moderation-panel" id="comments">
            <h2 class="hstack"><x-icon name="message-circle" />{{ __('moderation.pending_comments') }}</h2>
            <x-moderation-empty compact>{{ __('moderation.workspace_empty') }}</x-moderation-empty>
        </article>
        <article class="moderation-panel" id="reports">
            <h2 class="hstack"><x-icon name="triangle-alert" />{{ __('moderation.reports_queue') }}</h2>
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
