@extends('layouts.app')

@section('title', __('moderation.appeals_queue'))

@section('content')
    <x-moderation-shell :title="__('moderation.appeals_queue')">
        <form method="get" class="workspace-toolbar workspace-toolbar--cases" action="{{ route('moderation.appeals', ['locale' => request()->route('locale')]) }}">
            <x-form-field name="state" :label="__('moderation.state')">
                <select id="state" name="state">
                    @foreach(['pending' => 'state_review', 'resolved' => 'state_closed'] as $key => $label)
                        <option value="{{ $key }}" @selected($state === $key)>{{ __('moderation.'.$label) }}</option>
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
            @forelse($items as $appeal)
                <x-moderation-case :title="$appeal->confession->title ?: __('moderation.untitled')">
                    <x-slot:meta>
                        <span class="moderation-pill">{{ strtoupper($appeal->confession->locale) }}</span>
                        <time datetime="{{ $appeal->created_at->toAtomString() }}">{{ $appeal->created_at->translatedFormat('d M Y H:i') }}</time>
                        @if($state === 'pending')<span class="workspace-owner"><x-icon name="user-round" class="icon-small" />{{ $appeal->staffAssignee?->name ?? __('moderation.assignment_unassigned') }}</span>@endif
                    </x-slot:meta>
                    <x-slot:action>
                        <a class="button button-secondary moderation-open" href="{{ route('moderation.appeals.show', ['locale' => request()->route('locale'), 'appealId' => $appeal->id, 'back' => \App\Support\Moderation\StaffDestination::safeQuery('moderation.appeals', request()->query())]) }}">{{ __('moderation.open_appeal') }} <x-icon name="arrow-left" class="icon-small" /></a>
                    </x-slot:action>
                </x-moderation-case>
            @empty
                <x-moderation-empty>{{ __('moderation.appeals_empty') }}</x-moderation-empty>
            @endforelse
        </div>
        <x-pagination :paginator="$items" />
    </x-moderation-shell>
@endsection
