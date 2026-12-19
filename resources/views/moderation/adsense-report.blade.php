@php
    $adReport = \App\Support\Analytics\AdSenseReport::summary($month, $countryReport['language'], $countryReport['country']);
    $adTotals = $adReport['total'];
@endphp
<section class="moderation-panel growth-panel">
    <header class="moderation-panel-heading">
        <h2>AdSense API · {{ $month }}@if($countryReport['language']) · {{ $countryReport['language'] }}@endif @if($countryReport['country']) · {{ $countryReport['country'] }}@endif</h2>
        @unless(config('adsense.enabled'))
            <span class="moderation-pill moderation-pill--inactive">{{ __('moderation.workspace_disabled') }}</span>
        @endunless
    </header>
    <p class="field-description">{{ __('adsense.note') }}</p>
    @if($adTotals->fetched)
        <dl class="growth-stats">
            <div><dt>{{ __('growth.impressions') }}</dt><dd>{{ number_format($adTotals->impressions) }}</dd></div>
            <div><dt>{{ __('growth.earnings') }} · USD</dt><dd>{{ number_format($adTotals->micros / 1000000, 6) }}</dd></div>
            <div><dt>{{ __('growth.updated') }}</dt><dd>{{ $adTotals->fetched }}</dd></div>
        </dl>
        <details id="growth-adsense" @if(request()->has('adsense_page')) open @endif>
            <summary>{{ __('growth.country') }} · {{ __('moderation.target_language') }}</summary>
            @foreach($adReport['rows'] as $row)
                <article class="growth-country">
                    <header><strong>{{ $row->region }}</strong> · <span lang="{{ $row->locale }}">{{ $coverage[$row->locale]['name'] ?? $row->locale }}</span></header>
                    <dl class="growth-stats">
                        <div><dt>{{ __('growth.impressions') }}</dt><dd>{{ number_format($row->impressions) }}</dd></div>
                        <div><dt>{{ __('growth.earnings') }} · USD</dt><dd>{{ number_format($row->usd_micros / 1000000, 6) }}</dd></div>
                    </dl>
                </article>
            @endforeach
            <x-pagination :paginator="$adReport['rows']" fragment="growth-adsense" />
        </details>
    @else
        <p>{{ __('growth.unknown') }}</p>
    @endif
</section>
