<?php

// Compile the same validation limits and dialog text used by Blade. No translated HTML.
return (static function (string $locale): array {
    $limits = config('lavbe.limits');
    $copy = [];
    foreach ([
        'guest' => [
            'write_title', 'write_anonymous', 'write_public_search_notice', 'write_body', 'write_body_hint',
            'characters_remaining', 'write_subject', 'content_language', 'content_language_hint',
            'topic_guide', 'write_options', 'author_name_label', 'author_name_hint', 'write_expectation',
            'write_share', 'write_similar', 'write_advice', 'draft_save_label', 'draft_clear',
            'draft_clear_short', 'draft_storage_note', 'draft_conflict', 'draft_retry_new', 'write_age', 'write_rules',
            'write_remember_device', 'write_submit', 'write_pending_title', 'write_pending_body',
            'write_signature_named', 'write_signature_anonymous', 'write_copy_code', 'write_copied', 'write_copy_manual',
            'write_owner_link', 'write_recovery_title', 'write_recovery_once', 'write_duplicate_title',
            'write_duplicate_body', 'write_conflict_body', 'write_unavailable', 'validation_title_required',
            'validation_body_required', 'validation_title_max', 'validation_body_max', 'validation_age_required',
            'content_language_invalid', 'validation_topic', 'validation_expectation', 'validation_refresh',
        ],
        'notebook' => ['leave', 'excess', 'keep_writing', 'leave_unsaved', 'draft_saved', 'draft_unavailable', 'draft_failed', 'sending', 'topic_optional'],
        'participation' => ['reviews_open'],
        'topics' => ['invalid'],
        'ui' => ['close', 'back'],
        'validation' => ['max.string', 'boolean', 'accepted'],
    ] as $group => $names) {
        foreach ($names as $name) {
            $key = $group.'.'.$name;
            if (! app('translator')->hasForLocale($key, $locale)) {
                throw new LogicException("Missing write label $key in $locale");
            }
            $copy[$name] = trans($key, [
                'limit' => $name === 'validation_title_max' ? $limits['confession_title'] : $limits['confession_body'],
                'max' => $limits['author_display_name'],
            ], $locale);
        }
    }
    if (substr_count($copy['write_age'], ':rules') !== 1) {
        throw new LogicException("Incomplete rules dialog in $locale");
    }

    return $copy + [
        'bodyLimit' => $limits['confession_body'],
        'titleLimit' => $limits['confession_title'],
        'authorLimit' => $limits['author_display_name'],
        'keyMin' => $limits['guest_idempotency_min'],
        'keyMax' => $limits['guest_idempotency'],
        'aliasLength' => config('lavbe.alias_suffix_characters'),
        'retention' => config('pwa.draft_retention_days') * 86400000,
    ];
})($locale);
