@props(['title', 'intro'])
@section('page-icon', 'shield-check')

<section class="write-page moderation-auth" aria-labelledby="moderation-auth-title">
    <header class="moderation-auth-heading">
        <span class="moderation-auth-icon"><x-icon name="shield-check" /></span>
        <h1 id="moderation-auth-title">{{ $title }}</h1>
        <p>{{ $intro }}</p>
    </header>
    {{ $slot }}
</section>
