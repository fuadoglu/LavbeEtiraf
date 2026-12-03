<?php

return [
    'scheduled' => env('LAVBE_RETENTION_SCHEDULED', false),
    'batch_size' => 50,
    'rejected_days' => (int) env('LAVBE_RETAIN_REJECTED_DAYS', 0),
    'resolved_days' => (int) env('LAVBE_RETAIN_RESOLVED_DAYS', 0),
    'deleted_participation_days' => (int) env('LAVBE_RETAIN_DELETED_PARTICIPATION_DAYS', 0),
];
