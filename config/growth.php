<?php

return [
    'max_upload_kb' => 16,
    'job_tolerance_minutes' => [
        'indexnow' => 5,
        'cache' => 26 * 60,
        'readers' => 26 * 60,
        'retention' => 26 * 60,
    ],
    'restore_checked_on' => env('LAVBE_LAST_RESTORE_CHECK'),
    'seo_timeout_seconds' => 10,
    'seo_delay_ms' => 250,
];
