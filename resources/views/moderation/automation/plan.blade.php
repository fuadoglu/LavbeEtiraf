@if($preview)
    <section class="moderation-panel studio-preview">
        <header class="moderation-panel-heading"><h2>{{ __('moderation.bulk_preview') }} · {{ __('automation.'.$kind) }}</h2></header>
        <p><strong>{{ __('automation.'.$preview['input']['scope']) }}</strong> · {{ $preview['input']['minimum'] }}–{{ $preview['input']['maximum'] }} · {{ __('automation.ceiling') }} {{ $preview['input']['ceiling'] }}</p>
        <dl class="studio-stats">
            @foreach($preview['impact'] as $label=>$count)<div><dt>{{ __('automation.'.$label) }}</dt><dd>{{ $count }}</dd></div>@endforeach
        </dl>
        <form method="post" action="{{ route('moderation.automation.rule',$route) }}" class="moderation-actions">
            @csrf
            @foreach($preview['input'] as $key=>$value)
                @if($key!=='action')<input type="hidden" name="{{ $key }}" value="{{ $value }}">@endif
            @endforeach
            <input type="hidden" name="signature" value="{{ $preview['signature'] }}">
            <button type="submit" name="action" value="apply" class="button button-primary">{{ __('automation.apply') }}</button>
            <a class="button button-secondary" href="{{ $url([]) }}">{{ __('automation.plan') }}</a>
        </form>
    </section>
@endif
<section class="moderation-panel studio-today">
    <header class="moderation-panel-heading">
        <h2>{{ $topics[$topic] }}</h2>
        <span class="moderation-pill">{{ $day }} · {{ __('automation.'.$kind) }}</span>
    </header>
    <dl class="studio-stats">
        @foreach(['target','guest','staff','ai','pending','reserved','remaining','unknown'] as $metric)
            <div><dt>{{ __('automation.'.$metric) }}</dt><dd>{{ $row[$metric] }}</dd></div>
        @endforeach
    </dl>
    <p class="field-description">{{ __('automation.recent') }} · {{ __('automation.guest') }} + {{ __('automation.staff') }} {{ $recent['people'] }} · {{ __('automation.ai') }} {{ $recent['ai'] }}</p>
    @if($suggested < $row['ceiling'])
        <p class="studio-notice">{{ __('automation.suggested') }} · {{ $row['ceiling'] }} → {{ $suggested }}</p>
    @endif
    <p class="field-description">{{ __('automation.limits') }} · {{ $limit }} · {{ __('automation.source') }} · {{ __('automation.'.$row['source']) }}</p>
</section>
<section class="moderation-panel">
    <header class="moderation-panel-heading"><h2>{{ __('automation.rules') }}</h2></header>
    <p class="field-description">{{ __('automation.priority') }}</p>
    @foreach(['pair'=>[$language,$topic],'language'=>[$language,'*'],'global'=>['*','*']] as $scope=>[$l,$t])
        @php($value=$configured->get($l.'/'.$t))
        <details class="studio-rule" @if($scope===($preview['input']['scope']??'pair')) open @endif>
            <summary>{{ __('automation.'.$scope) }} · {{ $value ? $value->minimum.'–'.$value->maximum : '—' }}</summary>
            <form method="post" action="{{ route('moderation.automation.rule',$route) }}" class="studio-fields">
                @csrf
                @foreach(['version'=>$controls->version,'scope'=>$scope,'kind'=>$kind,'language'=>$language,'topic'=>$topic] as $name=>$val)
                    <input type="hidden" name="{{ $name }}" value="{{ $val }}">
                @endforeach
                @foreach(['minimum','maximum','ceiling'] as $key)
                    <label>{{ __('automation.'.$key) }}
                        <input type="number" name="{{ $key }}" min="0" max="{{ config('automation.production.max_target') }}" required
                            value="{{ ($preview['input']['scope']??'')===$scope ? $preview['input'][$key] : ($value?->$key ?? ($scope==='pair'?$row[$key]:0)) }}">
                    </label>
                @endforeach
                <button type="submit" class="button button-primary" name="action" value="preview">{{ __('moderation.bulk_preview') }}</button>
            </form>
        </details>
    @endforeach
</section>
<section class="moderation-panel">
    <header class="moderation-panel-heading"><h2>{{ $languages[$language] }} · {{ __('automation.'.$kind) }}</h2></header>
    <div class="studio-topics">
        @foreach($rows as $key=>$values)
            <a href="{{ $url(['topic'=>$key]) }}" @if($topic===$key) aria-current="true" @endif>
                <strong>{{ $topics[$key] }}</strong>
                <small>{{ __('automation.target') }} {{ $values['target'] }} · {{ __('automation.remaining') }} {{ $values['remaining'] }}</small>
            </a>
        @endforeach
    </div>
</section>
