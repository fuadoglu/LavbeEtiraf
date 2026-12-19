@props(['title', 'intro'])
@section('page-icon', 'shield-check')

<section class="moderation-auth" aria-labelledby="moderation-auth-title">
    <div class="moderation-auth-heading">
        <x-moderation-heading :title="$title" icon="shield-check" id="moderation-auth-title" />
        <p>{{ $intro }}</p>
    </div>
    {{ $slot }}
</section>
