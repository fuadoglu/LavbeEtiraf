<?php

return [
    'max_upload_kb' => 16,
    'job_tolerance_minutes' => [
        'search_console' => 28 * 60,
        'search_sitemap' => 2 * 60,
        'search_inspect' => 26 * 60,
        'indexnow' => 5,
        'heartbeat' => 5,
        'ai_generation' => 35,
        'ai_review' => 5,
        'adsense' => 35 * 24 * 60,
        'costs' => 35 * 24 * 60,
        'cache' => 26 * 60,
        'readers' => 26 * 60,
        'retention' => 26 * 60,
    ],
    'restore_checked_on' => env('LAVBE_LAST_RESTORE_CHECK'),
    'seo_timeout_seconds' => 10,
    'seo_delay_ms' => 250,
];
