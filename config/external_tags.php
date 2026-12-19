<?php

return [
    'excluded_ad_locales' => ['az', 'ru'],
    'ready' => filter_var(env('LAVBE_EXTERNAL_TAGS_READY', false), FILTER_VALIDATE_BOOLEAN),
    'cookiebot_domain_group' => env('LAVBE_COOKIEBOT_DOMAIN_GROUP'),
    'feed_after' => 5,
    'feed_check_minutes' => 30,
    'aggregate_traffic' => filter_var(env('LAVBE_AGGREGATE_TRAFFIC', false), FILTER_VALIDATE_BOOLEAN),
];
