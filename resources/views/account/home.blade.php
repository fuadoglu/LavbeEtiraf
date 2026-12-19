@extends('layouts.app')

@section('title', __('navigation.mine').' · '.config('app.name'))

@section('content')
    @php
        $locale = $lavbeLocale['segment'];
        $locales = app(\App\Support\Lavbe\LocaleRegistry::class);
        $sections = [
            'confessions' => ['pen-line', __('account.my_confessions')],
            'comments' => ['message-circle', __('account.my_comments')],
            'follows' => ['book-open', __('account.my_follows')],
            'notifications' => ['bell', __('account.my_notifications')],
        ];
        $sectionIcon = match (true) {
            $section === 'preferences' => 'settings-2',
            $section === 'confessions' && ! request()->has('section') => 'user-round',
            default => $sections[$section][0],
        };
    @endphp
    @section('page-icon', $sectionIcon)
    <section class="write-page account-page" aria-labelledby="my-title">
        <header class="page-heading">
            <h1 id="my-title">{{ __('navigation.mine') }}</h1>
            <p>{{ __('account.my_intro') }}</p>
        </header>

        <div class="account-toolbar">
            <a class="button button-primary" href="{{ route('confessions.create', ['locale' => $locale]) }}"><x-icon name="pen-line" class="icon-small" />{{ __('guest.write_title') }}</a>
            <form method="post" action="{{ route('account.logout', ['locale' => $locale]) }}">
                @csrf
                <button class="button button-secondary" type="submit">{{ __('account.logout') }}</button>
            </form>
        </div>

        <nav class="account-sections" aria-label="{{ __('navigation.mine') }}">
            @foreach($sections as $name => [$icon, $label])
                <a id="account-section-{{ $name }}" href="{{ route('account.home', ['locale' => $locale, 'section' => $name]) }}" @if($section === $name) aria-current="page" @elseif($section === 'preferences' && $name === 'notifications') aria-current="location" @endif>
                    <x-icon :name="$icon" class="icon-small" />
                    <span>{{ $label }}</span>
                    @if($name === 'notifications' && $unreadCount > 0)
                        <span class="account-unread">{{ $unreadCount }}<span class="sr-only"> {{ __('account.unread') }}</span></span>
                    @endif
                </a>
            @endforeach
        </nav>

        @if(session('status'))
            <x-status tone="success">{{ session('status') }}</x-status>
        @endif

        @if($section === 'preferences')
            <form class="write-form" method="post" action="{{ route('account.preferences', ['locale' => $locale]) }}" aria-labelledby="my-preferences">
                @csrf
                @method('PUT')
                <h2 id="my-preferences">{{ __('account.preferences') }}</h2>
                <x-form-field :label="__('account.in_app', ['app_name' => config('app.name')])" name="in_app_notifications">
                    <input type="hidden" name="in_app_notifications" value="0">
                    <input id="in_app_notifications" type="checkbox" name="in_app_notifications" value="1" @checked($user->in_app_notifications)>
                </x-form-field>
                <x-form-field :label="__('account.email_notifications')" name="email_notifications">
                    <input type="hidden" name="email_notifications" value="0">
                    <input id="email_notifications" type="checkbox" name="email_notifications" value="1" @checked($user->email_notifications)>
                </x-form-field>
                <button class="button button-primary" type="submit">{{ __('account.preferences_save') }}</button>
            </form>
        @else
            <section class="account-panel" id="my-{{ $section }}" aria-labelledby="account-section-{{ $section }}">
                @if($section === 'notifications')
                    <a class="button button-secondary account-preferences-link" href="{{ route('account.home', ['locale' => $locale, 'section' => 'preferences']) }}"><x-icon name="settings-2" class="icon-small" />{{ __('account.preferences') }}</a>
                @endif

                @forelse($items as $item)
                    @if(in_array($section, ['confessions', 'comments'], true))
                        @php($state = $item->status === 'unpublished' ? ($item->revisions->first()?->status ?? 'unpublished') : $item->status)
                    @endif
                    <article class="feed-card account-item">
                        @switch($section)
                            @case('confessions')
                                @php($segment = $locales->urlSegment($item->locale))
                                <div class="account-item-copy">
                                    <p class="account-item-meta"><span class="account-item-state">{{ __('state.'.$state) }}</span></p>
                                    <h2><a lang="{{ $item->locale }}" href="{{ route('confessions.status', ['locale' => $segment, 'publicId' => $item->public_id]) }}">{{ $item->revisions->first()?->title ?: __('lavbe.untitled_confession') }}</a></h2>
                                </div>
                                @if($item->status === 'public')
                                    <a class="button button-secondary" href="{{ route('confessions.public', ['locale' => $segment, 'publicId' => $item->public_id]) }}">{{ __('account.open_confession') }}</a>
                                @endif
                                @break
                            @case('comments')
                                <div class="account-item-copy">
                                    <p class="account-item-meta"><span class="account-item-state">{{ __('state.'.$state) }}</span></p>
                                    <p><a lang="{{ $item->confession->locale }}" href="{{ route('participation.comment.status', ['locale' => $locales->urlSegment($item->confession->locale), 'commentPublicId' => $item->public_id]) }}">{{ \Illuminate\Support\Str::limit($item->revisions->first()?->body ?: __('account.my_comments'), (int) config('lavbe.seo_description_excerpt')) }}</a></p>
                                </div>
                                @break
                            @case('follows')
                                <h2><a lang="{{ $item->locale }}" href="{{ route('confessions.public', ['locale' => $locales->urlSegment($item->locale), 'publicId' => $item->public_id]) }}">{{ $item->publicRevision->title ?: __('lavbe.untitled_confession') }}</a></h2>
                                <form method="post" action="{{ route('account.unfollow', ['locale' => $locale, 'publicId' => $item->public_id, 'follows_page' => $items->currentPage()]) }}">
                                    @csrf
                                    @method('DELETE')
                                    <button class="button button-secondary" type="submit">{{ __('account.unfollow') }}</button>
                                </form>
                                @break
                            @case('notifications')
                                <div class="account-item-copy">
                                    <p>{{ __('account.activity_available') }}</p>
                                    <p class="account-item-meta">
                                        <time datetime="{{ $item->created_at->toIso8601String() }}">{{ $item->created_at->locale(app()->getLocale())->translatedFormat('j M Y · H:i') }}</time>
                                        <span class="account-item-state">{{ __($item->read_at ? 'account.read' : 'account.unread') }}</span>
                                    </p>
                                </div>
                                @if(! $item->read_at)
                                    <form method="post" action="{{ route('account.notifications.read', ['locale' => $locale, 'notificationId' => $item->id, 'notifications_page' => $items->currentPage()]) }}">
                                        @csrf
                                        <button class="button button-secondary" type="submit">{{ __('account.mark_read') }}</button>
                                    </form>
                                @endif
                                @break
                        @endswitch
                    </article>
                @empty
                    <div class="empty-state account-empty">
                        <x-icon :name="$sections[$section][0]" />
                        <p>{{ __('account.nothing_yet') }}</p>
                    </div>
                @endforelse
                <x-pagination :paginator="$items" :fragment="'my-'.$section" />
            </section>
        @endif
    </section>
@endsection
