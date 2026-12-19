<?php

return [
    'share_image' => ['path' => 'icons/lavbe-feather-512.png', 'width' => 512, 'height' => 512],
    'category_min_public_items' => 5,
    'subtopic_min_public_items' => 5,
    'topic_demand_enabled' => (bool) env('SEARCH_CONSOLE_TOPICS', false),
    'topic_demand_row_limit' => 500,
    'topic_demand_min_impressions' => 5,
    'sitemap_max_urls' => 50000,
    'sitemap_reserved_urls' => 32,
    'sitemap_read_batch' => 500,
    'sitemap_read_batch_max' => 1000,
    'robots_cache_seconds' => 3600,
    'indexnow_key_cache_seconds' => 3600,
];
