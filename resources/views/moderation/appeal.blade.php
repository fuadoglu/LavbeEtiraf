@extends('layouts.app')

@section('title', __('moderation.open_appeal'))

@section('content')
    @php($back = \App\Support\Moderation\StaffDestination::safeQuery('moderation.appeals', (array) request()->query('back', [])))
    <x-moderation-shell :title="__('moderation.open_appeal')">
        <x-slot:back>
            <a href="{{ route('moderation.appeals', ['locale' => request()->route('locale')] + $back) }}"><x-icon name="arrow-left" class="icon-small" />{{ __('moderation.appeals_queue') }}</a>
        </x-slot:back>
        @if($appeal->status === 'pending')
            <x-moderation-assignment :case="$appeal" kind="appeal" />
        @endif
        <div class="moderation-detail-grid">
            <div class="moderation-content-column">
                @include('moderation._case-content')
                <article class="moderation-submission">
                    <strong>{{ __('reports.appeal_details') }}</strong>
                    <p>{{ $appeal->details }}</p>
                </article>
            </div>
            <section class="moderation-decision-panel" aria-labelledby="appeal-decision-heading">
                <h2 id="appeal-decision-heading">{{ __('moderation.decision') }}</h2>
                @if($appeal->status === 'pending')
                <form class="moderation-decision-form" method="post" action="{{ route('moderation.appeals.decide', ['locale' => request()->route('locale'), 'appealId' => $appeal->id, 'back' => $back]) }}">
                    @csrf
                    <input type="hidden" name="expected_appeal_lock_version" value="{{ $appeal->lock_version }}">
                    <input type="hidden" name="expected_parent_lock_version" value="{{ $appeal->confession->lock_version }}">
                    <input type="hidden" name="expected_target_lock_version" value="{{ $target->lock_version }}">
                    <input type="hidden" name="revision_id" value="{{ $target->public_revision_id ?? 0 }}">
                    <input type="hidden" name="idempotency_key" value="{{ \App\Support\Security\IdempotencyKey::generate() }}">
                    <x-form-field :label="__('moderation.reason_code')" name="reason_code">
                        <select id="reason_code" name="reason_code" @if($errors->has('reason_code')) aria-describedby="reason_code-description" @endif aria-invalid="{{ $errors->has('reason_code') ? 'true' : 'false' }}" required>
                            <option value="">—</option>
                            @foreach(['privacy','harassment','threat','spam','explicit','legal','other'] as $reason)<option value="{{ $reason }}">{{ __('moderation.reason_'.$reason) }}</option>@endforeach
                        </select>
                    </x-form-field>
                    <div class="moderation-actions moderation-decision-actions">
                        @if($superseded)
                            <button class="button button-primary" name="decision" value="close">{{ __('staffflow.close') }}</button>
                        @else
                        <button class="button button-secondary" name="decision" value="uphold">{{ __('moderation.uphold_appeal') }}</button>
                        <button class="button button-primary" name="decision" value="restore">{{ __('moderation.restore_appealed_content') }}</button>
                        @endif
                    </div>
                </form>
                @else
                    <x-status>{{ __('moderation.state_closed') }}</x-status>
                @endif
            </section>
        </div>
    </x-moderation-shell>
@endsection
