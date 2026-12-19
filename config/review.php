<?php

// Conservative pilot settings. Neither these numbers nor a model score enable a pilot.
return [
    'subtopics' => env('LAVBE_AI_REVIEW_SUBTOPICS', false),
    'per_run' => 4,
    'max_runtime_seconds' => 50,
    'max_age_minutes' => 30,
    'lease_seconds' => 90,
    'min_safe_comparisons' => 300,
    'observations' => 1000,
    'evidence_days' => 90,
    'pilot_percent' => 5,
    'sample_percent' => 25,
    'max_unchecked' => 10,
];
