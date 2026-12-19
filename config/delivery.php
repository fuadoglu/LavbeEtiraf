<?php

return [
    'indexnow' => [
        // Receivers listed by https://www.indexnow.org/faq share submissions with one another.
        'endpoints' => [
            'https://api.indexnow.org/indexnow',
            'https://indexnow.amazonbot.amazon/indexnow',
            'https://www.bing.com/indexnow',
            'https://searchadvisor.naver.com/indexnow',
            'https://search.seznam.cz/indexnow',
            'https://yandex.com/indexnow',
            'https://indexnow.yep.com/indexnow',
        ],
        'update_interval_seconds' => 300,
        'batch_size' => 100,
        'batch_max' => 500,
        'connect_timeout_seconds' => 3,
        'timeout_seconds' => 8,
        'claim_seconds' => 120,
        'retry_initial_seconds' => 60,
        'retry_max_seconds' => 21600,
        'retry_exponent_max' => 8,
    ],
];
