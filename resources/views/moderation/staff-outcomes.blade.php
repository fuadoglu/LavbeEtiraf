@php($staffOutcomes = app(\App\Support\Moderation\StaffOutcomes::class)->forMonth($month))
<section class="moderation-panel growth-panel" id="staff-outcomes">
    <header class="moderation-panel-heading">
        <h2>{{ __('staff_outcomes.title') }} · {{ $month }} UTC</h2>
    </header>
    <p class="field-description">{{ __('staff_outcomes.scope') }}</p>
    @forelse($staffOutcomes as $staffResult)
        <article class="growth-country">
            <header>
                <strong>{{ $staffResult->staff ? '#'.$staffResult->staff : __('moderation.assignment_unassigned') }}</strong>
            </header>
            <dl class="growth-stats">
                @if($staffResult->staff)
                    <div><dt>{{ __('staff_outcomes.review') }}</dt><dd>{{ $staffResult->review }}</dd></div>
                    <div><dt>{{ __('staff_outcomes.mean_seconds') }}</dt><dd>{{ $staffResult->mean_seconds === null ? __('growth.unknown') : number_format($staffResult->mean_seconds / 60, 1) }}</dd></div>
                    @foreach(['report', 'uphold_appeal', 'restore_appeal', 'close_appeal'] as $metric)
                        <div><dt>{{ __('staff_outcomes.'.$metric) }}</dt><dd>{{ $staffResult->$metric }}</dd></div>
                    @endforeach
                @endif
                <div><dt>{{ __('staff_outcomes.overdue') }}</dt><dd>{{ $staffResult->overdue }}</dd></div>
            </dl>
        </article>
    @empty
        <p>{{ __('growth.unknown') }}</p>
    @endforelse
    <x-pagination :paginator="$staffOutcomes" fragment="staff-outcomes" />
</section>
