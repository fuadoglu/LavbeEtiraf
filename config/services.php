<?php

return [

    'search_console' => [
        'verification' => env('GOOGLE_SITE_VERIFICATION'),
        'automation' => (bool) env('SEARCH_CONSOLE_AUTOMATION', false),
        'daily' => (bool) env('SEARCH_CONSOLE_DAILY', false),
        'submit_sitemap' => (bool) env('SEARCH_CONSOLE_SUBMIT_SITEMAP', false),
        'client_id' => env('SEARCH_CONSOLE_CLIENT_ID'),
        'client_secret' => env('SEARCH_CONSOLE_CLIENT_SECRET'),
        'refresh_token' => env('SEARCH_CONSOLE_REFRESH_TOKEN'),
        'property' => env('SEARCH_CONSOLE_PROPERTY'),
        'token' => env('SEARCH_CONSOLE_ACCESS_TOKEN'),
        'analytics_url' => 'https://www.googleapis.com/webmasters/v3/sites/',
        'inspection_url' => 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect',
        'inspection_limit' => (int) env('SEARCH_CONSOLE_INSPECTION_LIMIT', 100),
    ],

    'indexnow' => [
        'key' => env('INDEXNOW_KEY'),
        'max_attempts' => (int) env('INDEXNOW_MAX_ATTEMPTS', 8),
        'endpoint' => env('INDEXNOW_ENDPOINT', 'https://api.indexnow.org/indexnow'),
    ],

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Resend, Postmark, AWS, and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

];
