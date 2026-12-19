<?php

namespace App\Support\Security;

final class PrivateMailer
{
    public static function resolve(string $mailer, array $visited = []): ?string
    {
        if (in_array($mailer, $visited, true)) {
            return null;
        }
        $settings = config('mail.mailers.'.$mailer, []);
        $transport = $settings['transport'] ?? null;
        if (in_array($transport, ['failover', 'roundrobin'], true)) {
            $children = $settings['mailers'] ?? [];
            $delivery = array_values(array_filter(array_map(
                fn (string $child) => self::resolve($child, [...$visited, $mailer]),
                $children,
            )));

            return $delivery && $delivery === $children ? $mailer : ($delivery[0] ?? null);
        }

        return match ($transport) {
            null, 'log' => null,
            'array' => app()->environment('testing') ? $mailer : null,
            default => $mailer,
        };
    }
}
