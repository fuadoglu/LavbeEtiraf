@php
    $staffPage = request()->routeIs('moderation.*', 'admin.preview');
    $palette = config($staffPage ? 'staff-theme' : 'theme');
    $tokens = [];
    foreach ($palette as $mode => $values) {
        foreach ($values as $key => $value) {
            $tokens[] = '--theme-'.$mode.'-'.str_replace('_', '-', $key).':'.$value;
        }
    }
    $categoryIcon = trim($__env->yieldContent('category-icon'));
    $pageIcon = $categoryIcon ?: trim($__env->yieldContent('page-icon'));
@endphp
<!doctype html>
<html lang="{{ str_replace('_', '-', app()->getLocale()) }}" dir="{{ $lavbeLocale['dir'] ?? 'ltr' }}" data-theme="day" style="{{ implode(';', $tokens) }}">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    @if(! $staffPage && ! in_array(app()->getLocale(), ['ja', 'ko'], true))
        @php($scriptSubset = app()->getLocale() === 'ru' ? 'cyrillic' : 'latin')
        <link rel="preload" href="{{ Vite::asset('resources/fonts/caveat-'.$scriptSubset.'.woff2') }}" as="font" type="font/woff2" crossorigin="anonymous">
    @endif
    <meta name="color-scheme" content="light dark">
    <meta name="theme-color" content="{{ $palette['day']['page'] }}" data-day="{{ $palette['day']['page'] }}" data-night="{{ $palette['night']['page'] }}">
    <link rel="manifest" href="{{ route('pwa.manifest', ['locale' => $lavbeLocale['segment'] ?? request()->route('locale', 'en')]) }}">
    <link rel="apple-touch-icon" href="{{ asset('icons/lavbe-feather-192.png') }}">
    @if($pageIcon !== '')
        @php($faviconDirectory = $categoryIcon !== '' ? 'category-favicons' : 'page-favicons')
        <link rel="icon" type="image/png" href="{{ asset('icons/'.$faviconDirectory.'/'.$pageIcon.'.png') }}" sizes="32x32">
        <link rel="icon" type="image/svg+xml" href="{{ asset('icons/lucide/'.$pageIcon.'.svg') }}" sizes="any">
    @else
        <link rel="icon" type="image/png" href="{{ asset('icons/lavbe-feather-192.png') }}" sizes="192x192">
        <link rel="icon" type="image/svg+xml" href="{{ asset('icons/lavbe-feather.svg') }}" sizes="any">
    @endif
    <title>@yield('title', config('app.name').' · '.__('lavbe.feed_title'))</title>
    @stack('head')
    <script>
        (() => {
            // Keep the SSR notice inline without JS. A missing or failed module
            // releases the form at load, even when browser storage is blocked.
            const root = document.documentElement;
            root.dataset.noticePending = '';
            window.addEventListener('load', () => delete root.dataset.noticePending, { once: true });
            try {
                const saved = localStorage.getItem('lavbe-theme');
                const system = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'day';
                const theme = saved === 'day' || saved === 'night' ? saved : system;
                document.documentElement.dataset.theme = theme;
                document.querySelector('meta[name="theme-color"]').content = theme === 'night' ? '{{ $palette['night']['page'] }}' : '{{ $palette['day']['page'] }}';
            } catch {
                document.documentElement.dataset.theme = 'day';
            }
        })();
    </script>
    @vite(['resources/css/app.css', $staffPage ? 'resources/css/staff.css' : 'resources/css/lavbe.css', 'resources/js/app.js'])
</head>
<body @if($staffPage) class="moderation-body" @endif>
    <a class="skip-link" href="#main">{{ __('navigation.skip') }}</a>
    <div class="app-shell">
        <x-site-header :staff-page="$staffPage" />
        <main id="main" class="page-content @if($staffPage) page-content--moderation @endif" tabindex="-1">
            @yield('content')
        </main>
        @unless($staffPage)
            @sectionMissing('reader-consent-in-feed')
                @include('components.reader-consent-banner')
            @endif
            <footer class="site-footer">
                <div class="site-footer-inner">
                    <a class="site-footer-brand-link" href="{{ route('home', ['locale' => $lavbeLocale['segment'] ?? request()->route('locale', 'en')]) }}" aria-label="{{ config('app.name') }}">
                        <span class="brand-wordmark" aria-hidden="true" style="--brand-logo-mask: url('{{ asset('icons/lavbe-logo.svg') }}'); --brand-heart-mask: url('{{ asset('icons/lavbe-heart.svg') }}')"></span>
                    </a>
                    <nav class="site-footer-navigation" aria-label="{{ __('navigation.footer') }}">
                        <ul>
                            @foreach(config('lavbe.publisher_pages') as $slug => $key)
                                <li><a href="{{ route('publisher.page', ['locale' => $lavbeLocale['segment'] ?? request()->route('locale', 'en'), 'publisher' => $slug]) }}" @if(request()->route('publisher') === $slug) aria-current="page" @endif>{{ __('publisher.'.$key.'.title') }}</a></li>
                            @endforeach
                            @foreach(['terms', 'community', 'privacy', 'cookies', 'illegal_content', 'data_request'] as $legalPage)
                                <li><a href="{{ route('legal.page', ['locale' => $lavbeLocale['segment'] ?? request()->route('locale', 'en'), 'page' => $legalPage]) }}" @if(request()->route('page') === $legalPage) aria-current="page" @endif>{{ __('legal.'.$legalPage.'.title') }}</a></li>
                            @endforeach
                        </ul>
                    </nav>
                </div>
            </footer>
        @endunless
    </div>
    @stack('dialogs')
</body>
</html>
