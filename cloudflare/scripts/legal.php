<?php

// The laboratory has no approved operator notice or real contact binding.
return (static function (string $locale): array {
    foreach (['terms', 'community', 'privacy', 'cookies', 'illegal_content', 'data_request', 'operator'] as $page) {
        $key = 'legal.'.$page;
        $copy = trans($key, [], $locale);
        if (! app('translator')->hasForLocale($key, $locale) || ! isset($copy['title'], $copy['body'])
            || ($page !== 'operator' && empty($copy['sections']))) {
            throw new LogicException("Missing $key page in $locale");
        }
    }
    $key = 'consent.preference_cookie_notice';
    if (! app('translator')->hasForLocale($key, $locale)) {
        throw new LogicException("Missing $key in $locale");
    }

    return ['preference' => trans($key, ['consent_days' => config('analytics.reader_consent_days')], $locale)];
})($locale);
