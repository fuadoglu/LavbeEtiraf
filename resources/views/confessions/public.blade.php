@extends('layouts.app')

@php($storyTitle = $revision->title ?: (mb_substr($description, 0, (int) config('lavbe.public_title_excerpt'), 'UTF-8') ?: __('lavbe.untitled_confession')))
@section('title', $storyTitle.' · '.config('app.name'))
@if($category)
    @section('category-icon', $category['icon'])
@endif

@push('head')
    @if($storyMeasurementId ?? null)
        @include('components.public-analytics', ['pageType' => 'confession', 'measurementId' => $storyMeasurementId])
    @endif
    <x-public-search-meta :canonical="$canonical" :title="$storyTitle" :description="$description" type="article" />
    <x-story-search-meta :canonical="$canonical" :title="$storyTitle" :category="$category" :subtopic="$subtopic ?? null" :story="$confession" />
@endpush

@section('content')
    <article class="confession-detail" aria-labelledby="confession-title">
        @if(session('status'))<x-status tone="success">{{ session('status') }}</x-status>@endif
        <nav class="confession-breadcrumb" aria-label="{{ __('lavbe.breadcrumb') }}">
            <a href="{{ route('home', ['locale' => $localeRecord['segment']]) }}">{{ __('lavbe.feed_title') }}</a>
            @if($category)
                <span aria-hidden="true">›</span>
                <a href="{{ route('topic.show', ['locale' => $localeRecord['segment'], 'category' => $revision->category_key]) }}">
                    <x-icon :name="$category['icon']" class="icon-small" />
                    {{ $category['labels'][$localeRecord['code']] ?? $category['labels']['en'] }}
                </a>
                @if($subtopic ?? null)
                    <span aria-hidden="true">›</span>
                    <a href="{{ $subtopic['item'] }}">{{ $subtopic['name'] }}</a>
                @endif
            @endif
        </nav>
        <header class="page-heading confession-heading">
            <h1 id="confession-title">{{ $storyTitle }}</h1>
            <div class="confession-author-meta">
                <x-valley-mark :identity="$confession->public_id" />
                <div>
                    <bdi>{{ $revision->author_display_name ?: $confession->author_alias }}</bdi>
                    <time datetime="{{ $confession->published_at->toAtomString() }}" lang="{{ $localeRecord['code'] }}">{{ $confession->published_at->locale($localeRecord['code'])->translatedFormat('j F Y') }}</time>
                </div>
            </div>
        </header>
        <div class="confession-text">
            <x-story-prose :body="$revision->body" />
            <x-story-stats class="confession-stats" :reads="$confession->unique_read_count" :comments="$confession->public_comment_count" :supports="$confession->support_count" :show-zero="true" comments-href="#comments" />
        </div>

        @if($continuations->isNotEmpty())
            <section class="participation-section confession-continuations" aria-labelledby="continuation-heading">
                <h2 id="continuation-heading">{{ __('participation.continuation_heading') }}</h2>
                @foreach($continuations as $continuation)
                    <article class="participation-card">
                        <x-story-prose :body="$continuation->publicRevision->body" />
                        <p class="muted"><time datetime="{{ $continuation->published_at->toAtomString() }}" lang="{{ $localeRecord['code'] }}">{{ $continuation->published_at->locale($localeRecord['code'])->translatedFormat('j F Y') }}</time></p>
                    </article>
                @endforeach
                <x-pagination :paginator="$continuations" :fragment="'continuation-heading'" />
            </section>
        @endif

        @if($adSlot)
            @include('components.story-ad')
        @endif

        <div class="confession-controls" data-share-control data-nosnippet>
            <div class="confession-actions">
                <form method="post" action="{{ route('confessions.support', ['locale' => $localeRecord['segment'], 'publicId' => $confession->public_id]) }}" class="participation-action support-action"
                      data-reader-reaction="support" data-failure="{{ __('ui.request_failed') }}">
                    @csrf
                    <input type="hidden" name="action" value="{{ $hasSupported ? 'unsupport' : 'support' }}">
                    <input type="hidden" name="idempotency_key" value="{{ \App\Support\Security\IdempotencyKey::generate() }}">
                    <button class="button button-secondary" aria-describedby="story-support-count" aria-label="{{ __($hasSupported ? 'participation.unsupport' : 'participation.support') }}" aria-pressed="{{ $hasSupported ? 'true' : 'false' }}" type="submit">
                        <span class="confession-action-glyph" aria-hidden="true">
                            <x-icon name="heart" class="icon-small" />
                            <span class="support-count" aria-hidden="true" data-count="{{ number_format((int) $confession->support_count) }}"><span hidden id="story-support-count">{{ number_format((int) $confession->support_count) }}</span></span>
                        </span>
                        <span>{{ __($hasSupported ? 'participation.unsupport' : 'participation.support') }}</span>
                    </button>
                </form>
                <button class="button button-secondary" type="button" data-share-button
                    data-share-title="{{ $storyTitle }}"
                    data-share-url="{{ $canonical }}"
                    data-copied-label="{{ __('participation.share_copied') }}"
                    data-copy-hint="{{ __('participation.share_copy_hint') }}">
                    <x-icon name="share-2" class="icon-small" /><span>{{ __('participation.share_confession') }}</span>
                </button>
                <a class="button button-secondary confession-report-button" href="{{ route('reports.create', ['locale' => $localeRecord['segment'], 'type' => 'confession', 'targetPublicId' => $confession->public_id]) }}" data-dialog-open="confession-report-options-dialog"><x-icon name="triangle-alert" class="icon-small" /><span>{{ __('reports.report_action') }}</span></a>
            </div>
            <span class="muted" data-share-status role="status" aria-live="polite"></span>
            <label class="share-fallback" data-share-fallback hidden>
                <span>{{ __('participation.share_copy_hint') }}</span>
                <input type="url" readonly value="{{ $canonical }}" data-share-url-field>
            </label>
            <noscript>
                <label class="share-fallback"><span>{{ __('participation.share_copy_hint') }}</span><input type="url" readonly value="{{ $canonical }}"></label>
                <div class="report-nojs-links"><a href="{{ route('reports.create', ['locale' => $localeRecord['segment'], 'type' => 'confession', 'targetPublicId' => $confession->public_id]) }}">{{ __('reports.community_title') }}</a><a href="{{ route('reports.legal.create', ['locale' => $localeRecord['segment'], 'type' => 'confession', 'targetPublicId' => $confession->public_id]) }}">{{ __('reports.legal_title') }}</a></div>
            </noscript>
        </div>

        @if($confession->reviews_open)
            <a class="comment-jump" data-nosnippet href="#comment-body-new"><x-icon name="pen-line" class="icon-small" />{{ __('participation.comment_label') }}</a>
        @endif
        @if($recommended->isNotEmpty() || $category)
            <section class="participation-section recommended-stories" aria-labelledby="recommended-heading" data-nosnippet>
                <h2 id="recommended-heading">{{ __('participation.recommended_heading') }}</h2>
                <ul class="recommended-story-list">
                    @foreach($recommended as $recommendation)
                        <li>
                            <a class="recommended-story-link" href="{{ route('confessions.public', ['locale' => $localeRecord['segment'], 'publicId' => $recommendation->public_id]) }}">
                                <span>{{ $recommendation->publicRevision->title ?: __('lavbe.untitled_confession') }}</span>
                                <x-icon name="arrow-left" class="icon-small" />
                            </a>
                        </li>
                    @endforeach
                    @if($category && $recommended->count() < config('lavbe.recommendation_count'))
                        <li>
                            <a class="recommended-topic-link" href="{{ route('topic.show', ['locale' => $localeRecord['segment'], 'category' => $revision->category_key]) }}">
                                {{ $category['labels'][$localeRecord['code']] }}
                            </a>
                        </li>
                    @endif
                </ul>
            </section>
        @endif

        <section class="participation-section confession-comments" aria-labelledby="comments-heading" id="comments" data-nosnippet>
            <div class="confession-comments-heading">
                <h2 id="comments-heading">{{ __('participation.comments_heading') }}</h2>
            </div>
            @forelse($comments as $comment)
                @include('participation.comment-card', ['comment' => $comment, 'allowReply' => true, 'nested' => false, 'confession' => $confession, 'localeRecord' => $localeRecord, 'ownerCanParticipate' => $ownerCanParticipate, 'commentsOpen' => $confession->reviews_open, 'ownedCommentIds' => $ownedCommentIds, 'reactedCommentIds' => $reactedCommentIds])
                @if($threadRoot?->id === $comment->id && $threadReplies)
                    <div class="comment-replies" aria-label="{{ __('participation.comment_replies_count', ['count' => $comment->public_replies_count]) }}">
                        @foreach($threadReplies as $reply)
                            @include('participation.comment-card', ['comment' => $reply, 'allowReply' => false, 'nested' => true, 'confession' => $confession, 'localeRecord' => $localeRecord, 'ownerCanParticipate' => $ownerCanParticipate, 'commentsOpen' => $confession->reviews_open, 'ownedCommentIds' => $ownedCommentIds, 'reactedCommentIds' => $reactedCommentIds])
                        @endforeach
                        @if($threadReplies->hasPages())
                            <x-pagination :paginator="$threadReplies" :fragment="'comment-'.$comment->public_id" />
                        @endif
                    </div>
                @else
                    @foreach($comment->replies as $reply)
                        @include('participation.comment-card', ['comment' => $reply, 'allowReply' => false, 'nested' => true, 'confession' => $confession, 'localeRecord' => $localeRecord, 'ownerCanParticipate' => $ownerCanParticipate, 'commentsOpen' => $confession->reviews_open, 'ownedCommentIds' => $ownedCommentIds, 'reactedCommentIds' => $reactedCommentIds])
                    @endforeach
                    @if($comment->public_replies_count > $comment->replies->count())
                        <a class="comment-more-replies" href="{{ $canonical.'?'.http_build_query($pages + ['thread' => $comment->public_id]) }}#comment-{{ $comment->public_id }}">{{ __('participation.comment_replies_count', ['count' => $comment->public_replies_count]) }}</a>
                    @endif
                @endif
            @empty
                <p class="muted">{{ __('participation.comments_empty') }}</p>
            @endforelse
            @if($comments->hasPages())
                <x-pagination :paginator="$comments" :fragment="'comments-heading'" />
            @endif

            @if($confession->reviews_open)
                @if(in_array($revision->response_expectation, ['share', 'similar', 'advice'], true))
                    <p class="author-response"><strong>{{ __('guest.write_expectation') }}</strong> · {{ __('guest.write_'.$revision->response_expectation) }}</p>
                @endif
        @if(\App\Support\Automation\Engine::reviewDisclosed())
            <p class="field-description">{{ __('automation.notice') }}</p>
        @endif
                <form id="comment-composer" method="post" action="{{ route('confessions.comments.store', ['locale' => $localeRecord['segment'], 'publicId' => $confession->public_id]) }}" class="participation-form comment-composer">
                    @csrf
                    <input type="hidden" name="comment_scope" value="inline">
                    <input type="hidden" name="idempotency_key" value="{{ \App\Support\Security\IdempotencyKey::generate() }}">
                    <x-form-field :label="__('participation.comment_label')" name="body" id="comment-body-new" :error="old('comment_scope') === 'inline' ? (old('_comment_body_error') ?: $errors->first('body')) : null">
                        <textarea id="comment-body-new" name="body" data-codepoint-limit="{{ config('lavbe.limits.comment_body') }}" data-over="{{ __('notebook.excess') }}" @if(old('comment_scope') === 'inline' && (old('_comment_body_error') || $errors->has('body'))) autofocus aria-describedby="comment-body-new-description" @endif aria-invalid="{{ old('comment_scope') === 'inline' && (old('_comment_body_error') || $errors->has('body')) ? 'true' : 'false' }}" required>{{ old('comment_scope') === 'inline' ? old('body') : '' }}</textarea>
                    </x-form-field>
                    <label class="age-confirmation"><input id="remember-comment-device" type="checkbox" @checked(old('comment_scope') === 'inline' && old('remember_device')) name="remember_device" value="1"><span>{{ __('participation.remember_device') }}</span></label>
                    <button class="button button-primary" type="submit">{{ __('participation.comment_submit') }}</button>
                </form>
            @else
                <p class="muted">{{ __('participation.comments_closed') }}</p>
            @endif
        </section>

        @if($ownerCanParticipate)
            <section class="participation-section" aria-labelledby="owner-continuation-heading">
                <h2 id="owner-continuation-heading">{{ __('participation.continuation_heading') }}</h2>
                <form method="post" action="{{ route('confessions.continuations.store', ['locale' => $localeRecord['segment'], 'publicId' => $confession->public_id]) }}">
                    @csrf
                    <input type="hidden" name="idempotency_key" value="{{ \App\Support\Security\IdempotencyKey::generate() }}">
                    @php($continuationError = $errors->continuation->first('body') ?: null)
                    <x-form-field :label="__('participation.continuation_label')" name="body" id="continuation-body" :error="$continuationError"><textarea @if($continuationError) aria-describedby="continuation-body-description" @endif aria-invalid="{{ $continuationError ? 'true' : 'false' }}" id="continuation-body" name="body" data-codepoint-limit="{{ config('lavbe.limits.continuation_body') }}" data-over="{{ __('notebook.excess') }}" required>{{ $errors->hasBag('continuation') ? old('body') : '' }}</textarea></x-form-field>
                    @error('confirm_continuation', 'continuation')<p role="alert">{{ $message }}</p>@enderror
                    <label class="age-confirmation"><input id="confirm_continuation" type="checkbox" name="confirm_continuation" value="1" required><span>{{ __('participation.continuation_confirm') }}</span></label>
                    <button class="button button-primary" type="submit">{{ __('participation.comment_submit') }}</button>
                </form>
            </section>
        @endif
    </article>

    @push('dialogs')
        <x-dialog id="confession-report-options-dialog" :title="__('reports.report_action')">
            <nav class="report-choice-actions" aria-label="{{ __('reports.report_action') }}">
                <a class="button button-secondary" href="{{ route('reports.create', ['locale' => $localeRecord['segment'], 'type' => 'confession', 'targetPublicId' => $confession->public_id]) }}" @unless($hasExternalTags ?? false) data-dialog-open="confession-report-dialog" @endunless><x-icon name="message-circle" class="icon-small" />{{ __('reports.community_title') }}</a>
                <a class="button button-secondary" href="{{ route('reports.legal.create', ['locale' => $localeRecord['segment'], 'type' => 'confession', 'targetPublicId' => $confession->public_id]) }}" @unless($hasExternalTags ?? false) data-dialog-open="confession-legal-dialog" @endunless><x-icon name="triangle-alert" class="icon-small" />{{ __('reports.legal_title') }}</a>
            </nav>
        </x-dialog>
        {{-- Keep report fields on first-party pages when an external script is present. --}}
        @unless($hasExternalTags ?? false)
            <x-dialog id="confession-report-dialog" :title="__('reports.community_title')">
                <p>{{ __('reports.target_confession') }}: {{ $revision->title }}</p>
                @include('reports.form', ['channel' => 'community', 'confession' => $confession, 'targetType' => 'confession', 'targetPublicId' => $confession->public_id, 'locale' => $localeRecord['segment'], 'idempotencyKey' => \App\Support\Security\IdempotencyKey::generate()])
            </x-dialog>
            <x-dialog id="confession-legal-dialog" :title="__('reports.legal_title')">
                <p>{{ __('reports.target_confession') }}: {{ $revision->title }}</p>
                <x-status tone="warning">{{ __('reports.legal_separation') }}</x-status>
                @include('reports.form', ['channel' => 'legal', 'confession' => $confession, 'targetType' => 'confession', 'targetPublicId' => $confession->public_id, 'locale' => $localeRecord['segment'], 'idempotencyKey' => \App\Support\Security\IdempotencyKey::generate()])
            </x-dialog>
        @endunless
    @endpush
@endsection
