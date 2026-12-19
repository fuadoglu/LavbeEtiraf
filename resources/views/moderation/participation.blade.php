@extends('layouts.app')

@section('title', __('moderation.participation_queue'))

@section('content')
    <x-moderation-shell :title="__('moderation.participation_queue')">
        @if($allowed->count() > 1)
            <form method="get" class="workspace-toolbar workspace-toolbar--cases" action="{{ route('moderation.participation', ['locale' => request()->route('locale')]) }}">
                <input type="hidden" name="state" value="{{ $state }}">
                @include('moderation._language')
                <button type="submit" class="button button-secondary">{{ __('moderation.workspace_filter') }}</button>
            </form>
        @endif
        <nav class="moderation-filter" aria-label="{{ __('moderation.state') }}">
            @foreach(['public' => 'state_public', 'hidden' => 'state_hidden'] as $filter => $label)
                <a href="{{ route('moderation.participation', ['locale' => request()->route('locale'), 'state' => $filter, 'language' => $selected ?: null]) }}" @if($state === $filter) aria-current="page" @endif>{{ __('moderation.'.$label) }}</a>
            @endforeach
        </nav>
        <nav class="moderation-filter" aria-label="{{ __('moderation.participation_queue') }}">
            @foreach(['pending_comments', 'pending_author_responses', 'pending_continuations', 'visible_comments', 'visible_author_responses', 'visible_continuations'] as $section)
                <a href="#{{ $section }}">{{ __('moderation.'.($state === 'hidden' && str_starts_with($section, 'visible_') ? str_replace('visible_', 'hidden_', $section) : $section)) }}</a>
            @endforeach
        </nav>

        @foreach([
            'pending_comments' => ['items' => $comments, 'type' => 'comment', 'public' => false],
            'pending_author_responses' => ['items' => $responses, 'type' => 'response', 'public' => false],
            'pending_continuations' => ['items' => $continuations, 'type' => 'continuation', 'public' => false],
        ] as $heading => $set)
            <section class="participation-section moderation-participation-section">
                <h2 id="{{ $heading }}">{{ __('moderation.'.($state === 'hidden' && str_starts_with($heading, 'visible_') ? str_replace('visible_', 'hidden_', $heading) : $heading)) }}</h2>
                @forelse($set['items'] as $item)
                    @php
                        $parent = $item instanceof \App\Models\CommentResponse ? $item->comment->confession : $item->confession;
                        $revision = $item->revisions->first();
                        $targetId = $item->id;
                        $reasonId = 'reason-'.$heading.'-'.$targetId;
                    @endphp
                    <article class="participation-card">
                        <p>{{ __('moderation.public_parent') }}: <a href="{{ route('confessions.public', ['locale' => app(\App\Support\Lavbe\LocaleRegistry::class)->urlSegment($parent->locale), 'publicId' => $parent->public_id]) }}">{{ $parent->title ?: __('moderation.untitled') }}</a></p>
                        @if($item instanceof \App\Models\ConfessionComment && $item->parent?->publicRevision)
                            <blockquote class="comment-context"><strong>{{ __('participation.comment_reply') }}</strong><div class="confession-body">{!! nl2br(e($item->parent->publicRevision->body)) !!}</div></blockquote>
                        @endif
                        @if($item instanceof \App\Models\ConfessionComment)<p>{{ $item->author_alias }}</p>@endif
                        <div class="confession-body">{!! nl2br(e($revision?->body ?? '')) !!}</div>
                        @if($revision)
                            <form class="moderation-decision-form" method="post" action="{{ route('moderation.participation.decide', ['locale' => request()->route('locale'), 'type' => $set['type'], 'targetId' => $targetId]) }}">
                                @csrf
                                <input type="hidden" name="revision_id" value="{{ $revision->id }}">
                                <input type="hidden" name="expected_lock_version" value="{{ $item->lock_version }}">
                                <input type="hidden" name="expected_parent_lock_version" value="{{ $parent->lock_version }}">
                                <x-form-field :label="__('moderation.reason_code')" name="reason_code" :id="$reasonId" error="">
                                    <select id="{{ $reasonId }}" name="reason_code" required>
                                        @foreach(['acceptable', 'privacy', 'harassment', 'threat', 'spam', 'explicit', 'legal', 'other'] as $reason)
                                            <option value="{{ $reason }}">{{ __('moderation.reason_'.$reason) }}</option>
                                        @endforeach
                                    </select>
                                </x-form-field>
                                <input type="hidden" name="idempotency_key" value="{{ \App\Support\Security\IdempotencyKey::generate() }}">
                                <div class="moderation-actions moderation-decision-actions">
                                    <button class="button button-primary" type="submit" name="decision" value="approve">{{ __('moderation.approve') }}</button>
                                    <button class="button button-secondary" type="submit" name="decision" value="reject">{{ __('moderation.reject') }}</button>
                                </div>
                            </form>
                        @endif
                    </article>
                @empty
                    <x-moderation-empty compact>{{ __('moderation.workspace_empty') }}</x-moderation-empty>
                @endforelse
                <x-pagination :paginator="$set['items']" :fragment="$heading" />
            </section>
        @endforeach

        @foreach([
            'visible_comments' => ['items' => $visibleComments, 'type' => 'comment'],
            'visible_author_responses' => ['items' => $visibleResponses, 'type' => 'response'],
            'visible_continuations' => ['items' => $visibleContinuations, 'type' => 'continuation'],
        ] as $heading => $set)
            <section class="participation-section moderation-participation-section">
                <h2 id="{{ $heading }}">{{ __('moderation.'.($state === 'hidden' && str_starts_with($heading, 'visible_') ? str_replace('visible_', 'hidden_', $heading) : $heading)) }}</h2>
                @forelse($set['items'] as $item)
                    @php
                        $parent = $item instanceof \App\Models\CommentResponse ? $item->comment->confession : $item->confession;
                        $targetId = $item->id;
                        $reasonId = 'reason-'.$heading.'-'.$targetId;
                    @endphp
                    <article class="participation-card">
                        <p>{{ __('moderation.public_parent') }}: <a href="{{ route('confessions.public', ['locale' => app(\App\Support\Lavbe\LocaleRegistry::class)->urlSegment($parent->locale), 'publicId' => $parent->public_id]) }}">{{ $parent->title ?: __('moderation.untitled') }}</a></p>
                        @if($item instanceof \App\Models\ConfessionComment && $item->parent?->publicRevision)
                            <blockquote class="comment-context"><strong>{{ __('participation.comment_reply') }}</strong><div class="confession-body">{!! nl2br(e($item->parent->publicRevision->body)) !!}</div></blockquote>
                        @endif
                        <div class="confession-body">{!! nl2br(e($item->publicRevision->body)) !!}</div>
                        <form class="moderation-decision-form" method="post" action="{{ route('moderation.participation.decide', ['locale' => request()->route('locale'), 'type' => $set['type'], 'targetId' => $targetId]) }}">
                            @csrf
                            <input type="hidden" name="revision_id" value="{{ $item->public_revision_id }}">
                            <input type="hidden" name="expected_lock_version" value="{{ $item->lock_version }}">
                            <input type="hidden" name="expected_parent_lock_version" value="{{ $parent->lock_version }}">
                            <x-form-field :label="__('moderation.reason_code')" name="reason_code" :id="$reasonId" error="">
                                <select id="{{ $reasonId }}" name="reason_code" required>
                                    @foreach(['privacy', 'acceptable', 'harassment', 'threat', 'spam', 'explicit', 'legal', 'other'] as $reason)
                                        <option value="{{ $reason }}">{{ __('moderation.reason_'.$reason) }}</option>
                                    @endforeach
                                </select>
                            </x-form-field>
                            <input type="hidden" name="idempotency_key" value="{{ \App\Support\Security\IdempotencyKey::generate() }}">
                            <div class="moderation-actions">
                                <button class="button button-secondary" type="submit" name="decision" value="{{ $state === 'hidden' ? 'restore' : 'hide' }}">{{ __($state === 'hidden' ? 'moderation.restore' : 'moderation.hide_content') }}</button>
                            </div>
                        </form>
                    </article>
                @empty
                    <x-moderation-empty compact>{{ __('moderation.workspace_empty') }}</x-moderation-empty>
                @endforelse
                <x-pagination :paginator="$set['items']" :fragment="$heading" />
            </section>
        @endforeach
    </x-moderation-shell>
@endsection
