@php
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
@endphp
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
