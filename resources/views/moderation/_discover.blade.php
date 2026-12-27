<section class="moderation-panel growth-panel" id="growth-discover">
    <header class="moderation-panel-heading"><h2>Google Discover</h2></header>
    <p class="field-description">{{ __('growth.discover_scope') }}</p>
    @if($discover['status'])
        <p @class(['growth-alert' => $discover['status'] === 'discover_unavailable'])>{{ __('growth.'.$discover['status']) }}</p>
    @endif
    @if($discover['last'])
        <dl class="growth-stats">
            <div><dt>{{ __('growth.discover_period') }}</dt><dd>{{ $discover['from'] }} – {{ $discover['to'] }} PT</dd></div>
            <div><dt>{{ __('growth.discover_last') }}</dt><dd>{{ $discover['last'] }} UTC</dd></div>
            <div><dt>{{ __('growth.discover_days') }}</dt><dd>{{ $discover['days']->count() }} / 28</dd></div>
            @if($discover['days']->isNotEmpty())
                <div><dt>{{ __('growth.impressions') }}</dt><dd>{{ $discover['impressions'] }}</dd></div>
                <div><dt>{{ __('growth.clicks') }}</dt><dd>{{ $discover['clicks'] }}</dd></div>
                <div><dt>CTR</dt><dd>{{ $discover['ctr'] === null ? $unknown : number_format($discover['ctr'], 2).'%' }}</dd></div>
            @endif
        </dl>
    @endif
    @if($discover['days']->isNotEmpty())
        <details>
            <summary>{{ __('evidence.daily') }} · PT</summary>
            @foreach($discover['days'] as $day)
                <p>{{ $day->day }} · {{ __('growth.clicks') }} {{ $day->clicks }}
                    · {{ __('growth.impressions') }} {{ $day->impressions }}
                    · CTR {{ $day->impressions ? number_format(100 * $day->clicks / $day->impressions, 2).'%' : $unknown }}</p>
            @endforeach
        </details>
    @endif
</section>
