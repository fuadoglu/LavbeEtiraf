<?php

namespace App\Support\Analytics;

use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Cookie;
use Symfony\Component\HttpFoundation\Response;

enum ConsentChoice: string
{
    case Accept = 'accept';
    case Decline = 'decline';
    case AcceptAll = 'accept_all';
    case DeclineAll = 'decline_all';

    public function status(): string
    {
        return match ($this) {
            self::Accept, self::AcceptAll => 'accepted',
            self::Decline, self::DeclineAll => 'declined',
        };
    }

    public function cookie(Request $request, string $name): Cookie
    {
        return cookie($name, $this->status(),
            max(1, (int) config('analytics.reader_consent_days')) * 1440, '/', null,
            $request->isSecure() || (bool) config('session.secure'), true, false, 'lax');
    }

    public function applyReaderPreferences(Request $request, Response $response): void
    {
        $names = [(string) config('analytics.reader_consent_cookie_name')];
        if ($this === self::AcceptAll || $this === self::DeclineAll) {
            // The optional first-party traffic counter has its own independent setting.
            $names[] = ExternalTags::ANALYTICS_COOKIE;
            $names[] = ExternalTags::ADS_COOKIE;
        }
        foreach ($names as $name) {
            $response->headers->setCookie($this->cookie($request, $name));
        }

        if ($this->status() === 'declined') {
            $response->headers->setCookie(cookie()->forget(UniqueReadCounter::COOKIE_NAME, '/'));
        }
    }
}
