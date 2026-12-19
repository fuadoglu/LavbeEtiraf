{{-- A failure must not require a working session, database or asset build. --}}
<!doctype html>
<html lang="{{ $lavbeLocale['code'] }}" dir="{{ $lavbeLocale['dir'] }}">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex,nofollow">
    <link rel="icon" href="/icons/lavbe-feather.svg">
    <title>{{ __('ui.service_unavailable') }} · {{ config('app.name') }}</title>
    <style>
        @foreach(['day', 'night'] as $mode)
            @if($mode === 'night') @media (prefers-color-scheme: dark) { @endif
            :root {
                @foreach(['page', 'surface', 'text', 'action', 'action_contrast', 'brand_accent', 'edge', 'shadow'] as $role)
                    --{{ $role }}: {{ config("theme.$mode.$role") }};
                @endforeach
            }
            @if($mode === 'night') } @endif
        @endforeach
        body { margin: 0; background: var(--page); color: var(--text); min-height: 100dvh; display: grid; place-items: center; font: 1rem/1.5 system-ui, sans-serif; }
        main { position: relative; border: 1px solid color-mix(in srgb, var(--edge) 25%, transparent); max-width: 32rem; background: var(--surface); box-shadow: var(--shadow); margin: 1rem; padding: 2rem; text-align: center; border-radius: .55rem; overflow-wrap: anywhere; }
        main::before { content: ""; position: absolute; top: -.7rem; left: 50%; background: repeating-linear-gradient(125deg, #fff4 0 3px, transparent 3px 8px), var(--brand_accent); width: 6rem; height: 1.4rem; opacity: .65; transform: translateX(-50%) rotate(-4deg); }
        strong { color: var(--action); font: italic bold 3.5rem/1 Georgia, serif; }
        h1 { font: 600 clamp(1.4rem, 5vw, 2rem)/1.3 Georgia, serif; text-wrap: balance; }
        a { display: inline-block; padding: .75rem 1.1rem; border-radius: .5rem; background: var(--action); color: var(--action_contrast); line-height: 1.5; font-weight: 600; text-decoration: none; }
        a:hover { text-decoration: underline; }
        a:focus-visible { outline: 3px solid var(--action); outline-offset: .25rem; }
    </style>
</head>
<body>
<main>
    <strong>{{ $exception->getStatusCode() }}</strong>
    <h1>{{ __('ui.service_unavailable') }}</h1>
    <a href="{{ url('/'.$lavbeLocale['segment']) }}">{{ __('ui.back') }}</a>
</main>
</body>
</html>
