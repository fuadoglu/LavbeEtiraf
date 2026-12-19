<?php

return [
    'excluded_ad_locales' => ['az', 'ru'],
    'ready' => filter_var(env('LAVBE_EXTERNAL_TAGS_READY', false), FILTER_VALIDATE_BOOLEAN),
];
