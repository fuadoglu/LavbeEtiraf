@props(['case', 'kind'])

@php
    $member = auth()->user();
    $assigned = $case->staff_assignee_id !== null;
    $mine = $assigned && (int) $case->staff_assignee_id === $member->id;
    $canRelease = $mine || ($assigned && $member->moderatorGrants()
        ->where('role', 'admin')->where('locale', '*')->where('is_active', true)->whereNull('revoked_at')->exists());
@endphp

<div class="workspace-assignment">
    <div>
        <span>{{ __('moderation.assignment') }}</span>
        <strong>{{ $assigned ? $case->staffAssignee?->name : __('moderation.assignment_unassigned') }}</strong>
    </div>
    @if(!$assigned || $canRelease)
        <form method="post" action="{{ route('moderation.assignment', ['locale' => request()->route('locale'), 'kind' => $kind, 'caseId' => $case->id] + \App\Support\Moderation\StaffDestination::safeQuery(request()->route()->getName(), request()->query())) }}">
            @csrf
            <button type="submit" name="assignment" value="{{ $assigned ? 'release' : 'claim' }}" class="button button-secondary">
                {{ __($assigned ? 'moderation.assignment_release' : 'moderation.assignment_claim') }}
            </button>
        </form>
    @endif
</div>
