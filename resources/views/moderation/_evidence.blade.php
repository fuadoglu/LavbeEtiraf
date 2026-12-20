@php
    $evidenceParams = $params + array_filter(['month' => $month,'country'=>$countryReport['country']]) + array_diff_key($filters, ['details'=>true,'observations_page'=>true,'problem'=>true]);
    $topicLabels = app(\App\Support\Lavbe\Subtopics::class);
    $label = static fn ($key) => $key === 'IndexNow' ? $key : __('evidence.'.$key);
    $options = [
        'engine' => array_combine(\App\Support\Search\EvidenceStore::ENGINES, array_map($label, \App\Support\Search\EvidenceStore::ENGINES)),
        'language' => array_map(fn($data) => $data['name'], $coverage),
        'category' => collect($categories)->mapWithKeys(fn($item)=>[$item['key']=>$item['labels'][app()->getLocale()]])->all(),
        'signal' => collect([...\App\Support\Search\EvidenceStore::SIGNALS, 'delivered', 'unknown'])->mapWithKeys(fn($key)=>[$key=>$label($key)])->all(),
        'problem' => collect(\App\Support\Search\EvidenceReport::PROBLEMS)->mapWithKeys(fn($key)=>[$key=>$label($key)])->all(),
    ];
    $captions = ['category'=>__('moderation.topic'),'language'=>__('evidence.locale')];
    $links = route('moderation.growth', $params);
    $provider = $searchInsights['status'];
    $showGoogle = ($filters['engine'] ?? 'google') === 'google' && !isset($filters['signal']);
    $google = $observations['groups']->where('engine','google')->where('source','api')->keyBy('signal');
    $topIssue = $health['issues'][0] ?? null;
    $issueChoices = $options['problem'];
    unset($options['problem']);
    $isFiltered = count(array_diff_key($filters, ['details'=>true,'observations_page'=>true,'problem'=>true])) > 0;
