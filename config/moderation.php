<?php

return [
    'mfa_key' => env('MODERATOR_MFA_KEY', ''),
    'allow_bootstrap' => (bool) env('LAVBE_ALLOW_ADMIN_BOOTSTRAP', false),
    'local_skip_mfa' => (bool) env('MODERATOR_LOCAL_SKIP_MFA', false),
    'mfa_fresh_seconds' => 300,
    'bulk' => ['max_rows' => 25, 'max_bytes' => 650_000, 'preview_minutes' => 20, 'attempts_per_minute' => 8],
    'profile' => ['email_code_digits' => 8, 'email_code_minutes' => 10, 'attempts_per_minute' => 8, 'bcrypt_password_bytes' => 72],
    'totp_period_seconds' => 30,
    'totp_window' => 1,
];
