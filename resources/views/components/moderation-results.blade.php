@props(['paginator', 'id' => null])

<div {{ $attributes->class(['workspace-results']) }}>
    <h2 @if($id)id="{{ $id }}"@endif>{{ $slot }}</h2>
    <span>{{ __('moderation.workspace_results', ['count' => $paginator->total()]) }}</span>
</div>
