<section class="moderation-panel growth-panel" id="search-insights">
    <header class="moderation-panel-heading">
        <h2>{{ __('growth.search_inspect') }} · <span lang="{{ $searchInsights['locale'] }}">{{ $coverage[$searchInsights['locale']]['name'] }}</span></h2>
    </header>
    <x-moderation-filters :action="route('moderation.growth', $params).'#search-insights'">
        <input type="hidden" name="month" value="{{ $month }}">
        <x-form-field name="language" id="insights-language" :label="__('moderation.target_language')">
            <select name="language" id="insights-language">
                @foreach($coverage as $code => $row)
                    <option value="{{ $code }}" lang="{{ $code }}" @selected($searchInsights['locale'] === $code)>{{ $row['name'] }}</option>
                @endforeach
            </select>
        </x-form-field>
    </x-moderation-filters>
    <p class="field-description">{{ __('insights.note') }}</p>
    @foreach($searchInsights['windows'] as $days => $window)
        <h3>{{ __('insights.published', ['days' => $days]) }} · {{ $window->published }}</h3>
        <dl class="growth-stats">
            <div><dt>{{ __('growth.checked') }}</dt><dd>{{ $window->checked }}</dd></div>
            <div><dt>{{ __('growth.indexed_pages') }}</dt>
                <dd>{{ $window->checked ? $window->indexed_count.' / '.$window->checked : $unknown }}</dd>
            </div>
            <div><dt>{{ __('insights.hours') }}</dt>
                <dd>{{ $window->observed ? number_format($window->mean_seconds / 3600, 1).' (n='.$window->observed.')' : $unknown }}</dd>
            </div>
        </dl>
    @endforeach
    @if($searchInsights['reasons']->isNotEmpty())
        <h3>{{ __('insights.reasons') }}</h3>
        <dl class="growth-stats">
            @foreach($searchInsights['reasons'] as $reason => $total)
                <div>
                    <dt>{{ match ($reason) {
                        'robots' => 'robots.txt',
                        'noindex' => 'noindex',
                        'missing' => '404 / Soft 404',
                        'fetch' => __('growth.unavailable'),
                        'excluded' => __('insights.excluded'),
                        'error' => __('insights.error'),
                        default => $unknown,
                    } }}</dt>
                    <dd class="growth-alert">{{ $total }}</dd>
                </div>
            @endforeach
        </dl>
    @endif
</section>
