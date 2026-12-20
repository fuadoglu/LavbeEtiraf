<?php

use App\Support\Analytics\ExternalTags;
use App\Support\Analytics\PublicTraffic;
use App\Support\Analytics\UniqueReadCounter;

return (static function (string $locale): array {
    $texts = [];
    foreach ([
        'consent' => [
            'all_title', 'all_short', 'all_body', 'manage', 'allow_all', 'decline_all',
            'settings_title', 'settings_body', 'tracking_disabled', 'status_accepted', 'status_declined',
            'change_allow', 'change_decline', 'external_body', 'external_analytics', 'external_ads', 'allow', 'decline',
        ],
        'placements' => ['choices', 'accepted', 'declined', 'unset', 'traffic', 'notice'],
    ] as $group => $names) {
        foreach ($names as $name) {
            $path = $group.'.'.$name;
            if (! app('translator')->hasForLocale($path, $locale)) {
                throw new LogicException("Missing preference label $path in $locale");
            }
            $texts[$name] = trans($path, [], $locale);
        }
    }

    return $texts + [
        'enabled' => (bool) config('analytics.unique_read_tracking_enabled'),
        'days' => (int) config('analytics.reader_consent_days'),
        'batch' => (int) config('analytics.unique_read_cleanup_batch'),
        'batches' => (int) config('analytics.unique_read_cleanup_batches_per_run'),
        'cookies' => [
            'reads' => config('analytics.reader_consent_cookie_name'),
            'reader' => UniqueReadCounter::COOKIE_NAME,
            'analytics' => ExternalTags::ANALYTICS_COOKIE,
            'ads' => ExternalTags::ADS_COOKIE,
            'traffic' => PublicTraffic::COOKIE,
        ],
    ];
})($locale);
