@if($preview)
    <section class="moderation-panel studio-preview">
        <header class="moderation-panel-heading"><h2>{{ __('moderation.bulk_preview') }} · {{ __('automation.'.$kind) }}</h2></header>
        <p><strong>{{ __('automation.'.$preview['input']['scope']) }}</strong>
            @if(isset($preview['input']['inherit']))
                · {{ __('studio.inherit') }}
            @else
                · {{ $preview['input']['minimum'] }}–{{ $preview['input']['maximum'] }} · {{ __('automation.ceiling') }} {{ $preview['input']['ceiling'] }}
            @endif
        </p>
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
<div class="studio-planner">
    <div class="studio-focus">
        <section class="moderation-panel studio-today">
            <header class="moderation-panel-heading">
                <h2>{{ $topics[$topic] }}</h2>
                <span class="moderation-pill">{{ $day }} · {{ __('automation.'.$kind) }}</span>
            </header>
            <dl class="studio-stats">
                <div>
                    <dt>{{ __('automation.target') }}</dt>
                    <dd>{{ $row['target'] }}<small>{{ $row['minimum'] }}–{{ $row['maximum'] }}</small></dd>
                </div>
                <div>
                    <dt>{{ __('studio.people') }}</dt>
                    <dd>{{ $row['guest'] + $row['staff'] }}<small>{{ __('automation.guest') }} {{ $row['guest'] }} · {{ __('automation.staff') }} {{ $row['staff'] }}</small></dd>
                </div>
                <div>
                    <dt>{{ __('automation.ai') }}</dt>
                    <dd>{{ $row['ai'] }}<small>{{ __('automation.reserved') }} {{ $row['reserved'] }}</small></dd>
                </div>
                <div>
                    <dt>{{ __('automation.remaining') }}</dt>
                    <dd>{{ $row['remaining'] }}<small>{{ __('automation.ceiling') }} {{ $row['ceiling'] }}</small></dd>
                </div>
            </dl>
            @if($row['pending'] || $row['unknown'])
                <p class="field-description">
                    {{ __('automation.pending') }} {{ $row['pending'] }}
                    @if($row['unknown']) · {{ __('automation.unknown') }} {{ $row['unknown'] }} @endif
                </p>
            @endif
            @if(isset($row['signals']))
                @php($signals = $row['signals'])
                <details class="studio-brief">
                    <summary>{{ __('ai_budget.reduction') }} · {{ $signals['reduction'] }}</summary>
                    <div>
                        <strong>{{ __('automation.'.($controls->story_rotation ? 'language' : 'pair')) }}</strong>
                        <dl class="studio-stats">
                            @foreach(['week' => 7, 'total' => 30] as $period => $days)
                                <div><dt>{{ __('ai_budget.people_window', ['days' => $days]) }}</dt><dd>{{ $signals[$period] }}</dd></div>
                            @endforeach
                            <div><dt>{{ __('placements.traffic') }} · {{ $signals['month'] }}</dt><dd>{{ $signals['views'] }}</dd></div>
                            <div><dt>{{ $topics[$topic] }} · {{ __('insights.published', ['days' => 30]) }}</dt><dd>{{ $signals['coverage'] }}</dd></div>
                        </dl>
                        @if($signals['search'])
                            <strong>Google Search Console · {{ $signals['month'] }}</strong>
                            <dl class="studio-stats">
                                @foreach(['all' => 'growth.impressions','clicks' => 'growth.clicks','peers' => 'insights.peers','advice' => 'insights.advice'] as $metric => $label)
                                    <div><dt>{{ __($label) }}</dt><dd>{{ $signals['search'][$metric] ?? '—' }}</dd></div>
                                @endforeach
                            </dl>
                            <p class="field-description">{{ __('insights.sample') }}</p>
                        @endif
                    </div>
                </details>
            @endif
            <figure class="studio-week">
                <figcaption>{{ __('studio.weekly') }}</figcaption>
                <ol>
                    @foreach($week as $point)
                        <li @if($point['date']===$day) aria-current="date" @endif>
                            <strong>{{ $point['target'] }}</strong>
                            <progress aria-hidden="true" max="{{ max(1,$row['maximum']) }}" value="{{ $point['target'] }}"></progress>
                            <time datetime="{{ $point['date'] }}">{{ $point['label'] }}</time>
                        </li>
                    @endforeach
                </ol>
            </figure>
            <p class="field-description">{{ __('automation.recent') }} · {{ __('studio.people') }} {{ $recent['people'] }} · {{ __('automation.ai') }} {{ $recent['ai'] }}</p>
            @if($suggested < $row['ceiling'])
                <p class="studio-notice">{{ __('automation.suggested') }} · {{ $row['ceiling'] }} → {{ $suggested }}</p>
            @endif
            @if(!array_key_exists('subject', $row) || $row['subject'])
                @include('moderation.automation.brief', ['expanded'=>true])
            @endif
        </section>
        <section class="moderation-panel">
            <header class="moderation-panel-heading"><h2>{{ __('automation.rules') }}</h2></header>
            <p class="field-description">{{ __('automation.priority') }}</p>
            @foreach(['pair'=>[$language,$topic],'language'=>[$language,'*'],'global'=>['*','*']] as $scope=>[$l,$t])
                @php($value=$configured->get($l.'/'.$t))
                <details class="studio-rule" @if($scope===($preview['input']['scope']??'pair')) open @endif>
                    <summary>{{ __('automation.'.$scope) }} · {{ $value ? $value->minimum.'–'.$value->maximum : '—' }}</summary>
                    <form method="post" action="{{ route('moderation.automation.rule',$route) }}" class="studio-fields studio-numbers">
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
                        @if($scope !== 'global' && $value)
                            <label class="studio-inherit"><input type="checkbox" name="inherit" value="1"
                                @checked(isset($preview['input']['inherit']) && $preview['input']['scope'] === $scope)>{{ __('studio.inherit') }}</label>
                        @endif
                        <button type="submit" class="button button-primary" name="action" value="preview">{{ __('moderation.bulk_preview') }}</button>
                    </form>
                </details>
            @endforeach
        </section>
    </div>
    <section class="moderation-panel studio-overview">
        <header class="moderation-panel-heading">
            <h2>{{ $languages[$language] }} · {{ __('automation.'.$kind) }}</h2>
        </header>
        @isset($calendar)
            <details class="studio-brief">
                <summary>{{ __('automation.rotation') }} · {{ count($calendar) }} · {{ $languages[$language] }}</summary>
                <div>
                    <p>{{ __('automation.rotation_hint') }}</p>
                    @unless($controls->story_rotation && $ready && $controls->generate && in_array($language, $controls->languages, true))
                        <p class="field-description">{{ __('automation.generate') }} · {{ __('moderation.workspace_disabled') }}</p>
                    @endunless
                    @foreach(array_chunk($calendar, 7, true) as $days)
                        <details class="studio-rule" @if($loop->first) open @endif>
                            <summary>{{ array_key_first($days) }} – {{ array_key_last($days) }}</summary>
                            @foreach($days as $date => $entries)
                                <p><time datetime="{{ $date }}">{{ substr($date, 5) }}</time>
                                    @forelse($entries as $key => $subject)
                                        <br><a href="{{ $url(['topic' => $key]) }}">{{ $topics[$key] }}</a> · <bdi lang="{{ $language }}">{{ $subject }}</bdi>
                                    @empty
                                        · —
                                    @endforelse
                                </p>
                            @endforeach
                        </details>
                    @endforeach
                </div>
            </details>
        @endisset
        <table class="studio-matrix">
            <thead>
                <tr>
                    <th scope="col">{{ __('moderation.topic') }}</th>
                    <th scope="col">{{ __('automation.target') }}</th>
                    <th scope="col">{{ __('automation.remaining') }}</th>
                </tr>
            </thead>
            <tbody>
                @foreach($rows as $key=>$values)
                    <tr>
                        <th scope="row">
                            <a href="{{ $url(['topic'=>$key]) }}" @if($topic===$key) aria-current="true" @endif>{{ $topics[$key] }}</a>
                        </th>
                        <td>{{ $values['target'] }}</td>
                        <td>{{ $values['remaining'] }}</td>
                    </tr>
                @endforeach
            </tbody>
        </table>
        <div class="studio-capacity">
            <label for="studio-cap">{{ __('automation.limits') }} · {{ $allocated }} / {{ $limit }}</label>
            <small>{{ __('automation.target') }} {{ $pool['target'] }} ({{ $pool['minimum'] }}–{{ $pool['maximum'] }}) · {{ __('studio.people') }} {{ $pool['people'] }}</small>
            <progress id="studio-cap" max="{{ max(1, $limit) }}" value="{{ min($allocated, $limit) }}"></progress>
        </div>
        <p class="field-description">{{ __('automation.source') }} · {{ __('automation.'.$row['source']) }}</p>
    </section>
</div>
