@extends('layouts.app')

@section('title', __('moderation.reports_queue'))

@section('content')
    <x-moderation-shell :title="__('moderation.reports_queue')">
        <form method="get" class="workspace-toolbar workspace-toolbar--cases" action="{{ route('moderation.reports', ['locale' => request()->route('locale')]) }}">
            <x-form-field name="state" :label="__('moderation.state')">
                <select id="state" name="state">
                    @foreach(['pending' => 'state_review', 'resolved' => 'state_closed'] as $filter => $label)
                        <option value="{{ $filter }}" @selected($state === $filter)>{{ __('moderation.'.$label) }}</option>
                    @endforeach
                </select>
            </x-form-field>
            <x-form-field name="priority" :label="__('moderation.workspace_priority')">
                <select id="priority" name="priority">
                    <option value="">{{ __('moderation.assignment_all') }}</option>
                    @foreach(['urgent', 'legal', 'normal'] as $filter)
                        <option value="{{ $filter }}" @selected($priority === $filter)>{{ __('moderation.priority_'.$filter) }}</option>
                    @endforeach
                </select>
            </x-form-field>
            <x-moderation-assignment-filter :value="$assignment" />
            <button class="button button-secondary" type="submit">{{ __('moderation.workspace_filter') }}</button>
        </form>
        <div class="workspace-results">
            <h2>{{ __($state === 'pending' ? 'moderation.state_review' : 'moderation.state_closed') }}</h2>
            <span>{{ __('moderation.workspace_results', ['count' => $items->total()]) }}</span>
        </div>
        <div class="moderation-list">
            @forelse($items as $group)
                <article class="moderation-card">
                    <div class="moderation-card-meta">
                        <span class="moderation-pill moderation-pill--{{ $group->priority }}">{{ __('moderation.priority_'.$group->priority) }}</span>
                        <span>{{ __('moderation.report_channel_'.$group->channel) }}</span>
                        <span>{{ strtoupper($group->confession->locale) }}</span>
                        <time datetime="{{ $group->first_reported_at->toAtomString() }}">{{ $group->first_reported_at->translatedFormat('d M Y H:i') }}</time>
                        @if($state === 'pending')<span class="workspace-owner">{{ $group->staffAssignee?->name ?? __('moderation.assignment_unassigned') }}</span>@endif
                    </div>
                    <div class="moderation-card-main">
                        <div><h2>{{ $group->confession->title ?: __('moderation.untitled') }}</h2><p>{{ __('moderation.report_count') }}: {{ $group->report_count }}</p></div>
                        <a class="button button-secondary moderation-open" href="{{ route('moderation.reports.show', ['locale' => request()->route('locale'), 'groupId' => $group->id]) }}">{{ __('moderation.open_report') }} <x-icon name="arrow-left" class="icon-small" /></a>
                    </div>
                </article>
            @empty
                <div class="moderation-empty"><x-icon name="circle-check" /><p>{{ __('moderation.reports_empty') }}</p></div>
            @endforelse
        </div>
        <x-pagination :paginator="$items" />
    </x-moderation-shell>
@endsection
