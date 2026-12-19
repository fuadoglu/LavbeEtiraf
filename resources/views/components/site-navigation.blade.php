@php
    $reading = request()->routeIs('home', 'topic.show', 'confessions.public', 'confessions.comments.create');
    $mine = request()->routeIs(
        'account.*', 'password.*', 'verification.*', 'confessions.device', 'confessions.status',
        'confessions.recovery', 'confessions.recovery.form', 'participation.comment.*'
    );
@endphp
<nav class="primary-nav" aria-label="{{ __('navigation.label') }}">
    <a href="{{ route('home', ['locale' => $lavbeLocale['segment'] ?? request()->route('locale', 'en')]) }}" @class(['nav-link', 'is-active' => $reading]) @if($reading) aria-current="page" @endif>
        <x-icon name="book-open" />
        <span>{{ __('navigation.read') }}</span>
    </a>
    <a class="nav-link nav-write @if(request()->routeIs('confessions.create', 'confessions.store')) is-active @endif" href="{{ route('confessions.create', ['locale' => $lavbeLocale['segment'] ?? request()->route('locale', 'en')]) }}" @if(request()->routeIs('confessions.create', 'confessions.store')) aria-current="page" @endif>
        <x-icon name="pen-line" />
        <span>{{ __('navigation.write') }}</span>
    </a>
    <a class="nav-link @if($mine) is-active @endif" href="{{ auth()->check() ? route('account.home', ['locale' => $lavbeLocale['segment'] ?? request()->route('locale', 'en')]) : route('confessions.device', ['locale' => $lavbeLocale['segment'] ?? request()->route('locale', 'en')]) }}" @if($mine) aria-current="{{ request()->routeIs('account.home', 'confessions.device') ? 'page' : 'location' }}" @endif>
        <x-icon name="user-round" />
        <span>{{ __('navigation.mine') }}</span>
    </a>
</nav>
