@props(['icon' => 'circle-check', 'compact' => false])

<div {{ $attributes->class(['moderation-empty', 'moderation-empty--compact' => $compact]) }}>
    <span class="moderation-empty-icon"><x-icon :name="$icon" /></span>
    <p>{{ $slot }}</p>
</div>
