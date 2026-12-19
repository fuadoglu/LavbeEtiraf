@extends('layouts.app')

@section('title', __('moderation.revision_title'))

@section('content')
    @php
        $topic = $revision->category_key ? app(\App\Support\Lavbe\LocaleRegistry::class)->category($revision->category_key) : null;
        $isAdmin = auth()->user()->moderatorGrants()->where('role', 'admin')->where('locale', '*')->where('is_active', true)->whereNull('revoked_at')->exists();
        $canReview = $confession->canReviewRevision($revision);
        $isPublicRevision = $publicRevision && $publicRevision->id === $revision->id;
        $canHide = $isPublicRevision && in_array($confession->status, ['public', 'withdrawn'], true);
        $canRestore = $isPublicRevision && $confession->status === 'hidden';
        $canDelete = $isAdmin && in_array($confession->status, ['unpublished', 'public', 'withdrawn', 'hidden'], true);
    @endphp
    <x-moderation-shell :title="__('moderation.revision_title')">
        <x-slot:back>
            <a href="{{ route('moderation.queue', ['locale' => request()->route('locale')]) }}"><x-icon name="arrow-left" class="icon-small" />{{ __('moderation.back_to_queue') }}</a>
        </x-slot:back>
        @if($canReview)
            <x-moderation-assignment :case="$confession" kind="confession" />
        @endif
        <div class="moderation-detail-grid">
            <div class="moderation-content-column">
                <dl class="moderation-facts">
                    <div><dt>{{ __('moderation.target_language') }}</dt><dd>{{ strtoupper($confession->locale) }}</dd></div>
                    <div><dt>{{ __('moderation.topic') }}</dt><dd>{{ $topic['labels'][app()->getLocale()] ?? $topic['labels']['en'] ?? '—' }}</dd></div>
                    <div><dt>{{ __('moderation.state') }}</dt><dd>{{ $revision->status === 'pending' ? __('moderation.state_review') : ($confession->status === 'public' ? __('moderation.state_public') : ($confession->status === 'hidden' ? __('moderation.state_hidden') : $confession->status)) }}</dd></div>
                </dl>
                <article class="moderation-story">
                    <div class="moderation-story-label">{{ __('moderation.revision_title') }}</div>
                    <h2>{{ $revision->title ?: __('moderation.untitled') }}</h2>
                    <p class="moderation-card-meta">{{ __('staffflow.byline') }} · <bdi>{{ $revision->author_display_name ?: $confession->author_alias }}</bdi></p>
                    <div class="confession-body">{!! nl2br(e($revision->body)) !!}</div>
                </article>
                @if($publicRevision && $publicRevision->id !== $revision->id)
                    <article class="moderation-story moderation-story--previous">
                        <div class="moderation-story-label">{{ __('moderation.previous_public') }}</div>
                        <h2>{{ $publicRevision->title ?: __('moderation.untitled') }}</h2>
                        <p class="moderation-card-meta">{{ __('staffflow.byline') }} · <bdi>{{ $publicRevision->author_display_name ?: $confession->author_alias }}</bdi></p>
                    <div class="confession-body">{!! nl2br(e($publicRevision->body)) !!}</div>
                        <a href="{{ route('moderation.show', ['locale' => request()->route('locale'), 'confessionId' => $confession->id, 'revision_id' => $publicRevision->id]) }}">{{ __('moderation.review_public_revision') }}</a>
                    </article>
                @endif
            </div>
            @if($canReview || $canHide || $canRestore)
            <section class="moderation-decision-panel" aria-labelledby="decision-heading">
                <h2 id="decision-heading">{{ __('moderation.decision') }}</h2>
                <form method="post" action="{{ route('moderation.decide', ['locale' => request()->route('locale'), 'confessionId' => $confession->id]) }}" class="moderation-decision-form">
                    @csrf
                    <input type="hidden" name="revision_id" value="{{ $revision->id }}">
                    <input type="hidden" name="expected_lock_version" value="{{ $confession->lock_version }}">
                    <input type="hidden" name="idempotency_key" value="{{ \App\Support\Security\IdempotencyKey::generate() }}">
                    <x-form-field :label="__('moderation.decision')" name="decision">
                        <select id="decision" name="decision" @if($errors->has('decision')) aria-describedby="decision-description" @endif aria-invalid="{{ $errors->has('decision') ? 'true' : 'false' }}" required>
                            @if($canReview)
                                <option value="approve" @selected(old('decision') === 'approve')>{{ __('moderation.approve') }}</option>
                                <option value="request_changes" @selected(old('decision') === 'request_changes')>{{ __('moderation.request_changes') }}</option>
                                <option value="reject" @selected(old('decision') === 'reject')>{{ __('moderation.reject') }}</option>
                            @endif
                            @if($canHide)<option value="hide" @selected(old('decision') === 'hide')>{{ __('moderation.hide') }}</option>@endif
                            @if($canRestore)<option value="restore" @selected(old('decision') === 'restore')>{{ __('moderation.restore') }}</option>@endif
                        </select>
                    </x-form-field>
                    <x-form-field :label="__('moderation.reason_code')" name="reason_code">
                        <select @if($errors->has('reason_code')) aria-describedby="reason_code-description" @endif aria-invalid="{{ $errors->has('reason_code') ? 'true' : 'false' }}" id="reason_code" name="reason_code" required>
                            @foreach(['acceptable','privacy','harassment','threat','spam','explicit','legal','other'] as $reason)
                                <option value="{{ $reason }}" @selected(old('reason_code') === $reason)>{{ __('moderation.reason_'.$reason) }}</option>
                            @endforeach
                        </select>
                    </x-form-field>
                    @if($canReview)
                        <x-form-field :label="__('moderation.author_message')" name="author_message" :hint="__('moderation.author_message_required')"><textarea aria-describedby="author_message-description" aria-invalid="{{ $errors->has('author_message') ? 'true' : 'false' }}" id="author_message" name="author_message" rows="4" maxlength="{{ config('lavbe.limits.moderation_author_message') }}">{{ old('author_message') }}</textarea></x-form-field>
                    @endif
                    <details class="workspace-inline-details" @if($errors->has('internal_note')) open @endif>
                        <summary>{{ __('moderation.internal_note') }}</summary>
                        <textarea id="internal_note" name="internal_note" aria-label="{{ __('moderation.internal_note') }}" @if($errors->has('internal_note')) aria-describedby="internal_note-description" aria-invalid="true" @endif rows="3" maxlength="{{ config('lavbe.limits.moderation_internal_note') }}">{{ old('internal_note') }}</textarea>
                        @error('internal_note')<p class="field-description" id="internal_note-description">{{ $message }}</p>@enderror
                    </details>
                    @if($canRestore)
                        <x-form-field :label="__('moderation.restore_reviewed')" name="restore_reviewed"><input id="restore_reviewed" @if($errors->has('restore_reviewed')) aria-describedby="restore_reviewed-description" aria-invalid="true" @endif type="checkbox" name="restore_reviewed" value="1" @checked(old('restore_reviewed'))></x-form-field>
                    @endif
                    @if($canReview)
                        <x-form-field :label="__('moderation.topic')" name="category_key">
                            <select id="category_key" name="category_key" @if($errors->has('category_key')) aria-describedby="category_key-description" aria-invalid="true" @endif>
                                <option value="">—</option>
                                @foreach($categories as $category)
                                    <option value="{{ $category['key'] }}" @selected(old('category_key', $revision->category_key) === $category['key'])>{{ $category['label'] }}</option>
                                @endforeach
                            </select>
                        </x-form-field>
                    @endif
                    @if($confession->status === 'unpublished' && !$confession->ever_public && $revision->status === 'pending' && count($contentLanguages) > 1)
                        <x-content-language-select :languages="$contentLanguages" :default="$confession->locale" for-approval />
                    @endif
                    @foreach(['revision_id', 'expected_lock_version', 'idempotency_key'] as $field)@error($field)<p role="alert">{{ $message }}</p>@enderror @endforeach
                    <button class="button button-primary" type="submit">{{ __('moderation.submit_decision') }}</button>
                </form>
            </section>
            @endif
            @if($canDelete)
                <details class="moderation-panel workspace-danger" @if($errors->has('confirm_terminal_delete')) open @endif>
                    <summary><x-icon name="triangle-alert" class="icon-small" />{{ __('moderation.terminal_delete') }}</summary>
                    <form method="post" action="{{ route('moderation.decide', ['locale' => request()->route('locale'), 'confessionId' => $confession->id]) }}" class="moderation-decision-form">
                        @csrf
                        <input type="hidden" name="revision_id" value="{{ $revision->id }}">
                        <input type="hidden" name="expected_lock_version" value="{{ $confession->lock_version }}">
                        <input type="hidden" name="idempotency_key" value="{{ \App\Support\Security\IdempotencyKey::generate() }}">
                        <input type="hidden" name="decision" value="terminal_delete">
                        <input type="hidden" name="reason_code" value="legal">
                        <x-form-field :label="__('moderation.confirm_terminal_delete')" name="confirm_terminal_delete">
                            <input id="confirm_terminal_delete" @if($errors->has('confirm_terminal_delete')) aria-describedby="confirm_terminal_delete-description" aria-invalid="true" @endif type="checkbox" name="confirm_terminal_delete" value="1" required>
                        </x-form-field>
                        <button class="button workspace-danger-button" type="submit">{{ __('moderation.terminal_delete') }}</button>
                    </form>
                </details>
            @endif
            @if($confession->status === 'public' && $isAdmin && $isPublicRevision)
                @php
                    $tags = app(\App\Support\Analytics\ExternalTags::class);
                    $decision = $tags->decision($confession);
                    $contentBlock = $tags->contentBlock($confession);
                    $settingsBlock = $tags->settingsBlock(\App\Models\SiteIntegrationSetting::current());
                @endphp
                <section class="moderation-panel">
                    <h2>{{ __('moderation.settings_ads') }}</h2>
                    <strong>{{ __('growth.'.$decision) }}</strong>
                    @foreach(array_filter([$contentBlock, $settingsBlock]) as $reason)
                        <p>{{ __('growth.'.$reason) }}</p>
                    @endforeach
                    <p class="field-description">{{ __('growth.consent') }}</p>
                    <form method="post" class="moderation-actions" action="{{ route('moderation.confessions.ads', ['locale' => request()->route('locale'), 'confessionId' => $confession->id]) }}">
                        @csrf
                        <input type="hidden" name="expected_visibility_version" value="{{ $confession->visibility_version }}">
                        <input type="hidden" name="expected_decision" value="{{ $decision }}">
                        @if(!$contentBlock && $decision !== 'approved')
                            <button class="button button-secondary" type="submit" name="eligible" value="1">{{ __('moderation.ads_mark_eligible') }}</button>
                        @endif
                        @if($decision !== 'rejected')
                            <button class="button button-secondary" type="submit" name="eligible" value="0">{{ __('growth.reject') }}</button>
                        @endif
                    </form>
                </section>
            @endif
        </div>
    </x-moderation-shell>
@endsection