@endphp
<section class="moderation-panel growth-panel evidence-panel" id="visibility">
    <header class="moderation-panel-heading"><h2>{{ __('evidence.title') }}</h2></header>
    <dl class="growth-stats">
        <div><dt>{{ __('evidence.sitemap') }}</dt><dd>{{ $observations['eligible'] }}</dd></div>
        @if($showGoogle)
            <div>
                <dt>{{ $label('indexed') }} · {{ __('growth.search_inspect') }}</dt>
                <dd>{{ $google->get('indexed')?->amount ?? ($google->has('excluded') ? 0 : $unknown) }}</dd>
            </div>
            <div>
                <dt><a href="#search-insights">{{ __('growth.search_inspect') }}</a></dt>
                <dd>@include('moderation._inspection-state')</dd>
            </div>
        @endif
        <div>
            <dt>{{ __('growth.updated') }} · UTC</dt>
            <dd>{{ $observations['latest'] ?? $unknown }}</dd>
            @if($observations['latest'])
                <dd class="field-description">{{ $label($observations['groups']->first()->engine) }} · {{ $label($observations['groups']->first()->source) }}</dd>
            @endif
        </div>
    </dl>
    @if($topIssue)
        <p><a href="#visibility-issues">{{ $topIssue['count'] }} · {{ $label($topIssue['type']) }}</a></p>
    @endif
    @if(!$observations['groups']->count())
        <p class="field-description">{{ __('evidence.empty') }} <a href="#evidence-import">{{ __('evidence.import_title') }}</a></p>
    @endif
    <details @if($isFiltered) open @endif>
        <summary>{{ __('moderation.workspace_filter') }}</summary>
        <form class="workspace-toolbar evidence-filters" method="get" action="{{ $links }}#visibility">
            <input type="hidden" name="month" value="{{ $month }}">
            @foreach($options as $key=>$choices)
                <x-form-field :name="'ev-'.$key" :label="$captions[$key] ?? $label($key)">
                    <select id="ev-{{ $key }}" name="{{ $key }}">
                        <option value="">{{ __('evidence.all') }}</option>
                        @foreach($choices as $code=>$name)
                            <option value="{{ $code }}" @selected(($filters[$key]??null)===$code)>{{ $name }}</option>
                        @endforeach
                    </select>
                </x-form-field>
            @endforeach
            @foreach(['from','to'] as $key)
                <x-form-field :name="'ev-'.$key" :label="$label($key).' · UTC'">
                    <input id="ev-{{ $key }}" type="date" min="1970-01-01" max="{{ now()->toDateString() }}" name="{{ $key }}" value="{{ $filters[$key]??'' }}">
                </x-form-field>
            @endforeach
            <x-form-field name="ev-version" :label="__('evidence.version')">
                <input id="ev-version" inputmode="numeric" name="version" pattern="0|[1-9][0-9]{0,15}" value="{{ $filters['version']??'' }}">
            </x-form-field>
            <button class="button" type="submit">{{ __('evidence.filter') }}</button>
            <a class="button button-secondary" href="{{ $links }}#visibility">{{ __('evidence.reset') }}</a>
        </form>
    </details>
    @if(count($observations['groups']))
        <div class="evidence-table" tabindex="0" role="region" aria-label="{{ __('evidence.title') }}">
            <table>
                <caption class="field-description">{{ __('evidence.note') }}</caption>
                <thead><tr>
                    @foreach(['engine','signal','count','source','confidence','observed_at'] as $field)
                        <th scope="col">{{ $label($field) }}{{ $field==='observed_at'?' · UTC':'' }}</th>
                    @endforeach
                </tr></thead>
                <tbody>
                    @foreach($observations['groups'] as $group)
                        <tr>
                            <th scope="row">{{ $label($group->engine) }}</th>
                            <td>{{ $label($group->signal) }}</td>
                            <td>{{ $group->amount }}</td>
                            <td>{{ $label($group->source) }}</td>
                            <td>{{ $label($group->source==='api'?'verified':'attested') }}</td>
                            <td>{{ $group->latest }}</td>
                        </tr>
                    @endforeach
                </tbody>
            </table>
        </div>
        <form class="workspace-toolbar" method="post" action="{{ route('moderation.growth.evidence.export', $evidenceParams) }}">
            @csrf
            <a class="button button-secondary" href="{{ route('moderation.growth',$evidenceParams+['details'=>1]) }}#visibility-details">{{ __('evidence.details') }}</a>
            <button class="button button-secondary" type="submit">{{ __('evidence.export') }}</button>
        </form>
    @endif
    @if($observations['details'])
        <div id="visibility-details">
            @foreach($observations['details'] as $detail)
                <article class="growth-country">
                    <div>
                        <strong>{{ $label($detail['engine']) }} · {{ $label($detail['signal']) }} {{ $detail['value'] }}</strong>
                        <p>{{ $label($detail['source']) }} · {{ $label($detail['confidence']) }}</p>
                        <time datetime="{{ $detail['observed_at'] }}">{{ $detail['observed_at'] }}</time>
                    </div>
                    <div>
                        <p>{{ $detail['locale'] }} · {{ $options['category'][$detail['category']] }} · {{ $label('version') }} {{ $detail['version'] }}</p>
                        <a dir="ltr" rel="noreferrer" href="{{ $detail['url'] }}">{{ $detail['url'] }}</a>
                    </div>
                </article>
            @endforeach
            <x-pagination :paginator="$observations['details']" fragment="visibility-details" />
        </div>
    @endif
    @include('moderation.evidence-import')
    <details id="visibility-issues" @if(isset($filters['problem']) || ($topIssue['priority']??9)<8) open @endif>
        <summary>{{ __('evidence.issues') }}</summary>
        <form class="workspace-toolbar" method="get" action="{{ $links }}#visibility-issues">
            @foreach(array_diff_key($evidenceParams,['locale'=>true]) as $filterName=>$selected)
                <input type="hidden" name="{{ $filterName }}" value="{{ $selected }}">
            @endforeach
            <x-form-field name="ev-problem" :label="__('evidence.problem')">
                <select id="ev-problem" name="problem">
                    <option value="">{{ __('evidence.all') }}</option>
                    @foreach($issueChoices as $key=>$name)
                        <option value="{{ $key }}" @selected(($filters['problem']??null)===$key)>{{ $name }}</option>
                    @endforeach
                </select>
            </x-form-field>
            <button type="submit" class="button button-secondary">{{ __('evidence.filter') }}</button>
        </form>
        <p class="field-description">{{ __('evidence.current') }}</p>
        @forelse($health['issues'] as $issue)
            <article class="growth-country">
                <strong>{{ $label($issue['type']) }}</strong>
                <span>{{ $issue['locale'] ?? '' }} {{ $issue['job'] ?? '' }} · {{ $issue['count'] }} · {{ $issue['checked_at'] ?? $unknown }}</span>
                @if($issue['url'] ?? null)
                    <a rel="noreferrer" href="{{ $issue['url'] }}">{{ $issue['url'] }}</a>
                @endif
            </article>
        @empty
            <p>{{ $unknown }}</p>
        @endforelse
    </details>
    @foreach(['categories'=>'category_gap','subtopics'=>'subtopic_gap'] as $key=>$gap)
        <details @if(isset($filters['language'])) open @endif>
            <summary>{{ $label($key) }} · {{ __('insights.gap') }} · {{ $health[$gap] }}</summary>
            <p class="field-description">{{ __('evidence.current') }}</p>
            @foreach(collect($health[$key])->groupBy('locale') as $lang=>$items)
                @if(!isset($filters['language']))
                    <a class="growth-country" href="{{ route('moderation.growth', ['language'=>$lang]+$evidenceParams) }}#visibility-{{ $key }}">{{ $coverage[$lang]['name'] }} · {{ $items->sum('gap') }}</a>
                @else
                    <div id="visibility-{{ $key }}">
                        @foreach($items as $item)
                            @php($topic = $options['category'][$item['category']].(empty($item['subtopic'])?'':' · '.$topicLabels->label($item['category'],$item['subtopic'],app()->getLocale())))
                            <div class="growth-country">
                                @if($item['url'])
                                    <a href="{{ $item['url'] }}" rel="noreferrer">{{ $topic }}</a>
                                @else
                                    <strong>{{ $topic }}</strong>
                                @endif
                                <span>{{ $label('count') }} / {{ $label('threshold') }} · {{ $item['count'] }} / {{ $item['threshold'] }} · {{ __('insights.gap') }} {{ $item['gap'] }}</span>
                            </div>
                        @endforeach
                    </div>
                @endif
            @endforeach
        </details>
    @endforeach
    <details>
        <summary>{{ __('growth.search_console') }} · {{ $month }}</summary>
        @foreach(['performance'=>__('growth.month'),'daily_summary'=>__('evidence.daily')] as $kind=>$caption)
            @php($metric = $health[$kind] ?? null)
            <h3>{{ $caption }} · {{ $metric['period'] ?? $month }}</h3>
            @if($metric && $metric['clicks'] !== null)
                <dl class="growth-stats">
                    @foreach(['clicks'=>__('growth.clicks'),'impressions'=>__('growth.impressions'),'ctr'=>'CTR','position'=>__('evidence.position'),'updated_at'=>__('growth.updated')] as $key=>$caption)
                        <div><dt>{{ $caption }}</dt><dd>{{ $metric[$key] === null ? $unknown : $metric[$key].($key==='ctr'?'%':'') }}</dd></div>
                    @endforeach
                </dl>
                @foreach(['incomplete','limited','delayed'] as $reason)
                    @if($metric[$reason]??false)
                        <p class="field-description">{{ $label($reason) }}</p>
                    @endif
                @endforeach
            @else
                <p>{{ $unknown }}</p>
            @endif
        @endforeach
        @if(count($health['daily']))
            <details>
                <summary>{{ __('evidence.daily') }} · {{ count($health['daily']) }}</summary>
                @foreach($health['daily'] as $day)
                    <article class="growth-country">
                        <strong>{{ $day['period'] }} · {{ $day['reporting_locales'] }}/{{ $day['expected_locales'] }}</strong>
                        <div>{{ __('growth.clicks') }} {{ $day['clicks'] }} · {{ __('growth.impressions') }} {{ $day['impressions'] }} · CTR {{ $day['ctr']===null ? $unknown : $day['ctr'].'%' }} · {{ __('evidence.position') }} {{ $day['position']??$unknown }}</div>
                        <div>
                            @foreach(['incomplete','limited','delayed'] as $flag)
                                @if($day[$flag])
                                    <span class="field-description">{{ $label($flag) }}</span>
                                @endif
                            @endforeach
                        </div>
                    </article>
                @endforeach
            </details>
        @endif
    </details>
</section>
