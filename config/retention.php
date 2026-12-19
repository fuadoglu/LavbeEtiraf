<?php

$days = static function (string $key): int {
    $value = env($key);

    return is_string($value) && preg_match('/^[1-9][0-9]*$/D', $value)
        ? (filter_var($value, FILTER_VALIDATE_INT) ?: 0)
        : 0;
};

return [
    'scheduled' => env('LAVBE_RETENTION_SCHEDULED', false) === true,
    'batch_size' => 50,
    'rejected_days' => $days('LAVBE_RETAIN_REJECTED_DAYS'),
    'resolved_days' => $days('LAVBE_RETAIN_RESOLVED_DAYS'),
    'deleted_participation_days' => $days('LAVBE_RETAIN_DELETED_PARTICIPATION_DAYS'),
];
