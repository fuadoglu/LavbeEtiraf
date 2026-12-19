<?php

namespace App\Support\Search;

use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;
use RuntimeException;

final class SearchConsoleClient
{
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
        $host = parse_url($this->origin(), PHP_URL_HOST);
        if (! app()->environment('production') || config('app.debug')
            || ! is_string($host) || ! str_contains($host, '.') || filter_var($host, FILTER_VALIDATE_IP)
            || ! filter_var($host, FILTER_VALIDATE_DOMAIN, FILTER_FLAG_HOSTNAME)
            || $this->origin() !== 'https://'.$host
            || ! in_array($this->property(), [$this->origin().'/', 'sc-domain:'.$host], true)) {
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
                'search_inspect' => (int) config('services.search_console.inspection_limit') > 0,
                'search_sitemap' => (bool) config('services.search_console.submit_sitemap'),
                default => false,
            };
    }

    // Only request a token once work is due. Never write provider credentials to a queue or log.
    public function accessToken(): string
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
        $token = $response->json('access_token');
        if (! $response->ok() || ! is_string($token) || ! preg_match('/^[!-~]+$/D', $token)) {
            throw new RuntimeException('Search Console authorization failed.');
        }

        return $token;
    }

    public function submitSitemap(): void
    {
        $url = config('services.search_console.analytics_url').rawurlencode($this->property())
            .'/sitemaps/'.rawurlencode($this->origin().'/sitemap.xml');
        if (! $this->request()->withToken($this->accessToken())->send('PUT', $url)->successful()) {
            throw new RuntimeException('Search Console sitemap submission failed.');
        }
    }

    public function analytics(array $payload, #[\SensitiveParameter] string $token): array
    {
        $url = config('services.search_console.analytics_url').rawurlencode($this->property()).'/searchAnalytics/query';
        $response = $this->request()->withToken($token)->post($url, $payload);
        if (! $response->ok() || ! is_array($response->json())) {
            throw new RuntimeException('Search Console analytics unavailable.');
        }

        return $response->json();
    }

    public function inspect(string $url, #[\SensitiveParameter] string $token): string
    {
        $response = $this->request()->withToken($token)->post(config('services.search_console.inspection_url'), [
            'inspectionUrl' => $url,
            'siteUrl' => $this->property(),
        ]);
        $verdict = $response->json('inspectionResult.indexStatusResult.verdict');
        if (! $response->ok() || ! in_array($verdict, ['PASS', 'NEUTRAL', 'FAIL'], true)) {
            throw new RuntimeException('Search Console inspection unavailable.');
        }

        return $verdict;
    }

    private function request(): PendingRequest
    {
        return Http::acceptJson()->withoutRedirecting()->connectTimeout(4)->timeout(10);
    }
}
