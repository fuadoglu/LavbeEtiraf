<?php

return [
    'review_hours' => ['urgent' => 4, 'normal' => 24, 'legal' => 24],
    'lookup_minutes' => 20,
    'invitation_minutes' => 30,
    'mfa_key' => env('MODERATOR_MFA_KEY', ''),
    'allow_bootstrap' => (bool) env('LAVBE_ALLOW_ADMIN_BOOTSTRAP', false),
    'local_skip_mfa' => (bool) env('MODERATOR_LOCAL_SKIP_MFA', false),
    'mfa_session_hours' => 8,
    'staff_trusted_browser_days' => 30,
    'mfa_fresh_seconds' => 300,
    'calendar' => ['days' => 90, 'batch' => 20, 'attempts' => 3, 'grace_minutes' => 60],
    'bulk' => [
        'max_rows' => 25,
        'max_bytes' => 650_000,
        'preview_minutes' => 20,
        'attempts_per_minute' => 8,
        'quick_counts' => [10, 25],
        'length_bands' => [
            'short' => [80, 250, 20],
            'medium' => [251, 650, 36],
            'wide' => [651, 1400, 28],
            'long' => [1401, 3200, 16],
        ],
    ],
    'profile' => ['email_code_digits' => 8, 'email_code_minutes' => 10, 'attempts_per_minute' => 8],
    'totp_period_seconds' => 30,
    'totp_window' => 1,
];
