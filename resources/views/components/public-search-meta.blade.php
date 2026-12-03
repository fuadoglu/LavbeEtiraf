@props(['canonical', 'title', 'description', 'type' => 'website'])
@php
    $localeCode = $lavbeLocale['code'];
    $shareLocale = str_contains($localeCode, '-') ? str_replace('-', '_', $localeCode) : $localeCode.'_'.$lavbeLocale['flag'];
@endphp

<meta name="description" content="{{ $description }}">
<link rel="canonical" href="{{ $canonical }}">
<meta property="og:type" content="{{ $type }}">
<meta property="og:title" content="{{ $title }}">
<meta property="og:description" content="{{ $description }}">
<meta property="og:url" content="{{ $canonical }}">
<meta property="og:site_name" content="{{ config('app.name') }}">
<meta property="og:locale" content="{{ $shareLocale }}">
<meta property="og:image" content="{{ rtrim((string) config('app.url'), '/').'/'.config('seo.share_image.path') }}">
<meta property="og:image:width" content="{{ config('seo.share_image.width') }}">
<meta property="og:image:height" content="{{ config('seo.share_image.height') }}">
<meta property="og:image:alt" content="{{ config('app.name') }}">
<meta name="twitter:card" content="summary">
