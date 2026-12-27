<?php

namespace App\Support\Search;

use App\Support\Http\CanonicalOrigin;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\RoutePatterns;
use App\Support\Operations\ReleaseChecks;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use RuntimeException;

final class SearchConsoleClient
{
    public static function verificationToken(): ?string
    {
        $token = config('services.search_console.verification');

        return is_string($token) && preg_match('/^[a-zA-Z0-9_-]{1,256}$/D', $token) ? $token : null;
    }

    public function property(): string
    {
        return trim((string) config('services.search_console.property'));
    }

    public function origin(): string
    {
        return rtrim((string) config('app.url'), '/');
    }

    public function siteKey(): string
    {
        return hash('sha256', $this->origin().'|'.$this->property());
    }

    public function configured(): bool
    {
        $host = CanonicalOrigin::host((string) config('app.url'));
        if (! app()->environment('production') || config('app.debug')
            || $host === null
            || ! in_array($this->property(), [$this->origin().'/', 'sc-domain:'.$host], true)
            || ReleaseChecks::hasDemo()) {
            return false;
        }

        if (blank(config('services.search_console.refresh_token'))) {
            return filled(config('services.search_console.token'));
        }

        return filled(config('services.search_console.client_id')) && filled(config('services.search_console.client_secret'));
    }

    public static function enabled(string $job): bool
    {
        return app()->environment('production') && ! config('app.debug')
            && config('services.search_console.automation')
            && match ($job) {
                'search_console' => true,
                'search_discover' => (bool) config('services.search_console.daily'),
                'search_inspect' => (int) config('services.search_console.inspection_limit') > 0,
                'search_sitemap' => (bool) config('services.search_console.submit_sitemap'),
                default => false,
            };
    }

    // Only request a token once work is due. Never write provider credentials to a queue or log.
    public function accessToken(bool $write = false): string
    {
        if (! $this->configured()) {
            throw new RuntimeException('Search Console configuration is incomplete.');
        }

        if (blank(config('services.search_console.refresh_token'))) {
            return trim((string) config('services.search_console.token'));
        }

        $response = $this->request()->asForm()->post('https://oauth2.googleapis.com/token', [
            'grant_type' => 'refresh_token',
            'client_id' => config('services.search_console.client_id'),
            'client_secret' => config('services.search_console.client_secret'),
            'refresh_token' => config('services.search_console.refresh_token'),
        ]);
        $grant = $response->json();
        $token = $grant['access_token'] ?? null;
        if (! $response->ok() || ! is_string($token) || ! preg_match('/^[!-~]+$/D', $token) || ! $this->usableGrant($grant, $write)) {
            throw new RuntimeException('Search Console authorization failed.');
        }

        return $token;
    }

    // A refresh response may omit unchanged scopes. Reject an explicit
    // mismatch or expired grant before sending a bearer token downstream.
    private function usableGrant(array $grant, bool $write): bool
    {
        if (array_key_exists('token_type', $grant) &&
            (! is_string($grant['token_type']) || strcasecmp($grant['token_type'], 'Bearer') !== 0)) {
            return false;
        }
        if (array_key_exists('expires_in', $grant) &&
            (! is_int($grant['expires_in']) || $grant['expires_in'] <= 0)) {
            return false;
        }
        if (! array_key_exists('scope', $grant)) {
            return true;
        }
        $scopes = is_string($grant['scope']) ? explode(' ', $grant['scope']) : [];
        $scope = 'https://www.googleapis.com/auth/webmasters';

        return in_array($scope, $scopes, true) || (! $write && in_array($scope.'.readonly', $scopes, true));
    }

    public function submitSitemap(): void
    {
        if (! self::enabled('search_sitemap')) {
            throw new RuntimeException('Search Console sitemap submission is disabled.');
        }
        $url = config('services.search_console.analytics_url').rawurlencode($this->property())
            .'/sitemaps/'.rawurlencode($this->origin().'/sitemap.xml');
        if (! $this->request()->withToken($this->accessToken(true))->send('PUT', $url)->successful()) {
            throw new RuntimeException('Search Console sitemap submission failed.');
        }
    }

