<?php

use Illuminate\Support\Carbon;

$detail = [];
foreach ([
    'participation' => [
        'unique_reads', 'public_comments', 'support_count', 'continuation_heading', 'continuation_label', 'continuation_confirm', 'continuation_pending', 'response_pending', 'share_copied', 'share_confession',
        'share_copy_hint', 'recommended_heading', 'comments_heading', 'comments_empty', 'comments_closed', 'author_response',
        'comment_replies_count', 'comment_reply', 'comment_label', 'comment_age_notice', 'comment_submit', 'comment_pending', 'comment_recovery',
        'comment_recovery_note', 'comment_reaction', 'comment_reaction_remove', 'manage_comment', 'comment_state', 'withdraw_comment_confirm', 'withdraw_comment', 'remember_device', 'recover_comment',
    ],
    'lavbe' => ['previous', 'next', 'untitled_confession'],
    'reports' => ['report_action', 'report_comment', 'community_title', 'legal_title', 'back_to_story'],
    'automation' => ['question_label'],
    'guest' => ['write_expectation', 'write_share', 'write_similar', 'write_advice', 'write_recovery_success', 'write_recovery_once', 'write_recover_submit'],
    'ui' => ['request_failed', 'close', 'back'],
] as $group => $names) {
    foreach ($names as $name) {
        $path = $group.'.'.$name;
        if (! app('translator')->hasForLocale($path, $locale)) {
            throw new LogicException("Missing public detail label $path in $locale");
        }
        $detail[$name] = trans($path, [], $locale);
    }
}

return $detail + [
    'states' => trans('state', [], $locale),
    'keyLength' => config('lavbe.limits.idempotency_key'),
    'codeMin' => config('lavbe.limits.recovery_code_min'),
    'codeMax' => config('lavbe.limits.recovery_code'),
    'aliasLength' => config('lavbe.alias_suffix_characters'),
    'months' => array_map(fn ($m) => Carbon::create(2026, $m, 15)->locale($locale)->translatedFormat('F'), range(1, 12)),
    'comments' => config('lavbe.pagination.comments'),
    'replies' => config('lavbe.pagination.comment_replies'),
    'preview' => config('lavbe.pagination.comment_reply_preview'),
    'continuations' => config('lavbe.pagination.continuations'),
    'titleLength' => config('lavbe.public_title_excerpt'),
    'continuationLength' => config('lavbe.limits.continuation_body'),
    'responseLength' => config('lavbe.limits.response_body'),
    'commentLength' => config('lavbe.limits.comment_body'),
    'pool' => config('lavbe.recommendation_pool_per_category'),
    'recommendations' => config('lavbe.recommendation_count'),
    'related' => config('lavbe.recommendation_related_categories'),
    'history' => config('lavbe.recommendation_session_story_limit'),
    'weight' => config('feed.recommendation_support_weight'),
    'readPrior' => config('feed.recommendation_read_prior'),
    'supportPrior' => config('feed.recommendation_support_prior'),
];
