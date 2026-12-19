@extends('layouts.app')

@php
    $published = $selectedState === 'public';
    $queueTitle = __($published ? 'moderation.published_title' : 'moderation.queue_title');
@endphp

@section('title', $queueTitle)

@section('content')
    @php
        $locale = request()->route('locale');
        $catalogue = app(\App\Support\Lavbe\Subtopics::class);
        $registry = app(\App\Support\Lavbe\LocaleRegistry::class);
        $states = ['review' => 'state_review', 'public' => 'state_public', 'hidden' => 'state_hidden', 'withdrawn' => 'state_withdrawn', 'closed' => 'state_closed']
            + ($isAdmin ? ['ads' => 'ads_review_required'] : []);
    @endphp
    <x-moderation-shell :title="$queueTitle" :published="$published">
        <x-slot:actions>
            <a class="button button-secondary" href="{{ route('moderation.bulk.create', ['locale' => $locale]) }}"><x-icon name="layers" class="icon-small" />{{ __('moderation.bulk_action') }}</a>
            <a class="button button-primary" href="{{ route('moderation.confessions.create', ['locale' => $locale]) }}"><x-icon name="pen-line" class="icon-small" />{{ __('navigation.write') }}</a>
        </x-slot:actions>

        <div class="panel-overview">
            @unless($published)
                @include('moderation._queue-overview')
            @endunless
            <details class="workspace-queue-filters panel-summary">
                <summary><x-icon name="list-filter" class="icon-small" />{{ __('moderation.workspace_filters') }} <x-icon name="chevron-down" class="icon-small" /></summary>
                <x-moderation-filters data-topic-picker class="workspace-toolbar--queue workspace-toolbar--wide" method="post" :action="route('moderation.queue.search', ['locale' => $locale])">
                    <x-form-field :label="__('moderation.search_moderation')" name="q">
                        <input id="q" name="q" type="search" value="{{ $search }}" maxlength="{{ config('lavbe.limits.confession_title') }}">
                    </x-form-field>
                    @include('moderation._language')
                    <x-form-field name="topic" :label="__('moderation.topic')">
                        <select id="topic" name="topic" data-topic-parent>
                            <option value="">—</option>
                            @foreach($topics as $id => $name)
                                <option value="{{ $id }}" @selected($topic === $id)>{{ $name }}</option>
                            @endforeach
                        </select>
                    </x-form-field>
                    <x-form-field name="subtopic" :label="__('topics.label')">
                        <select id="subtopic" name="subtopic" data-topic-child data-choose-parent="{{ __('topics.choose_parent') }}">
                            <option value="">{{ __('topics.all') }}</option>
                            <x-subtopic-options :topics="$topics" :category="$topic" :subtopic="$subtopic" />
                        </select>
                    </x-form-field>
                    <x-form-field name="state" :label="__('moderation.state')">
                        <select id="state" name="state">
                            @foreach($states as $state => $label)
                                <option value="{{ $state }}" @selected($selectedState === $state)>{{ __('moderation.'.$label) }}</option>
                            @endforeach
                        </select>
                    </x-form-field>
                    <x-moderation-assignment-filter :filter="$filter" />
                </x-moderation-filters>
            </details>
        </div>

        <x-moderation-results :paginator="$items">
            {{ __('moderation.'.$states[$selectedState]) }}
            @if($selected) · {{ $languageNames[$selected] }} @endif
            @if($topic) · {{ $topics[$topic] }} @endif
            @if($subtopic) · {{ $catalogue->label($topic, $subtopic, app()->getLocale()) }} @endif
            @if($filter->value !== 'all') · {{ $filter->options[$filter->value] }} @endif
            @if($search !== '') · <bdi>{{ $search }}</bdi> @endif
        </x-moderation-results>
        <div class="moderation-list">
            @forelse($items as $item)
                @php
                    $listedAt = \Illuminate\Support\Carbon::parse($item->listed_at);
                    $storyTitle = $item->title ?: __('moderation.untitled');
                @endphp
                <x-moderation-case class="workspace-queue-row">
                    <x-slot:title>
                        @if($published)
                            <a href="{{ route('confessions.public', ['locale' => $registry->urlSegment($item->locale), 'publicId' => $item->public_id]) }}"
                               aria-label="{{ __('guest.read_published') }} · {{ $storyTitle }}"><bdi>{{ $storyTitle }}</bdi></a>
                        @else
                            {{ $storyTitle }}
                        @endif
                    </x-slot:title>
                    <x-slot:meta>
                        <span class="moderation-pill">{{ $languageNames[$item->locale] ?? $item->locale }}</span>
                        <span>{{ $topics[$item->category_key] ?? '—' }}@if($item->category_key && $item->subtopic_key) · {{ $catalogue->label($item->category_key, $item->subtopic_key, app()->getLocale()) }}@endif</span>
                        <time datetime="{{ $listedAt->toAtomString() }}">{{ $listedAt->translatedFormat($published ? 'd M Y H:i' : 'd M Y') }}</time>
                        @if($selectedState === 'review')
                            <span class="workspace-owner"><x-icon name="user-round" class="icon-small" />{{ $item->staff_assignee_name ?? __('moderation.assignment_unassigned') }}</span>
                        @endif
                    </x-slot:meta>
                    <x-slot:action>
                        <a class="button button-secondary moderation-open" id="row-{{ $loop->iteration }}" @if($focusRow === $loop->iteration) data-queue-focus autofocus @endif href="{{ route('moderation.show', ['locale' => $locale, 'confessionId' => $item->id, 'revision_id' => $item->revision_id, 'back' => ['position' => $loop->iteration] + $context]) }}">
                            {{ __('moderation.open_review') }} <x-icon name="arrow-left" class="icon-small" />
                        </a>
                    </x-slot:action>
                </x-moderation-case>
            @empty
                <x-moderation-empty>{{ __($published ? 'lavbe.search_empty' : 'moderation.workspace_empty') }}</x-moderation-empty>
            @endforelse
        </div>
        @if(request()->routeIs('moderation.queue.search'))
            <x-pagination :paginator="$items" method="post" :action="route('moderation.queue.search', ['locale' => $locale])"
                :fields="['q' => $search, 'topic' => $topic, 'subtopic' => $subtopic ?: null, 'state' => $selectedState, 'language' => $selected ?: null, 'assignment' => $filter->value]" />
        @else
            <x-pagination :paginator="$items" />
        @endif
    </x-moderation-shell>
@endsection
