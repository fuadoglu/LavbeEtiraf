@props(['title', 'published' => false])

@php
    $locale = request()->route('locale');
    $current = $published ? 'published' : (request()->route()?->getName() ?? '');
    $member = auth()->user();
    $grants = request()->attributes->get(\App\Http\Middleware\RequireModeratorAccount::GRANTS_ATTRIBUTE);
    $isAdmin = $grants->contains(fn ($grant) => $grant->role === 'admin' && $grant->locale === '*');
    $groups = [
        ['label' => __('moderation.workspace_review'), 'items' => [
            ['route' => 'moderation.queue', 'active' => ['moderation.queue', 'moderation.queue.search', 'moderation.show'], 'label' => __('moderation.queue_title'), 'icon' => 'book-open'],
            ['route' => 'moderation.queue', 'query' => ['state' => 'public'], 'active' => ['published'], 'label' => __('moderation.published_title'), 'icon' => 'shield-check'],
            ['route' => 'moderation.participation', 'active' => ['moderation.participation'], 'label' => __('moderation.participation_queue'), 'icon' => 'message-circle'],
            ['route' => 'moderation.reports', 'active' => ['moderation.reports', 'moderation.reports.show'], 'label' => __('moderation.reports_queue'), 'icon' => 'triangle-alert'],
            ['route' => 'moderation.appeals', 'active' => ['moderation.appeals', 'moderation.appeals.show'], 'label' => __('moderation.appeals_queue'), 'icon' => 'route'],
        ]],
        ['label' => __('moderation.workspace_publish'), 'items' => [
            ['route' => 'moderation.confessions.create', 'active' => ['moderation.confessions.create', 'moderation.confessions.store', 'moderation.calendar', 'moderation.calendar.store', 'moderation.calendar.cancel'], 'label' => __('guest.write_title'), 'icon' => 'pen-line'],
            ['route' => 'moderation.bulk.create', 'active' => ['moderation.bulk.create', 'moderation.bulk.preview', 'moderation.bulk.publish'], 'label' => __('moderation.bulk_title'), 'icon' => 'layers'],
        ]],
    ];
    $groups[1]['items'][] = ['route' => 'moderation.automation', 'active' => ['moderation.automation', 'moderation.automation.rule'], 'label' => __($isAdmin ? 'automation.title' : 'automation.review'), 'icon' => 'sparkles'];
    if ($isAdmin) {
        $groups[] = ['label' => __('moderation.workspace_admin'), 'items' => [
            ['route' => 'moderation.audit', 'active' => ['moderation.audit'], 'label' => __('moderation.audit_title'), 'icon' => 'calendar-days'],
            ['route' => 'moderation.grants', 'active' => ['moderation.grants', 'moderation.grants.search'], 'label' => __('moderation.grant_title'), 'icon' => 'users-round'],
            ['route' => 'moderation.growth', 'active' => ['moderation.growth', 'moderation.growth.import'], 'label' => __('growth.title'), 'icon' => 'search'],
            ['route' => 'moderation.settings', 'active' => ['moderation.settings', 'moderation.settings.update'], 'label' => __('moderation.settings_title'), 'icon' => 'settings-2'],
            ['route' => 'moderation.profile', 'active' => ['moderation.profile'], 'label' => __('moderation.profile_title'), 'icon' => 'user-round'],
        ]];
    }
    $currentSection = collect($groups)->flatMap(fn ($group) => $group['items'])->first(fn ($section) => in_array($current, $section['active'], true)) ?? $groups[0]['items'][0];
@endphp
@section('page-icon', $currentSection['icon'])
@section('staff-account')
    <div class="workspace-account">
        <span class="workspace-account-icon"><x-icon :name="$isAdmin ? 'shield-check' : 'users-round'" /></span>
        <div><strong><bdi>{{ $member->name }}</bdi></strong><span>{{ __($isAdmin ? 'moderation.grant_admin' : 'moderation.grant_moderator') }}</span></div>
    </div>
@endsection

<div class="moderation-workspace">
    <aside class="moderation-sidebar">
        <details class="moderation-menu" data-moderation-menu="(max-width: 900px)" open>
            <summary>
                <span class="workspace-nav-icon"><x-icon name="menu" class="icon-small" /></span>
                <span class="workspace-nav-label">{{ __('moderation.workspace_navigation') }}</span>
                <x-icon name="chevron-down" class="icon-small moderation-menu-chevron" />
            </summary>
            <script>
                {
                    const menu = document.currentScript.parentElement;
                    const compact = window.matchMedia?.(menu.dataset.moderationMenu);
                    if (compact) {
                        menu.setAttribute('data-moderation-enhanced', '');
                        if (compact.matches) menu.open = false;
                    }
                }
            </script>
            <nav class="moderation-navigation" aria-label="{{ __('moderation.workspace_navigation') }}">
                <x-moderation-nav :groups="$groups" :current="$current" :locale="$locale" />
            </nav>
        </details>
        <form method="post" action="{{ route('moderation.logout', ['locale' => $locale]) }}" class="moderation-logout">
            @csrf
            <button type="submit" aria-label="{{ __('moderation.logout') }}"><x-icon name="arrow-left" class="icon-small" /><span>{{ __('moderation.logout') }}</span></button>
        </form>
    </aside>
    <section class="moderation-main" aria-labelledby="moderation-page-title">
        <x-moderation-heading :title="$title" :icon="$currentSection['icon']">
            @isset($back)
                <a {{ $back->attributes->class(['button', 'button-secondary', 'moderation-back']) }}>
                    <x-icon name="arrow-left" class="icon-small" />{{ $back }}
                </a>
            @endisset
            {{ $actions ?? '' }}
        </x-moderation-heading>
        <div class="workspace-body">
            @if(session('status'))<x-status tone="success">{{ session('status') }}</x-status>@endif
            @error('assignment')<x-status tone="error">{{ $message }}</x-status>@enderror
            {{ $slot }}
        </div>
    </section>
</div>
