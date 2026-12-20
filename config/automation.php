<?php

// Reject partial amounts and boolean environment values instead of casting them to a positive price.
$cents = static fn (mixed $value): int => is_int($value) || is_string($value)
    ? (filter_var($value, FILTER_VALIDATE_INT, ['options' => ['min_range' => 0, 'max_range' => 4294967295]]) ?: 0)
    : 0;

return [
    'enabled' => env('LAVBE_AI_ENABLED', false),
    'notice_since' => env('LAVBE_AI_NOTICE_SINCE'),
    'privacy_approved' => env('LAVBE_AI_PRIVACY_APPROVED', false),
    'auto_publish' => env('LAVBE_AI_ALLOW_PUBLISH', false),
    'auto_approve' => env('LAVBE_AI_ALLOW_APPROVE', false),
    'key' => env('LAVBE_AI_API_KEY', ''),
    'model' => env('LAVBE_AI_MODEL', ''),
    // Standard text rates in US cents per million tokens, keyed by provider model ID.
    'story_profiles' => [
        'gpt-6.3-astra' => ['input' => 800, 'output' => 4000, 'effort' => 'low'],
    ],
    'profiles' => [
        'gpt-5.4-mini-2026-03-17' => ['input' => 75, 'output' => 450],
        'gpt-5.4-nano-2026-03-17' => ['input' => 20, 'output' => 125],
    ],
    'policy' => env('LAVBE_AI_POLICY', 'lavbe-v1'),
    'endpoint' => 'https://api.openai.com/v1/responses',
    'input_cents_per_million' => $cents(env('LAVBE_AI_INPUT_CENTS_PER_MILLION', 0)),
    'output_cents_per_million' => $cents(env('LAVBE_AI_OUTPUT_CENTS_PER_MILLION', 0)),
    'max_daily_cents' => $cents(env('LAVBE_AI_MAX_DAILY_CENTS', 1000)),
    'max_monthly_cents' => $cents(env('LAVBE_AI_MAX_MONTHLY_CENTS', 0)),
    'max_output_tokens' => ['generate' => 2200, 'review' => 350, 'quality' => 350],
    'timeout' => 18,
    // Keep room for the quality pass within one shared-host cron tick.
    'story_timeout' => max(1, min(32, (int) env('LAVBE_AI_STORY_TIMEOUT', 30))),
    'production' => [
        'timezone' => env('LAVBE_FEED_WEEK_TIMEZONE', 'Asia/Baku'),
        'daily_limit' => (int) env('LAVBE_AI_DAILY_LIMIT', 25),
        'daily_min_percent' => (int) env('LAVBE_AI_DAILY_MIN_PERCENT', 70),
        'batch' => (int) env('LAVBE_AI_BATCH', 3),
        'max_target' => 25,
    ],
];
