<?php

return [
    'page_size' => 12,
    'week_timezone' => env('LAVBE_FEED_WEEK_TIMEZONE', 'Asia/Baku'),
    'support_weight' => 1,
    'commenter_weight' => 2,
    'recommendation_support_weight' => 0.75,
    'recommendation_support_prior' => 5,
    'recommendation_read_prior' => 50,
];
