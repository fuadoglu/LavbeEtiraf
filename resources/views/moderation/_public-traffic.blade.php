@php
    $counts = \App\Support\Analytics\PublicTraffic::summary($trafficMonth, $trafficLocale ?? null);
@endphp
<section class="moderation-panel growth-panel">
    <header class="moderation-panel-heading">
        <h2>{{ __('placements.traffic') }} · {{ $trafficMonth }}@if($trafficLocale ?? null) · {{ $trafficLocale }}@endif</h2>
        @unless(\App\Support\Analytics\PublicTraffic::enabled())
            <span class="moderation-pill moderation-pill--inactive">{{ __('moderation.workspace_disabled') }}</span>
        @endunless
    </header>
    <p class="field-description">{{ __('placements.notice') }}</p>
    <dl class="growth-stats">
        @foreach(\App\Support\Analytics\PublicTraffic::SURFACES as $surface)
            @php($stat = $counts->get($surface))
            <div>
                <dt>{{ __('placements.'.$surface) }}</dt>
                <dd>{{ $stat ? number_format($stat->views) : __('growth.unknown') }}</dd>
                @if($stat)
                    <dt>{{ __('growth.with_ad') }}</dt>
                    <dd>{{ number_format($stat->slots) }} @if($stat->views > 0) ({{ number_format(100 * $stat->slots / $stat->views, 1) }}%) @endif</dd>
                @endif
            </div>
        @endforeach
    </dl>
</section>
