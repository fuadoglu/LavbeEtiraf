<?php

namespace App\Support\Http;

use Illuminate\Http\Request;

final class CanonicalOrigin
{
    public static function isProductionRequest(Request $request): bool
    {
        $host = self::host((string) config('app.url'));

        return app()->isProduction() && ! config('app.debug') && $host !== null
            && strcasecmp($request->getSchemeAndHttpHost(), 'https://'.$host) === 0;
    }

    /** Validate a root HTTPS origin without resolving the hostname or making an external request. */
    public static function host(string $url): ?string
    {
        if (preg_match('~\Ahttps://([a-zA-Z0-9.-]+\.([a-zA-Z][a-zA-Z0-9-]*))/?\z~', $url, $parts) !== 1
            || ! filter_var($parts[1], FILTER_VALIDATE_DOMAIN, FILTER_FLAG_HOSTNAME)
            || in_array(strtolower($parts[2]), ['local', 'localhost'], true)) {
            return null;
        }

        return $parts[1];
    }
}
