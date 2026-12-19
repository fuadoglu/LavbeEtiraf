@props(['canonical', 'title', 'category', 'story', 'subtopic' => null])
@php
    $base = rtrim((string) config('app.url'), '/').'/'.$lavbeLocale['segment'];
    $items = [['name' => __('lavbe.feed_title'), 'item' => $base]];
    if ($category) {
        $items[] = ['name' => $category['labels'][$lavbeLocale['code']], 'item' => $base.($story->origin === 'ai' ? '/fiction/' : '/topics/').$category['key']];
    }
    if ($subtopic) {
        $items[] = $subtopic;
    }
    $items[] = ['name' => $title, 'item' => $canonical];
    foreach ($items as $index => $item) {
        $items[$index] = ['@type' => 'ListItem', 'position' => $index + 1] + $item;
    }
    $published = $story->published_at->toAtomString();
    $modified = ($story->public_updated_at ?? $story->published_at)->toAtomString();
    $page = [
        '@context' => 'https://schema.org',
        '@type' => 'WebPage',
        'name' => $title,
        'url' => $canonical,
        'inLanguage' => $lavbeLocale['code'],
        'datePublished' => $published,
        'dateModified' => $modified,
        'breadcrumb' => ['@type' => 'BreadcrumbList', 'itemListElement' => $items],
    ];
    if ($story->origin === 'ai') {
        $page['author'] = ['@type' => 'Organization', 'name' => __('automation.story_label')];
        $page['genre'] = __('automation.story_label');
    }
@endphp
<meta property="article:published_time" content="{{ $published }}">
<meta property="article:modified_time" content="{{ $modified }}">
<script type="application/ld+json">{!! \Illuminate\Support\Js::encode($page, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) !!}</script>
