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
        @if($countryReport['country'])
            <input type="hidden" name="country" value="{{ $countryReport['country'] }}">
        @endif
    </x-moderation-filters>
    <p class="field-description">{{ __('insights.note') }}</p>
    @php($measure = $searchInsights['observations'])
    @php($provider = $searchInsights['status'])
    <dl class="growth-stats">
        <div><dt>{{ __('growth.health') }}</dt>
            <dd>{{ match ($provider['code']) {
                'ok' => __('moderation.workspace_enabled'),
                'off' => __('insights.off'),
                'unconfigured' => __('insights.unconfigured'),
                'denied' => __('insights.denied'),
                'quota' => __('insights.quota'),
                'late' => __('growth.late'),
                'failed' => __('growth.failed'),
                default => $unknown,
            } }}</dd>
        </div>
        <div><dt>{{ __('growth.updated') }}</dt><dd>{{ $provider['last'] ?? $unknown }}</dd></div>
        <div><dt>{{ __('insights.remaining') }}</dt><dd>{{ $provider['remaining'] ?? $unknown }}</dd></div>
    </dl>
    @foreach($measure['hours'] as $hours => $counts)
        <h3>{{ __('insights.within', ['n' => $hours]) }}</h3>
        <dl class="growth-stats">
            <div><dt>{{ __('insights.eligible') }}</dt><dd>{{ $counts['eligible'] }}</dd></div>
            <div><dt>{{ __('insights.measured') }}</dt><dd>{{ $counts['measured'] }}</dd></div>
            <div><dt>{{ __('insights.coverage') }}</dt><dd>{{ $counts['coverage'] === null ? $unknown : round($counts['coverage'] * 100, 1).'%' }}</dd></div>
            <div><dt>{{ __('insights.share') }}</dt><dd>{{ $counts['observed_share'] === null ? $unknown : $counts['passed'].' / '.$counts['measured'].' · '.round($counts['observed_share'] * 100, 1).'%' }}</dd></div>
            <div><dt>{{ __('insights.unmeasured') }}</dt><dd>{{ $counts['unknown'] }}</dd></div>
            <div><dt>{{ __('insights.fresh') }}</dt><dd>{{ $counts['measured'] ? $counts['fresh'] : $unknown }}</dd></div>
        </dl>
    @endforeach
    <p class="field-description">{{ __('insights.first_pass') }} · n = {{ $measure['samples'] }}
        · p50 {{ $measure['median'] === null ? $unknown : round($measure['median'] / 3600, 1) }}
        · p90 {{ $measure['p90'] === null ? $unknown : round($measure['p90'] / 3600, 1) }}
    </p>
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
    <details id="growth-topics" @if(request()->hasAny(['country', 'language'])) open @endif>
        <summary>{{ __('insights.topics') }} · {{ $month }} · {{ $countryReport['country'] ?? __('growth.all_countries') }}</summary>
        @if($countryReport['countries']->isNotEmpty())
            <x-moderation-filters :action="route('moderation.growth', $params).'#growth-topics'">
                <input type="hidden" name="month" value="{{ $month }}">
                <input type="hidden" name="language" value="{{ $searchInsights['locale'] }}">
                <x-form-field name="country" id="insights-country" :label="__('growth.country')">
                    <select id="insights-country" name="country">
                        <option value="">{{ __('growth.all_countries') }}</option>
                        @foreach($countryReport['countries'] as $key => $name)
                            <option value="{{ $key }}" @selected($countryReport['country'] === $key)>{{ $name }}</option>
                        @endforeach
                    </select>
                </x-form-field>
            </x-moderation-filters>
        @endif
        <p class="field-description">{{ __('growth.topics', ['count' => $minimum]) }}</p>
        <p class="field-description">{{ __('insights.sample') }}</p>
        <p class="field-description">{{ __('topic_tools.note') }}</p>
        @foreach($searchInsights['topics'] as $topic)
            <article class="growth-country">
                <header>
                    <strong>{{ $topic['label'] }}</strong>
                    <small>{{ __('topic_tools.query') }} · <bdi lang="{{ $searchInsights['locale'] }}">{{ $topic['example'] }}</bdi></small>
                    <small>
                        {{ __('topic_tools.published') }} · {{ $topic['published']->count() }}/{{ $topic['available'] }}
                        @foreach($topic['published'] as $url => $name)
                            · <a lang="{{ $searchInsights['locale'] }}" href="{{ $url }}">{{ $name }}</a>
                        @endforeach
                    </small>
                    @if($topic['updated'])
                        <small>{{ __('growth.updated') }} · {{ $topic['updated'] }}</small>
                    @endif
                </header>
                <dl class="growth-stats">
                    <div><dt>{{ __('insights.gap') }}</dt><dd @class(['growth-alert' => $topic['gap']])>{{ $topic['gap'] }}</dd></div>
                    @if($topic['updated'])
                        <div><dt>{{ __('growth.impressions') }}</dt><dd>{{ $topic['impressions'] ?? $unknown }}</dd></div>
                        <div><dt>{{ __('growth.clicks') }}</dt><dd>{{ $topic['clicks'] ?? $unknown }}</dd></div>
                        <div><dt>CTR</dt><dd>{{ $topic['impressions'] ? number_format(100 * $topic['clicks'] / $topic['impressions'], 2).'%' : $unknown }}</dd></div>
                        <div><dt>{{ __('insights.advice') }}</dt><dd>{{ $topic['advice'] ?? $unknown }}</dd></div>
                        <div><dt>{{ __('insights.peers') }}</dt><dd>{{ $topic['peers'] ?? $unknown }}</dd></div>
                    @else
                        <div><dt>{{ __('growth.search_console') }}</dt><dd>{{ $unknown }}</dd></div>
                    @endif
                </dl>
                @if($topic['suggestion'])
                    <p class="field-description">{{ __('insights.'.$topic['suggestion']) }}</p>
                @endif
            </article>
        @endforeach
    </details>
</section>
