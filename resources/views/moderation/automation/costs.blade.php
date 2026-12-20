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
