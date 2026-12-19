@extends('layouts.app')

@section('title', __('moderation.reports_queue'))

@section('content')
    <x-moderation-shell :title="__('moderation.reports_queue')">
        <form method="get" class="workspace-toolbar workspace-toolbar--cases" action="{{ route('moderation.reports', ['locale' => request()->route('locale')]) }}">
            <x-form-field name="state" :label="__('moderation.state')">
                <select id="state" name="state">
                    @foreach(['pending' => 'state_review', 'resolved' => 'state_closed'] as $key => $label)
                        <option value="{{ $key }}" @selected($state === $key)>{{ __('moderation.'.$label) }}</option>
                    @endforeach
                </select>
            </x-form-field>
            <x-form-field name="priority" :label="__('moderation.workspace_priority')">
                <select id="priority" name="priority">
                    <option value="">{{ __('moderation.assignment_all') }}</option>
                    @foreach(['urgent', 'legal', 'normal'] as $key)
                        <option value="{{ $key }}" @selected($priority === $key)>{{ __('moderation.priority_'.$key) }}</option>
                    @endforeach
                </select>
            </x-form-field>
            @include('moderation._language')
            <x-moderation-assignment-filter :filter="$filter" />
            <button class="button button-secondary" type="submit">{{ __('moderation.workspace_filter') }}</button>
        </form>
        <div class="workspace-results">
            <h2>{{ __($state === 'pending' ? 'moderation.state_review' : 'moderation.state_closed') }}</h2>
            <span>{{ __('moderation.workspace_results', ['count' => $items->total()]) }}</span>
        </div>
        <div class="moderation-list">
            @forelse($items as $group)
                <x-moderation-case :title="$group->confession->title ?: __('moderation.untitled')">
                    <x-slot:meta>
                        <span class="moderation-pill moderation-pill--{{ $group->priority }}">{{ __('moderation.priority_'.$group->priority) }}</span>
                        <span>{{ __('moderation.report_channel_'.$group->channel) }}</span>
                        <span>{{ strtoupper($group->confession->locale) }}</span>
                        @include('moderation._review-clock')
                        @if($state === 'pending')<span class="workspace-owner"><x-icon name="user-round" class="icon-small" />{{ $group->staffAssignee?->name ?? __('moderation.assignment_unassigned') }}</span>@endif
                    </x-slot:meta>
                    <p>{{ __('moderation.report_count') }}: {{ $group->report_count }}</p>
                    <x-slot:action>
                        <a class="button button-secondary moderation-open" href="{{ route('moderation.reports.show', ['locale' => request()->route('locale'), 'groupId' => $group->id, 'back' => \App\Support\Moderation\StaffDestination::safeQuery('moderation.reports', request()->query())]) }}">{{ __('moderation.open_report_action') }} <x-icon name="arrow-left" class="icon-small" /></a>
                    </x-slot:action>
                </x-moderation-case>
            @empty
                <x-moderation-empty>{{ __('moderation.reports_empty') }}</x-moderation-empty>
            @endforelse
        </div>
        <x-pagination :paginator="$items" />
    </x-moderation-shell>
@endsection
