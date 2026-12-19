@php
    $started = $group->review_started_at ?? $group->first_reported_at;
    $hours = config('moderation.review_hours.'.$group->priority);
    $deadline = $started->addHours($hours);
@endphp
@if($group->urgent_reason)<strong>{{ __('reports.reason_'.$group->urgent_reason) }}</strong>@endif
<time datetime="{{ $started->toAtomString() }}">{{ $started->translatedFormat('d M Y H:i') }}</time>
@if($group->status === 'pending')
    <span @class(['panel-urgent' => $deadline->isPast()])>
        {{ __('panel.due') }} · <time datetime="{{ $deadline->toAtomString() }}">{{ $deadline->translatedFormat('d M H:i') }}</time>
    </span>
@endif
