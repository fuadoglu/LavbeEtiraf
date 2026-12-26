@props(['selected' => null, 'categories' => [], 'sort' => 'new', 'currentLocale' => null, 'showAll' => true])
@php($currentLocale = $currentLocale ?? ($lavbeLocale ?? app(App\Support\Lavbe\LocaleRegistry::class)->fallback()))
<nav class="topic-panel" aria-label="{{ __('lavbe.categories') }}">
    @if($showAll)
        <a class="topic-chip" href="{{ route('home', ['locale' => $currentLocale['segment']] + \App\Support\Search\FeedUrl::filters($sort)) }}" @if(!$selected) aria-current="page" @endif><x-icon name="layers" class="icon-small topic-chip-icon" /><span class="topic-chip-all">{{ __('lavbe.all_categories') }}</span></a>
    @endif
    @foreach($categories as $category)
        <a class="topic-chip" data-topic="{{ $category['key'] }}" href="{{ route('topic.show', ['locale' => $currentLocale['segment'], 'category' => $category['key']] + \App\Support\Search\FeedUrl::filters($sort)) }}"
           @isset($category['story_count']) aria-label="{{ $category['label'] }}, {{ __('lavbe.topic_count') }} {{ $category['story_count'] }}" @endisset
           @if($selected === $category['key']) aria-current="{{ request()->routeIs('subtopic.show') ? 'location' : 'page' }}" @endif>
            <x-icon :name="$category['icon']" class="icon-small topic-chip-icon" />
            <span class="topic-chip-label">{{ $category['label'] }}</span>
            @isset($category['story_count'])
                <span class="topic-chip-count">{{ $category['story_count'] }}</span>
            @endisset
        </a>
    @endforeach
</nav>
