@props(['title', 'icon', 'id' => 'moderation-page-title'])

<header class="moderation-heading">
    <div class="moderation-heading-title">
        <span class="moderation-heading-icon"><x-icon :name="$icon" /></span>
        <h1 id="{{ $id }}">{{ $title }}</h1>
    </div>
    @if($slot->isNotEmpty())
        <div class="moderation-actions workspace-heading-actions">{{ $slot }}</div>
    @endif
</header>