    public function analytics(array $payload, #[\SensitiveParameter] string $token): array
    {
        $report = $this->analyticsResponse($payload, $token)->json();
        if (! is_array($report)) {
            throw new RuntimeException('Search Console analytics unavailable.');
        }

        return $report;
    }

    /** @return list<object> */
    public function discoverDays(string $from, string $to): array
    {
        if (! self::enabled('search_discover')) {
            throw new RuntimeException('Discover reporting is disabled.');
        }
        // Date is the only dimension. Never request or filter on a page or query.
        $report = $this->analyticsResponse([
            'type' => 'discover', 'dimensions' => ['date'], 'dataState' => 'final',
            'startDate' => $from, 'endDate' => $to, 'rowLimit' => 28,
        ], $this->accessToken())->object();
        // Preserve the difference between an empty JSON object and a malformed list.
        if (! is_object($report) || property_exists($report, 'error')
            || (property_exists($report, 'rows') && (! is_array($report->rows) || count($report->rows) > 28))) {
            throw new RuntimeException('Invalid Discover report.');
        }

        return $report->rows ?? [];
    }

    private function analyticsResponse(array $payload, #[\SensitiveParameter] string $token): Response
    {
        $url = config('services.search_console.analytics_url').rawurlencode($this->property()).'/searchAnalytics/query';
        $response = $this->request()->withToken($token)->post($url, $payload);
        if (! $response->ok()) {
            throw new RuntimeException('Search Console analytics unavailable.');
        }

        return $response;
    }

    /** @return array{impressions: int, clicks: int} */
    public static function counts(array $row): array
    {
        foreach (['impressions', 'clicks'] as $key) {
            $value = $row[$key] ?? null;
            if (! is_int($value) && ! (is_float($value) && $value < PHP_INT_MAX && floor($value) === $value)
                || $value < 0) {
                throw new RuntimeException;
            }
        }
        if ($row['clicks'] > $row['impressions']) {
            throw new RuntimeException;
        }

        return ['impressions' => (int) $row['impressions'], 'clicks' => (int) $row['clicks']];
    }

    /** @return array{indexed: bool, reason: ?string, last_crawled_at: ?string} */
    public function inspect(string $url, #[\SensitiveParameter] string $token): array
    {
        $pattern = '~^'.preg_quote($this->origin(), '~').'/([^/]+)/confession/'.RoutePatterns::UUID_V4.'$~D';
        if (! preg_match($pattern, $url, $parts) || (app(LocaleRegistry::class)->bySegment($parts[1])['segment'] ?? null) !== $parts[1]) {
            throw new RuntimeException('Invalid inspection target.');
        }
        $day = InspectionBudget::day();
        $site = $this->siteKey();
        $response = $this->request()->withToken($token)->post(config('services.search_console.inspection_url'), [
            'inspectionUrl' => $url,
            'siteUrl' => $this->property(),
        ]);
        $result = $response->json('inspectionResult.indexStatusResult');
        $verdict = $result['verdict'] ?? null;
        if (! $response->ok() || ! in_array($verdict, ['PASS', 'NEUTRAL', 'FAIL'], true)) {
            InspectionBudget::outcome($site, match ($response->status()) {
                401,403 => 'denied',429 => 'quota', default => 'failed',
            }, $day);
            throw new RuntimeException('Search Console inspection unavailable.');
        }

        InspectionBudget::outcome($site, null, $day);
        // Never persist free-form coverageState, referring URLs or a provider-selected URL.
        $fetch = $result['pageFetchState'] ?? null;
        $reason = match (true) {
            $verdict === 'PASS' => null,
            ($result['robotsTxtState'] ?? null) === 'DISALLOWED', $fetch === 'BLOCKED_ROBOTS_TXT' => 'robots',
            in_array($result['indexingState'] ?? null, ['BLOCKED_BY_META_TAG', 'BLOCKED_BY_HTTP_HEADER'], true) => 'noindex',
            in_array($fetch, ['NOT_FOUND', 'SOFT_404'], true) => 'missing',
            in_array($fetch, ['SERVER_ERROR', 'REDIRECT_ERROR', 'ACCESS_DENIED', 'ACCESS_FORBIDDEN', 'BLOCKED_4XX', 'INTERNAL_CRAWL_ERROR', 'INVALID_URL'], true) => 'fetch',
            $verdict === 'NEUTRAL' => 'excluded',
            default => 'error',
        };

        $raw = $result['lastCrawlTime'] ?? null;
        $crawl = null;
        if (is_string($raw) && preg_match('/^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|[+-]\d\d:\d\d)$/D', $raw)) {
            try {
                $value = new \DateTimeImmutable($raw);
                if (! \DateTimeImmutable::getLastErrors() && $value->getTimestamp() <= now()->timestamp) {
                    $crawl = Carbon::instance($value)->utc()->toDateTimeString();
                }
            } catch (\Exception) {
                // A malformed optional field cannot establish a crawl.
            }
        }

        return ['indexed' => $verdict === 'PASS', 'reason' => $reason, 'last_crawled_at' => $crawl];
    }

    private function request(): PendingRequest
    {
        if (! $this->configured()) {
            throw new RuntimeException('Search Console is unavailable.');
        }

        return Http::acceptJson()->withoutRedirecting()->connectTimeout(4)->timeout(10);
    }
}
