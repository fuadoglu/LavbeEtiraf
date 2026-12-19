<?php

return [
    // REMOTE_USER must be set by the authenticated virtual host, never by a forwarded header.
    'staging_user' => env('LAVBE_STAGING_USER'),
    'legal_approved' => env('LAVBE_LEGAL_APPROVED', false),
    'retention_approved' => env('LAVBE_RETENTION_APPROVED', false),
    'restore_max_days' => 30,
    'backup_max_hours' => 24,
    'heartbeat_minutes' => 5,
    'oldest_delivery_minutes' => 30,
    'last_backup' => env('LAVBE_LAST_BACKUP_UTC'),
    'alert_to' => env('LAVBE_ALERT_EMAIL'),
    'alert_repeat_minutes' => 60,
];
