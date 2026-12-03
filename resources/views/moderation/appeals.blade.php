@extends('layouts.app')

@section('title', __('moderation.appeals_queue'))

@section('content')
    <x-moderation-shell :title="__('moderation.appeals_queue')">
        <form method="get" class="workspace-toolbar workspace-toolbar--cases" action="{{ route('moderation.appeals', ['locale' => request()->route('locale')]) }}">
            <x-form-field name="state" :label="__('moderation.state')">
                <select id="state" name="state">
                    @foreach(['pending' => 'state_review', 'resolved' => 'state_closed'] as $filter => $label)
                        <option value="{{ $filter }}" @selected($state === $filter)>{{ __('moderation.'.$label) }}</option>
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
            @forelse($items as $appeal)
                <article class="moderation-card">
                    <div class="moderation-card-meta">
                        <span class="moderation-pill">{{ strtoupper($appeal->confession->locale) }}</span>
                        <time datetime="{{ $appeal->created_at->toAtomString() }}">{{ $appeal->created_at->translatedFormat('d M Y H:i') }}</time>
                        @if($state === 'pending')<span class="workspace-owner">{{ $appeal->staffAssignee?->name ?? __('moderation.assignment_unassigned') }}</span>@endif
                    </div>
                    <div class="moderation-card-main">
                        <h2>{{ $appeal->confession->title ?: __('moderation.untitled') }}</h2>
                        <a class="button button-secondary moderation-open" href="{{ route('moderation.appeals.show', ['locale' => request()->route('locale'), 'appealId' => $appeal->id]) }}">{{ __('moderation.open_appeal') }} <x-icon name="arrow-left" class="icon-small" /></a>
                    </div>
                </article>
            @empty
                <div class="moderation-empty"><x-icon name="circle-check" /><p>{{ __('moderation.appeals_empty') }}</p></div>
            @endforelse
        </div>
        <x-pagination :paginator="$items" />
    </x-moderation-shell>
@endsection
