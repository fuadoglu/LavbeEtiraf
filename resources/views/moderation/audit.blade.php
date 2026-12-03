@extends('layouts.app')
@section('title', __('moderation.audit_title'))

@php
    $typeLabels = [
        'confession' => 'queue_title', 'comment' => 'participation_queue', 'continuation' => 'pending_continuations',
        'response' => 'pending_author_responses', 'report_group' => 'reports_queue', 'appeal' => 'appeals_queue',
        'moderator_grant' => 'grant_title', 'site_setting' => 'settings_title', 'staff_bulk_import' => 'bulk_title',
        'staff_profile' => 'profile_title',
    ];
    $decisionLabels = [
        'assignment_claim' => 'assignment_claim', 'assignment_release' => 'assignment_release',
        'approve' => 'approve', 'request_changes' => 'request_changes', 'reject' => 'reject',
        'hide' => 'hide', 'restore' => 'restore', 'terminal_delete' => 'terminal_delete',
        'grant' => 'grant_title', 'revoke' => 'grant_revoke', 'update_settings' => 'settings_saved',
        'change_profile_name' => 'profile_name', 'change_profile_email' => 'profile_email', 'change_profile_password' => 'profile_password',
        'bulk_publish' => 'bulk_title', 'ads_eligible' => 'ads_mark_eligible', 'ads_ineligible' => 'ads_mark_ineligible',
    ];
@endphp

@section('content')
    <x-moderation-shell :title="__('moderation.audit_title')">
        <form class="workspace-toolbar workspace-toolbar--cases" method="get" action="{{ route('moderation.audit', ['locale' => request()->route('locale')]) }}">
            <x-form-field :label="__('moderation.topic')" name="type">
                <select id="type" name="type">
                    <option value="">—</option>
                    @foreach($types as $entryType)
                        <option value="{{ $entryType }}" @selected($type === $entryType)>{{ __('moderation.'.$typeLabels[$entryType]) }}</option>
                    @endforeach
                </select>
            </x-form-field>
            <button type="submit" class="button button-secondary">{{ __('lavbe.search_submit') }}</button>
        </form>
        <div class="moderation-list">
            @forelse($entries as $entry)
                <article class="moderation-card moderation-audit-entry">
                    <div class="moderation-card-meta">
                        <time datetime="{{ $entry->created_at->toAtomString() }}">{{ $entry->created_at->translatedFormat('d M Y H:i') }}</time>
                        <span>{{ isset($typeLabels[$entry->target_type]) ? __('moderation.'.$typeLabels[$entry->target_type]) : $entry->target_type }}</span>
                        <span>#{{ $entry->target_key }}</span>
                    </div>
                    <h2>{{ isset($decisionLabels[$entry->decision]) ? __('moderation.'.$decisionLabels[$entry->decision]) : str_replace('_', ' ', $entry->decision) }}</h2>
                    @if($entry->previous_state || $entry->new_state || $entry->reason_code || $entry->actor_user_id)
                    <dl class="moderation-facts">
                        @if($entry->previous_state || $entry->new_state)<div><dt>{{ __('moderation.state') }}</dt><dd>{{ $entry->previous_state ?: '—' }} → {{ $entry->new_state ?: '—' }}</dd></div>@endif
                        @if($entry->reason_code)<div><dt>{{ __('moderation.reason_code') }}</dt><dd>{{ $entry->reason_code }}</dd></div>@endif
                        @if($entry->actor_user_id)<div><dt>{{ __('moderation.audit_actor') }}</dt><dd>#{{ $entry->actor_user_id }}</dd></div>@endif
                    </dl>
                    @endif
                </article>
            @empty
                <x-moderation-empty>{{ __('moderation.workspace_empty') }}</x-moderation-empty>
            @endforelse
        </div>
        <x-pagination :paginator="$entries" />
    </x-moderation-shell>
@endsection
