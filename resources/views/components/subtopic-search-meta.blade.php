@props(['canonical', 'title', 'heading', 'category'])
@php
    $base = rtrim((string) config('app.url'), '/').'/'.$lavbeLocale['segment'];
    $page = [
        '@context' => 'https://schema.org',
        '@type' => 'CollectionPage',
        'name' => $title,
        'url' => $canonical,
        'inLanguage' => $lavbeLocale['code'],
        'breadcrumb' => [
            '@type' => 'BreadcrumbList',
            'itemListElement' => [
                ['@type' => 'ListItem', 'position' => 1, 'name' => __('lavbe.feed_title'), 'item' => $base],
                ['@type' => 'ListItem', 'position' => 2, 'name' => $category['labels'][$lavbeLocale['code']], 'item' => $base.'/topics/'.$category['key']],
                ['@type' => 'ListItem', 'position' => 3, 'name' => $heading, 'item' => $canonical],
            ],
        ],
    ];
@endphp
<script type="application/ld+json">{!! \Illuminate\Support\Js::encode($page, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) !!}</script>
