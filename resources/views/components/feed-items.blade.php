@props(['confessions', 'searchQuery' => null, 'showReaderConsent' => false, 'sort' => null, 'activeCategory' => null, 'adSlot' => null])

@foreach($confessions as $confession)
    <article class="story-card" lang="{{ $confession->locale }}" data-confession-id="{{ $confession->id }}">
        @php($topic = app(App\Support\Lavbe\LocaleRegistry::class)->category((string) $confession->category_key))
        <header class="story-meta">
            <div class="story-byline">
                <x-valley-mark :identity="$confession->public_id" />
                <div>
                    <bdi class="story-author">{{ $confession->origin === 'ai' ? __('automation.story_label') : $confession->author_alias }}</bdi>
                    <time datetime="{{ $confession->published_at->toIso8601String() }}" lang="{{ app()->getLocale() }}">{{ $confession->published_at->locale(app()->getLocale())->translatedFormat('j M Y') }}</time>
                </div>
            </div>
            @if($topic && $confession->category_key !== $activeCategory)
                <a class="story-topic" data-topic="{{ $confession->category_key }}" href="{{ route($confession->origin === 'ai' ? 'fiction' : 'topic.show', ['locale' => $lavbeLocale['segment'], 'category' => $confession->category_key, 'sort' => $sort]) }}">
                    <x-icon :name="$topic['icon']" class="icon-small" />{{ $topic['labels'][app()->getLocale()] ?? $topic['labels']['en'] }}
                </a>
            @endif
        </header>
        <h2 class="story-title">
            <a href="{{ route('confessions.public', ['locale' => app(\App\Support\Lavbe\LocaleRegistry::class)->urlSegment($confession->locale), 'publicId' => $confession->public_id]) }}">
                <span>{{ $confession->title ?: __('lavbe.untitled_confession') }}</span>
            </a>
        </h2>
        @php($preview = $searchQuery !== null ? \App\Support\Lavbe\SearchPreview::make((string) $confession->body, $searchQuery, (int) config('lavbe.seo_description_excerpt')) : null)
        @if($preview)
            <p class="story-excerpt search-match-excerpt">{{ $preview['before'] }}<mark>{{ $preview['match'] }}</mark>{{ $preview['after'] }}</p>
        @else
            <p class="story-excerpt">{{ $confession->excerpt ?? \Illuminate\Support\Str::limit(strip_tags($confession->body), config('lavbe.seo_description_excerpt')) }}</p>
        @endif
        <div class="story-end">
            <span class="story-open" aria-hidden="true">{{ __('navigation.read') }}<x-icon name="arrow-left" class="icon-small" /></span>
            @if($confession->public_comment_count > 0 || $confession->public_continuation_count > 0 || $confession->unique_read_count > 0 || $confession->support_count > 0)
                <footer class="story-card-footer">
                    @if($confession->public_continuation_count > 0)
                        <span class="story-activity"><x-icon name="message-circle" class="icon-small" />{{ __('participation.has_continuation') }}</span>
                    @endif
                    @if($confession->unique_read_count > 0 || $confession->public_comment_count > 0 || $confession->support_count > 0)
                        <x-story-stats :reads="$confession->unique_read_count" :comments="$confession->public_comment_count" :supports="$confession->support_count" />
                    @endif
                </footer>
            @endif
        </div>
    </article>
    @if($adSlot && $loop->iteration === (int) config('external_tags.feed_after'))
        @include('components.story-ad')
    @endif
    @if($showReaderConsent && ($loop->iteration === 2 || ($loop->first && $loop->last)))
        @include('components.reader-consent-banner')
    @endif
@endforeach
