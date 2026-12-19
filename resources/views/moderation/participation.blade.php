@extends('layouts.app')

@section('title', __('moderation.participation_queue'))

@section('content')
    @php
        $locale = request()->route('locale');
        $url = route('moderation.participation', ['locale' => $locale]);
        $pending = $state === 'pending';
        $heading = ($pending ? 'pending' : ($state === 'hidden' ? 'hidden' : 'visible')).'_'.$section;
    @endphp
    <x-moderation-shell :title="__('moderation.participation_queue')">
        <form method="get" class="workspace-toolbar workspace-toolbar--cases" action="{{ $url }}">
            <x-form-field name="type" :label="__('panel.type')">
                <select id="type" name="type">
                    @foreach(['comment', 'response', 'continuation'] as $option)
                        <option value="{{ $option }}" @selected($option === $type)>{{ __('panel.'.$option) }}</option>
                    @endforeach
                </select>
            </x-form-field>
            <x-form-field name="state" :label="__('moderation.state')">
                <select id="state" name="state">
                    @foreach(['pending' => 'review', 'public' => 'public', 'hidden' => 'hidden'] as $key => $label)
                        <option value="{{ $key }}" @selected($state === $key)>{{ __('moderation.state_'.$label) }}</option>
                    @endforeach
                </select>
            </x-form-field>
            @include('moderation._language')
            <button type="submit" class="button button-secondary">{{ __('moderation.workspace_filter') }}</button>
        </form>
        <section class="participation-section moderation-participation-section">
            <div class="workspace-results">
                <h2 id="{{ $heading }}">{{ __('moderation.'.$heading) }} · {{ $items->total() }}</h2>
                @if($target)<a href="{{ route('moderation.participation', ['locale' => $locale] + $context) }}">{{ __('moderation.back_to_queue') }}</a>@endif
            </div>
            @forelse($items as $item)
                @php
                    $parent = $type === 'response' ? $item->comment->confession : $item->confession;
                    $source = match ($type) { 'response' => $item->comment, 'comment' => $item->parent, default => null };
                    $revision = $pending ? $item->revisions->first() : $item->publicRevision;
                    $action = route('moderation.participation.decide', ['locale' => $locale, 'type' => $type, 'targetId' => $item->id, 'back' => $context]);
                    $reasonId = 'reason-'.$type.'-'.$item->id;
                @endphp
                <article class="participation-card" id="case-{{ $item->id }}">
                    <div class="moderation-card-meta">
                        <span class="moderation-pill">{{ $languageNames[$parent->locale] ?? $parent->locale }}</span>
                        <time datetime="{{ $item->created_at->toAtomString() }}">{{ $item->created_at->translatedFormat('d M Y H:i') }}</time>
                        @if($type === 'comment')<bdi>{{ $item->author_alias }}</bdi>@endif
                    </div>
                    <p>{{ __('moderation.public_parent') }} · <a href="{{ route('confessions.public', ['locale' => app(\App\Support\Lavbe\LocaleRegistry::class)->urlSegment($parent->locale), 'publicId' => $parent->public_id]) }}">{{ $parent->title ?: __('moderation.untitled') }}</a></p>
                    @if($source?->publicRevision)
                        <blockquote class="comment-context"><strong>{{ __('panel.comment') }}</strong><div class="confession-body">{!! nl2br(e($source->publicRevision->body)) !!}</div></blockquote>
                    @endif
                    <div class="confession-body">{!! nl2br(e($revision?->body ?? '')) !!}</div>
                    @if($state === 'hidden' && $source && $source->status !== 'public')
                        <p>{{ __('panel.parent_hidden') }}
                            <a href="{{ route('moderation.participation', ['locale' => $locale, 'type' => 'comment', 'state' => 'hidden', 'target' => $source->id]) }}">{{ __('panel.comment') }}</a>
                        </p>
                    @elseif($revision)
                        <div class="moderation-actions panel-actions">
                            @foreach($pending ? ['approve','reject'] : [$state === 'hidden' ? 'restore' : 'hide'] as $decision)
                                @php($positive = in_array($decision, ['approve', 'restore'], true))
                                @if(!$positive)<details class="workspace-inline-details"><summary>{{ __('moderation.'.$decision) }}</summary>@endif
                                <form class="moderation-decision-form" method="post" action="{{ $action }}">
                                    @csrf
                                    <input type="hidden" name="revision_id" value="{{ $revision->id }}">
                                    <input type="hidden" name="expected_lock_version" value="{{ $item->lock_version }}">
                                    <input type="hidden" name="expected_parent_lock_version" value="{{ $parent->lock_version }}">
                                    <input type="hidden" name="idempotency_key" value="{{ \App\Support\Security\IdempotencyKey::generate() }}">
                                    @if($positive)
                                        <input type="hidden" name="reason_code" value="acceptable">
                                    @else
                                        <x-form-field :label="__('moderation.reason_code')" name="reason_code" :id="$reasonId" error="">
                                            <select id="{{ $reasonId }}" name="reason_code" required>
                                                <option value="">—</option>
                                                @foreach(\App\Support\Moderation\DecisionReasons::for($decision) as $reason)
                                                    <option value="{{ $reason }}">{{ __('moderation.reason_'.$reason) }}</option>
                                                @endforeach
                                            </select>
                                        </x-form-field>
                                    @endif
                                    <button class="button {{ $positive ? 'button-primary' : 'button-secondary' }}" type="submit" name="decision" value="{{ $decision }}">{{ __('moderation.'.$decision) }}</button>
                                </form>
                                @if(!$positive)</details>@endif
                            @endforeach
                        </div>
                    @endif
                </article>
            @empty
                <x-moderation-empty compact>{{ __('moderation.workspace_empty') }}</x-moderation-empty>
            @endforelse
            <x-pagination :paginator="$items" :fragment="$heading" />
        </section>
    </x-moderation-shell>
@endsection
