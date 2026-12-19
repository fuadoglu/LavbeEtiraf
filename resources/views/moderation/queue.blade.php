@extends('layouts.app')

@section('title', __('moderation.queue_title'))

@section('content')
    @php
        $locale = request()->route('locale');
        $catalogue = app(\App\Support\Lavbe\Subtopics::class);
        $measures = [
            ['review', 'state_review', 'book-open', 'moderation.queue', ['state' => 'review']],
            ['urgent', 'workspace_urgent', 'triangle-alert', 'moderation.reports', ['priority' => 'urgent']],
            ['reports', 'reports_queue', 'message-circle', 'moderation.reports', []],
            ['appeals', 'appeals_queue', 'route', 'moderation.appeals', []],
            ['comments', 'pending_comments', 'message-circle', 'moderation.participation', []],
            ['author_responses', 'pending_author_responses', 'pen-line', 'moderation.participation', ['type' => 'response']],
            ['continuations', 'pending_continuations', 'feather', 'moderation.participation', ['type' => 'continuation']],
        ];
        if ($isAdmin) {
            $measures[] = ['ads', 'ads_review_required', 'layers', 'moderation.queue', ['state' => 'ads']];
        }
        $filters = [
            'language' => $selected ?: null,
            'assignment' => $filter->value !== 'all' ? $filter->value : null,
        ];
        $states = ['review' => 'state_review', 'public' => 'state_public', 'hidden' => 'state_hidden', 'withdrawn' => 'state_withdrawn', 'closed' => 'state_closed']
            + ($isAdmin ? ['ads' => 'ads_review_required'] : []);
    @endphp
    <x-moderation-shell :title="__('moderation.queue_title')">
        <x-slot:actions>
            <a class="button button-secondary" href="{{ route('moderation.bulk.create', ['locale' => $locale]) }}"><x-icon name="layers" class="icon-small" />{{ __('moderation.bulk_action') }}</a>
            <a class="button button-primary" href="{{ route('moderation.confessions.create', ['locale' => $locale]) }}"><x-icon name="pen-line" class="icon-small" />{{ __('navigation.write') }}</a>
        </x-slot:actions>

        <div class="panel-overview">
            <details @class(['panel-summary', 'review-has-alerts' => $stalled || $aiCases->contains('state', 'urgent')])>
                <summary><x-icon name="layers" class="icon-small" />{{ __('panel.all') }} · {{ array_sum($counts) - $counts['urgent'] }} <x-icon name="chevron-down" class="icon-small" /></summary>
                <div class="workspace-results">
                    <h2>{{ $languageNames[$selected] ?? __('moderation.all_languages') }}</h2>
                    @if($filter->value !== 'all')<span>{{ __('staffflow.assigned', ['assignment' => $filter->options[$filter->value]]) }}</span>@endif
                </div>
                <nav class="workspace-metrics" aria-label="{{ __('moderation.workspace_review') }}">
                    @foreach($measures as [$key, $label, $icon, $route, $params])
                        @php
                            $metricContext = $route === 'moderation.participation' || $key === 'ads' ? ['language' => $selected ?: null] : $filters;
                            $link = route($route, ['locale' => $locale] + $params + $metricContext).($route === 'moderation.participation' ? '#pending_'.$key : '');
                        @endphp
                        <a href="{{ $link }}" @class(['workspace-metric', 'workspace-metric--urgent' => $key === 'urgent' && $counts[$key] > 0])>
                            <span class="workspace-metric-icon"><x-icon :name="$icon" /></span>
                            <strong>{{ $counts[$key] }}</strong>
                            <span class="workspace-metric-label">{{ __('moderation.'.$label) }}</span>
                            @if($metrics[$key]->oldest)
                                @php($oldest = \Illuminate\Support\Carbon::parse($metrics[$key]->oldest))
                                <time class="workspace-metric-label" datetime="{{ $oldest->toAtomString() }}">{{ __('staffflow.oldest') }} · {{ $oldest->translatedFormat('d M Y H:i') }}</time>
                            @endif
                        </a>
                    @endforeach
                </nav>
                @if($aiCases->isNotEmpty() || $stalled)
                    <div class="review-alerts">
                        <strong>{{ __('automation.review') }}</strong>
                        @foreach($aiCases as $case)
                            <a @class(['review-priority' => $case['state'] === 'urgent'])
                               href="{{ route('moderation.automation', ['locale' => $locale, 'section' => 'review', 'language' => $case['language'], 'kind' => $case['kind'], 'state' => $case['state']]) }}">
                                {{ __('automation.'.$case['state']) }} · {{ $languageNames[$case['language']] }} · {{ __('automation.'.$case['kind']) }}
                                <strong>{{ $case['count'] }}</strong>
                            </a>
                        @endforeach
                        @if($stalled)
                            <a class="review-priority" href="{{ route('moderation.automation', ['locale' => $locale, 'section' => 'settings']) }}">
                                {{ __('automation.activity') }} · {{ __('panel.stalled') }} <strong>{{ $stalled }}</strong>
                            </a>
                        @endif
                    </div>
                @endif
            </details>
            @if($urgentId)
                <a class="panel-urgent" href="{{ route('moderation.reports.show', ['locale' => $locale, 'groupId' => $urgentId, 'back' => ['priority' => 'urgent'] + $filters]) }}">
                    <x-icon name="triangle-alert" class="icon-small" />{{ __('panel.urgent') }} · {{ $counts['urgent'] }}
                </a>
            @endif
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
                <x-moderation-case class="workspace-queue-row" :title="$item->title ?: __('moderation.untitled')">
                    <x-slot:meta>
                        <span class="moderation-pill">{{ $languageNames[$item->locale] ?? $item->locale }}</span>
                        <span>{{ $topics[$item->category_key] ?? '—' }}@if($item->category_key && $item->subtopic_key) · {{ $catalogue->label($item->category_key, $item->subtopic_key, app()->getLocale()) }}@endif</span>
                        <time datetime="{{ $item->created_at }}">{{ \Illuminate\Support\Carbon::parse($item->created_at)->translatedFormat('d M Y') }}</time>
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
                <x-moderation-empty>{{ __('moderation.workspace_empty') }}</x-moderation-empty>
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
