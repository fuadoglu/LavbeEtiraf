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
        'hide_report' => 'hide_reported_content', 'dismiss_report' => 'dismiss_report',
        'restore_appeal' => 'restore_appealed_content', 'uphold_appeal' => 'uphold_appeal',
    ];
    $typeName = static fn ($type) => match ($type) {
        'calendar' => __('calendar.title'),
        'production_rule' => __('automation.rules'), 'production_task' => __('automation.drafts'),
        default => isset($typeLabels[$type]) ? __('moderation.'.$typeLabels[$type]) : $type,
    };
    $statusName = static fn ($state) => match($state) {
        'scheduled', 'published', 'cancelled', 'blocked' => __('calendar.'.$state),
        'approved','public' => __('moderation.state_public'),
        'unpublished','pending' => __('automation.pending'),
        'hidden' => __('moderation.state_hidden'),
        'withdrawn' => __('moderation.state_withdrawn'),
        'rejected' => __('moderation.reject'),
        'changes_requested' => __('moderation.request_changes'),
        default => $state && Lang::has('automation.'.$state) ? __('automation.'.$state) : ($state ?: '—'),
    };
    $decisionName = static fn ($action) => match (true) {
        $action === 'set_subtopic' => __('topic_tools.label'),
        in_array($action, ['scheduled', 'published', 'cancelled', 'blocked'], true) => __('calendar.'.$action),
        $action === 'sample_ok' => __('automation.sample_ok'),
        $action === 'automation_stop' => __('automation.stop'),
        $action === 'automation_change' => __('automation.controls_saved'),
        $action === 'production_rule' => __('automation.rules'),
        str_starts_with($action, 'production_') => $statusName(substr($action, 11)),
        (bool) preg_match('/^(approve|reject|hide|restore)_(comment|response|continuation)$/D', $action) =>
            __('moderation.'.strstr($action,'_',true)).' · '.__('panel.'.substr(strstr($action,'_'),1)),
        in_array($action, ['close_appeal', 'close_report'], true) => __('staffflow.close'),
        isset($decisionLabels[$action]) => __('moderation.'.$decisionLabels[$action]),
        default => str_replace('_', ' ', $action),
    };
@endphp

@section('content')
    <x-moderation-shell :title="__('moderation.audit_title')">
        <x-moderation-filters class="workspace-toolbar--wide" :action="route('moderation.audit', ['locale' => request()->route('locale')])" :submit="__('lavbe.search_submit')">
            <x-form-field :label="__('moderation.topic')" name="type">
                <select id="type" name="type">
                    <option value="">—</option>
                    @foreach($types as $entryType)
                        <option value="{{ $entryType }}" @selected($type === $entryType)>{{ $typeName($entryType) }}</option>
                    @endforeach
                </select>
            </x-form-field>
            <x-form-field name="decision" :label="__('moderation.decision')">
                <select id="decision" name="decision">
                    <option value="">—</option>
                    @foreach($decisions as $decision)
                        <option value="{{ $decision }}" @selected(($filters['decision'] ?? '') === $decision)>{{ $decisionName($decision) }}</option>
                    @endforeach
                </select>
            </x-form-field>
            <x-form-field name="actor" :label="__('moderation.audit_actor').' #'" >
                <input type="number" min="1" id="actor" name="actor" value="{{ $filters['actor'] ?? '' }}">
            </x-form-field>
            <x-form-field name="target" :label="__('staffflow.case')">
                <input type="text" id="target" name="target" maxlength="36" value="{{ $filters['target'] ?? '' }}">
            </x-form-field>
            @foreach(['from', 'until'] as $field)
                <x-form-field :name="$field" :label="__('staffflow.'.$field)">
                    <input type="date" id="{{ $field }}" name="{{ $field }}" value="{{ $filters[$field] ?? '' }}">
                </x-form-field>
            @endforeach
        </x-moderation-filters>
        <x-moderation-results :paginator="$entries">
            {{ $type !== '' ? $typeName($type) : __('moderation.assignment_all') }}
            @if(!empty($filters['decision'])) · {{ $decisionName($filters['decision']) }} @endif
        </x-moderation-results>
        <div class="moderation-list">
            @forelse($entries as $entry)
                <article class="moderation-card moderation-audit-entry">
                    <div class="moderation-card-meta">
                        <time datetime="{{ $entry->created_at->toAtomString() }}">{{ $entry->created_at->translatedFormat('d M Y H:i') }}</time>
                        <span>{{ $typeName($entry->target_type) }}</span>
                        <span>#{{ $entry->target_key }}</span>
                    </div>
                    <h2>{{ $decisionName($entry->decision) }}</h2>
                    @if(in_array($entry->grant_snapshot['role'] ?? null, ['system','automation'],true))
                        <p class="moderation-card-meta">{{ __('automation.system') }} · {{ $entry->grant_snapshot['model'] ?? '' }} · {{ $entry->grant_snapshot['policy'] ?? '' }}</p>
                    @endif
                    @if($entry->target_type === 'staff_bulk_import' && isset($entry->grant_snapshot['published']))
                        <p>{{ __('moderation.bulk_published', ['count' => $entry->grant_snapshot['published']]) }}
                            {{ __('staffflow.skipped', ['count' => $entry->grant_snapshot['skipped']]) }}
                        </p>
                    @endif
                    @if($entry->previous_state || $entry->new_state || $entry->reason_code || $entry->actor_user_id)
                    <dl class="moderation-facts">
                        @if($entry->previous_state || $entry->new_state)<div><dt>{{ __('moderation.state') }}</dt><dd>{{ $statusName($entry->previous_state) }} → {{ $statusName($entry->new_state) }}</dd></div>@endif
                        @if($entry->reason_code)<div><dt>{{ __('moderation.reason_code') }}</dt><dd>{{ Lang::has('moderation.reason_'.$entry->reason_code) ? __('moderation.reason_'.$entry->reason_code) : $entry->reason_code }}</dd></div>@endif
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
