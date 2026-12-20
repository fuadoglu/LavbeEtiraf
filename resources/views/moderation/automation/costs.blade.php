@php
    $estimate = static fn ($value) => $value === null ? '—' : number_format($value / \App\Support\Automation\Budget::MICROCENTS, 4, '.', ' ');
@endphp
<section class="moderation-panel">
    <header class="moderation-panel-heading">
        <h2>{{ __('ai_budget.estimate') }} · {{ $month['month'] }}</h2>
        <span class="moderation-pill">{{ __('automation.cents') }}</span>
    </header>
    <p class="field-description">{{ __('ai_budget.estimate_hint') }}</p>
    @if($costs->isNotEmpty())
        <dl class="studio-stats">
            <div><dt>{{ __('ai_budget.committed') }}</dt><dd>{{ $estimate($costs->sum('committed')) }}</dd></div>
            <div><dt>{{ __('automation.published') }} · {{ __('automation.confession') }}</dt><dd>{{ $costs->sum('published') }}</dd></div>
            <div><dt>{{ __('ai_budget.unit') }}</dt><dd>{{ $estimate(\App\Support\Automation\Budget::unitCost($costs)) }}</dd></div>
        </dl>
    @endif
    @if($outcomes->isNotEmpty())
        <h3>{{ __('automation.quality') }}</h3>
        @foreach($outcomes as $outcome)
            <details class="studio-brief">
                <summary>{{ $languages[$outcome->locale] }} · {{ __('automation.'.$outcome->kind) }} · {{ __('automation.published') }} {{ $outcome->published }}/{{ $outcome->attempts }}</summary>
                <div>
                    <dl class="studio-stats">
                        @foreach(['published' => 'automation.published','rejected' => 'state.rejected','unfinished' => 'ai_budget.unrated_tasks','skipped' => 'automation.skipped','failed' => 'automation.failed','expired' => 'automation.expired','withdrawn' => 'automation.withdrawn'] as $field => $label)
                            <div><dt>{{ __($label) }}</dt><dd>{{ $outcome->$field }}</dd></div>
                        @endforeach
                    </dl>
                    <p class="field-description">{{ __('ai_budget.flagged') }} · {{ $outcome->flagged }}</p>
                </div>
            </details>
        @endforeach
    @endif
    @forelse($costs as $code => $summary)
        <details class="studio-brief">
            <summary>{{ $languages[$code] }} · {{ __('ai_budget.estimate') }} {{ $estimate($summary['estimate']) }}</summary>
            <div>
                <dl class="studio-stats">
                    @foreach(['calls', 'committed', 'published', 'unit'] as $metric)
                        <div>
                            <dt>{{ __($metric === 'published' ? 'automation.published' : 'ai_budget.'.$metric) }}</dt>
                            <dd>{{ in_array($metric,['unit','committed'],true) ? $estimate($summary[$metric]) : $summary[$metric] }}</dd>
                        </div>
                    @endforeach
                </dl>
                @foreach($summary['rows'] as $row)
                    <div class="studio-log">
                        <div>
                            <strong>{{ __('automation.'.$row->kind) }} · {{ __('automation.'.$row->purpose) }} × {{ $row->calls }}</strong>
                            <small>
                                {{ __('automation.'.$row->status) }}
                                @if($row->duration !== null) · {{ __('ai_budget.duration') }} {{ round($row->duration) }} @endif
                                @if($row->outcome) · {{ __('automation.'.$row->outcome) }} @endif
                                @if($row->editor_assessment) · {{ __('ai_budget.'.$row->editor_assessment) }} @endif
                            </small>
                        </div>
                        <span>
                            {{ __('ai_budget.estimate') }} {{ $estimate($row->estimate) }}
                            <small>{{ __('ai_budget.reserved') }} {{ $row->reserved }}</small>
                        </span>
                    </div>
                @endforeach
            </div>
        </details>
    @empty
        <x-moderation-empty compact>{{ __('moderation.workspace_empty') }}</x-moderation-empty>
    @endforelse
</section>
