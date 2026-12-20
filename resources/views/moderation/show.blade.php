@extends('layouts.app')

@section('title', __('moderation.revision_title'))

@section('content')
    @php
        $topic = $revision->category_key ? app(\App\Support\Lavbe\LocaleRegistry::class)->category($revision->category_key) : null;
        $isAdmin = auth()->user()->moderatorGrants()->where('role', 'admin')->where('locale', '*')->where('is_active', true)->whereNull('revoked_at')->exists();
        $canReview = $confession->canReviewRevision($revision);
        $isPublicRevision = $publicRevision && $publicRevision->id === $revision->id;
        $catalogue = app(\App\Support\Lavbe\Subtopics::class);
        $assignment = $publicRevision && $confession->status === 'public' && $confession->origin !== 'ai'
            ? $catalogue->assignment($confession) : null;
        $childKey = $isPublicRevision && $assignment ? $assignment['key'] : $revision->subtopic_key;
        $canChooseChild = $canReview && $confession->origin !== 'ai';
        $canHide = $isPublicRevision && in_array($confession->status, ['public', 'withdrawn'], true);
        $canRestore = $isPublicRevision && $confession->status === 'hidden';
        $declining = $canReview && in_array(old('decision'), ['request_changes', 'reject'], true);
        $note = is_string(old('internal_note')) ? old('internal_note') : '';
        $state = $isPublicRevision ? $confession->status : $revision->status;
        $action = $canReview ? 'approve' : ($canHide ? 'hide' : 'restore');
        $canDelete = $isAdmin && in_array($confession->status, ['unpublished', 'public', 'withdrawn', 'hidden'], true);
        $published = ($back['state'] ?? null) === 'public';
        $queueTitle = __($published ? 'moderation.published_title' : 'moderation.queue_title');
    @endphp
    <x-moderation-shell :title="__('moderation.revision_title')" :published="$published">
        <x-slot:back :href="route('moderation.queue', ['locale' => request()->route('locale')] + $back).(isset($back['position']) ? '#row-'.$back['position'] : '')">{{ $published ? $queueTitle : __('moderation.back_to_queue') }}</x-slot:back>
        @if($canReview)
            <x-moderation-assignment :case="$confession" kind="confession" />
        @endif
        @if($relatedCases->count() > 1)
            <div class="review-context">
                <nav class="review-neighbours" aria-label="{{ $queueTitle }}">
                    <strong>{{ $queueTitle }}</strong>
                    @foreach($relatedCases as $index => $neighbour)
                        <a href="{{ route('moderation.show', ['locale' => request()->route('locale'), 'confessionId' => $neighbour->id, 'revision_id' => $neighbour->revision_id, 'back' => ['position' => $index + 1] + $back]) }}"
                           @if($neighbour->id === $confession->id) aria-current="page" @endif>
                            <small>{{ $index + 1 }} · {{ strtoupper($neighbour->locale) }}</small>
                            <bdi>{{ $neighbour->title ?: __('moderation.untitled') }}</bdi>
                        </a>
                    @endforeach
                </nav>
        @endif
        <div class="moderation-detail-grid">
            <div class="moderation-content-column">
                <dl class="moderation-facts">
                    <div><dt>{{ __('moderation.target_language') }}</dt><dd>{{ strtoupper($confession->locale) }}</dd></div>
                    <div><dt>{{ __('moderation.topic') }}</dt><dd>{{ $topic['labels'][app()->getLocale()] ?? $topic['labels']['en'] ?? '—' }}</dd></div>
                    @if($topic && $childKey)
                        <div><dt>{{ __('topics.label') }}@unless($isPublicRevision && $assignment) · {{ __('topics.author_choice') }}@endunless</dt><dd>{{ $catalogue->label($revision->category_key, $childKey, app()->getLocale()) }}</dd></div>
                    @endif
                    <div><dt>{{ __('moderation.state') }}</dt><dd>{{ __('state.'.$state) }}</dd></div>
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
                        @if($publicRevision->category_key)
                            <p class="moderation-card-meta">
                                {{ $categories->firstWhere('key', $publicRevision->category_key)['label'] ?? '—' }}
                                @if(!empty($assignment['key'])) · {{ $catalogue->label($publicRevision->category_key, $assignment['key'], app()->getLocale()) }} @endif
                            </p>
                        @endif
                        <h2>{{ $publicRevision->title ?: __('moderation.untitled') }}</h2>
                        <p class="moderation-card-meta">{{ __('staffflow.byline') }} · <bdi>{{ $publicRevision->author_display_name ?: $confession->author_alias }}</bdi></p>
                    <div class="confession-body">{!! nl2br(e($publicRevision->body)) !!}</div>
                        <a href="{{ route('moderation.show', ['locale' => request()->route('locale'), 'confessionId' => $confession->id, 'revision_id' => $publicRevision->id, 'back' => $back]) }}">{{ __('moderation.review_public_revision') }}</a>
                    </article>
                @endif
            </div>
            @if($canReview || $canHide || $canRestore)
            <section class="moderation-decision-panel" aria-labelledby="decision-heading">
                <h2 id="decision-heading">{{ __('moderation.decision') }}</h2>
                <form method="post" action="{{ route('moderation.decide', ['locale' => request()->route('locale'), 'confessionId' => $confession->id, 'back' => $back]) }}" class="moderation-decision-form" @if($canChooseChild) data-topic-picker @endif>
                    @csrf
                    <input type="hidden" name="revision_id" value="{{ $revision->id }}">
                    <input type="hidden" name="expected_lock_version" value="{{ $confession->lock_version }}">
                    <input type="hidden" name="idempotency_key" value="{{ \App\Support\Security\IdempotencyKey::generate() }}">
                    <input type="hidden" name="decision" value="{{ $action }}">
                    @if($canHide)
                        @include('moderation._decision-reason', ['reasonDecision' => 'hide'])
                    @else
                        <input type="hidden" name="reason_code" value="acceptable">
                    @endif
                    <details class="workspace-inline-details" @if(!$declining && $errors->has('internal_note')) open @endif>
                        <summary>{{ __('moderation.internal_note') }}</summary>
                        <textarea id="internal_note" name="internal_note" aria-label="{{ __('moderation.internal_note') }}" @if(!$declining && $errors->has('internal_note')) aria-describedby="internal_note-description" aria-invalid="true" @endif rows="3" maxlength="{{ config('lavbe.limits.moderation_internal_note') }}">{{ $declining ? '' : $note }}</textarea>
                        @if(!$declining)@error('internal_note')<p class="field-description" id="internal_note-description">{{ $message }}</p>@enderror @endif
                    </details>
                    @if($canRestore)
                        <x-form-field :label="__('moderation.restore_reviewed')" name="restore_reviewed"><input id="restore_reviewed" @if($errors->has('restore_reviewed')) aria-describedby="restore_reviewed-description" aria-invalid="true" @endif type="checkbox" name="restore_reviewed" value="1" required @checked(old('restore_reviewed'))></x-form-field>
                    @endif
                    @if($canReview)
                        <x-form-field :label="__('moderation.topic')" name="category_key">
                            <select id="category_key" name="category_key" data-topic-parent @if($errors->has('category_key')) aria-describedby="category_key-description" aria-invalid="true" @endif>
                                <option value="">—</option>
                                @foreach($categories as $category)
                                    <option value="{{ $category['key'] }}" @selected(old('category_key', $revision->category_key) === $category['key'])>{{ $category['label'] }}</option>
                                @endforeach
                            </select>
                        </x-form-field>
                        @if($canChooseChild)
                            <x-form-field :label="__('topics.label')" name="subtopic_key">
                                <select id="subtopic_key" name="subtopic_key" data-topic-child data-choose-parent="{{ __('topics.choose_parent') }}"
                                        @if($errors->has('subtopic_key')) aria-describedby="subtopic_key-description" aria-invalid="true" @endif>
                                    <option value="">{{ __('topics.automatic') }}</option>
                                    <x-subtopic-options :topics="$categories->pluck('label', 'key')" :category="old('category_key', $revision->category_key)"
                                        :subtopic="old('subtopic_key', $revision->subtopic_key)" allow-none />
                                </select>
                            </x-form-field>
                        @endif
                    @endif
                    @if($confession->status === 'unpublished' && !$confession->ever_public && $revision->status === 'pending' && count($contentLanguages) > 1)
                        <x-content-language-select :languages="$contentLanguages" :default="$confession->locale" for-approval />
                    @endif
                    @foreach(['revision_id', 'expected_lock_version', 'idempotency_key'] as $field)@error($field)<p role="alert">{{ $message }}</p>@enderror @endforeach
                    <button class="button button-primary" type="submit">{{ __('moderation.'.$action) }}</button>
                    @if($canReview)
                        <button class="button button-secondary" name="next" value="1" type="submit">{{ __('panel.next') }}</button>
                    @endif
                </form>
                @if($canReview)
                    <details class="workspace-inline-details panel-reject" @if($declining || $errors->hasAny(['author_message', 'reason_code'])) open @endif>
                        <summary>{{ __('moderation.request_changes') }} / {{ __('moderation.reject') }}</summary>
                        <form method="post" class="moderation-decision-form" action="{{ route('moderation.decide', ['locale' => request()->route('locale'), 'confessionId' => $confession->id, 'back' => $back]) }}">
                            @csrf
                            <input type="hidden" name="revision_id" value="{{ $revision->id }}">
                            <input type="hidden" name="expected_lock_version" value="{{ $confession->lock_version }}">
                            <input type="hidden" name="idempotency_key" value="{{ \App\Support\Security\IdempotencyKey::generate() }}">
                            @include('moderation._decision-reason', ['reasonDecision' => 'reject'])
                            <x-form-field :label="__('moderation.author_message')" name="author_message" :hint="__('moderation.author_message_required')">
                                <textarea required aria-describedby="author_message-description" aria-invalid="{{ $errors->has('author_message') ? 'true' : 'false' }}" id="author_message" name="author_message" rows="4" maxlength="{{ config('lavbe.limits.moderation_author_message') }}">{{ is_string(old('author_message')) ? old('author_message') : '' }}</textarea>
                            </x-form-field>
                            <x-form-field :label="__('moderation.internal_note')" id="decline-note" name="internal_note" :error="$declining ? $errors->first('internal_note') : ''">
                                <textarea name="internal_note" id="decline-note" @if($declining && $errors->has('internal_note')) aria-describedby="decline-note-description" aria-invalid="true" @endif rows="2" maxlength="{{ config('lavbe.limits.moderation_internal_note') }}">{{ $declining ? $note : '' }}</textarea>
                            </x-form-field>
                            @foreach(['request_changes', 'reject'] as $option)
                                <button class="button button-secondary" name="decision" value="{{ $option }}" type="submit">{{ __('moderation.'.$option) }}</button>
                            @endforeach
                        </form>
                    </details>
                @endif
            </section>
            @endif
            @if($isPublicRevision && $assignment && $topic)
                @include('moderation._subtopic')
            @endif
            @if($canDelete)
                <details class="moderation-panel workspace-danger" @if($errors->has('confirm_terminal_delete')) open @endif>
                    <summary><x-icon name="triangle-alert" class="icon-small" />{{ __('moderation.terminal_delete') }}</summary>
                    <form method="post" action="{{ route('moderation.decide', ['locale' => request()->route('locale'), 'confessionId' => $confession->id, 'back' => $back]) }}" class="moderation-decision-form">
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
                    $adSettings = \App\Models\SiteIntegrationSetting::current();
                    $settingsBlock = $tags->settingsBlock($adSettings);
                    $feedReview = $tags->feedReviewAllowed($confession, $adSettings);
                @endphp
                <section class="moderation-panel">
                    <h2>{{ __('moderation.settings_ads') }}</h2>
                    <strong>{{ __('growth.'.$decision) }}</strong>
                    @foreach(array_filter([$contentBlock, $settingsBlock]) as $reason)
                        <p>{{ __('growth.'.$reason) }}</p>
                    @endforeach
                    <p class="field-description">{{ __('growth.consent') }}</p>
                    @if($feedReview && $contentBlock)<p class="field-description">{{ __('placements.feed_only') }}</p>@endif
                    <form method="post" class="moderation-actions" action="{{ route('moderation.confessions.ads', ['locale' => request()->route('locale'), 'confessionId' => $confession->id]) }}">
                        @csrf
                        <input type="hidden" name="expected_visibility_version" value="{{ $confession->visibility_version }}">
                        <input type="hidden" name="expected_decision" value="{{ $decision }}">
                        @if((!$contentBlock || $feedReview) && $decision !== 'approved')
                            <button class="button button-secondary" type="submit" name="eligible" value="1">{{ __('moderation.ads_mark_eligible') }}</button>
                        @endif
                        @if($decision !== 'rejected')
                            <button class="button button-secondary" type="submit" name="eligible" value="0">{{ __('growth.reject') }}</button>
                        @endif
                    </form>
                </section>
            @endif
        </div>
        @if($relatedCases->count() > 1)
            </div>
        @endif
    </x-moderation-shell>
@endsection
