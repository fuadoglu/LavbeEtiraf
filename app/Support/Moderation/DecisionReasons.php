<?php

namespace App\Support\Moderation;

final class DecisionReasons
{
    private const VIOLATIONS = ['privacy', 'harassment', 'threat', 'spam', 'explicit', 'legal', 'other'];

    public static function for(string $decision): array
    {
        return match ($decision) {
            'approve' => ['acceptable'],
            'reject', 'request_changes', 'hide' => self::VIOLATIONS,
            // A restoration may cite the original issue that was resolved.
            'restore' => ['acceptable', ...self::VIOLATIONS],
            'terminal_delete' => ['legal'],
            default => [],
        };
    }

    public static function allows(string $decision, string $reason): bool
    {
        return in_array($reason, self::for($decision), true);
    }
}
