@props(['action', 'method' => 'get', 'submit' => null])

<form {{ $attributes->class(['workspace-toolbar']) }} method="{{ $method }}" action="{{ $action }}">
    @if(strtolower($method) === 'post')
        @csrf
    @endif
    {{ $slot }}
    <button class="button button-secondary" type="submit">{{ $submit ?? __('moderation.workspace_filter') }}</button>
</form>
