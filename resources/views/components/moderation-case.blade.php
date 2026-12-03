@props(['title'])

<article {{ $attributes->class(['moderation-card', 'moderation-case']) }}>
    <div class="moderation-case-content">
        <div class="moderation-card-meta">{{ $meta }}</div>
        <h2>{{ $title }}</h2>
        {{ $slot }}
    </div>
    <div class="moderation-case-action">{{ $action }}</div>
</article>
