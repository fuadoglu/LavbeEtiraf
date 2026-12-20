<?php

// Used only by the manual, read-only webmaster evidence command.
return [
    'bing' => [
        'enabled' => env('BING_WEBMASTER_ENABLED', false),
        'token' => env('BING_WEBMASTER_TOKEN'),
        'max_stories' => 5,
    ],
    'yandex' => [
        'enabled' => env('YANDEX_WEBMASTER_ENABLED', false),
        'token' => env('YANDEX_WEBMASTER_TOKEN'),
        'user_id' => env('YANDEX_WEBMASTER_USER_ID'),
        'host_id' => env('YANDEX_WEBMASTER_HOST_ID'),
    ],
    'connect_seconds' => 3,
    'timeout_seconds' => 7,
    'response_bytes' => 1048576,
];
