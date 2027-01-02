<?php

use App\Support\Analytics\ConsentChoice;

// Resolve only labels that the reader uses. No fallback language is allowed in a build.
return (static function (string $locale): array {
    $copy = [
        'choices' => array_column(ConsentChoice::cases(), 'value'),
        'retryTerms' => config('lavbe.search_retries'),
    ];
    foreach ([
        'lavbe' => [
            'search_topic_filter', 'search_label', 'search_submit', 'search_limit', 'search_hint',
            'search_results', 'search_empty', 'search_retry_hint', 'browse_topics',
            'suggested_topic', 'try_search', 'previous', 'next',
        ],
        'topics' => ['label', 'choose_parent', 'automatic'],
        'guest' => ['write_topic'],
    ] as $group => $names) {
        foreach ($names as $name) {
            $key = $group.'.'.$name;
            if (! app('translator')->hasForLocale($key, $locale)) {
                throw new LogicException("Missing search label $key in $locale");
            }
            $copy[$name] = trans($key, [], $locale);
        }
    }

    return $copy;
})($locale);
