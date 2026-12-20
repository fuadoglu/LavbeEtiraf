{{ match ($provider['code']) {
    'ok' => __('moderation.workspace_enabled'),
    'off' => __('insights.off'),
    'unconfigured' => __('insights.unconfigured'),
    'denied' => __('insights.denied'),
    'quota' => __('insights.quota'),
    'late' => __('growth.late'),
    'failed' => __('growth.failed'),
    default => $unknown,
} }}
