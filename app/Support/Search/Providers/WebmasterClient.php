<?php

namespace App\Support\Search\Providers;

use App\Models\Confession;
use App\Support\Http\CanonicalOrigin;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\RoutePatterns;
use App\Support\Operations\ReleaseChecks;
use GuzzleHttp\Psr7\Utils;
use Illuminate\Support\Facades\Http;
use RuntimeException;
use Throwable;

final readonly class WebmasterClient
{
    public const FIELDS = ['id', 'public_id', 'locale', 'published_at', 'public_updated_at', 'public_revision_id', 'visibility_version'];

    public function __construct(private LocaleRegistry $languages) {}

    public function origin(): string
    {
        return rtrim((string) config('app.url'), '/');
    }

    public function configured(string $engine): bool
    {
        if (! in_array($engine, ['bing', 'yandex'], true)
            || config("search_providers.$engine.enabled") !== true
            || ! app()->runningInConsole() || ! app()->environment('production') || config('app.debug')) {
            return false;
        }

        $host = CanonicalOrigin::host((string) config('app.url'));
        $token = config("search_providers.$engine.token");
        if ($host === null || ! is_string($token) || ! preg_match('/^[!-~]{1,8192}$/D', $token) || ReleaseChecks::hasDemo()) {
            return false;
        }

        return $engine === 'bing' || (preg_match('/^[1-9]\d{0,18}$/D', (string) config('search_providers.yandex.user_id'))
            && config('search_providers.yandex.host_id') === "https:$host:443");
    }

    public function canonical(Confession $story): string
    {
        $locale = $this->languages->resolveTag($story->locale);
        if (($locale['code'] ?? null) !== $story->locale || ! preg_match('/^'.RoutePatterns::UUID_V4.'$/D', $story->public_id)) {
            throw new RuntimeException;
        }

        return $this->origin().route('confessions.public', ['locale' => $locale['segment'], 'publicId' => $story->public_id], false);
    }

    public function bing(Confession $story): array
    {
        if (! $this->configured('bing') || ! Confession::query()->public()->whereKey($story->id)
            ->where($story->only(['locale', 'public_id', 'public_revision_id', 'visibility_version']))->exists()) {
            throw new RuntimeException;
        }

        return $this->get('bing', 'https://ssl.bing.com/webmaster/api.svc/json/GetUrlInfo', [
            'siteUrl' => $this->origin().'/',
            // The JSON method expects a quoted string in the url parameter.
            'url' => json_encode($this->canonical($story), JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES),
        ]);
    }

    public function yandex(?int $offset): array
    {
        if (! $this->configured('yandex') || ($offset !== null && ($offset < 0 || $offset >= 50000))) {
            throw new RuntimeException;
        }

        $root = 'https://api.webmaster.yandex.net/v4/user/'.config('search_providers.yandex.user_id')
            .'/hosts/'.rawurlencode(config('search_providers.yandex.host_id')).'/';

        return $offset === null
            ? $this->get('yandex', $root.'important-urls', [])
            : $this->get('yandex', $root.'search-urls/in-search/samples', ['offset' => $offset, 'limit' => min(100, 50000 - $offset)]);
    }

    private function get(string $engine, string $url, array $query): array
    {
        $seconds = (int) config('search_providers.timeout_seconds');
        $bytes = (int) config('search_providers.response_bytes');
        try {
            $response = Http::acceptJson()->withToken(config("search_providers.$engine.token"), $engine === 'bing' ? 'Bearer' : 'OAuth')
                ->withoutRedirecting()->connectTimeout((int) config('search_providers.connect_seconds'))->timeout($seconds)
                ->withOptions(['stream' => true, 'read_timeout' => $seconds])
                ->get($url, $query);

            try {
                if (! $response->ok()) {
                    throw new RuntimeException('', $response->status());
                }
                $body = Utils::copyToString($response->toPsrResponse()->getBody(), $bytes + 1);
                if (strlen($body) > $bytes) {
                    throw new RuntimeException;
                }
                $data = json_decode($body, true, 24, JSON_THROW_ON_ERROR);
                if (! is_array($data) || array_is_list($data)) {
                    throw new RuntimeException;
                }

                return $data;
            } finally {
                $response->close();
            }
        } catch (Throwable $exception) {
            // Do not forward upstream diagnostics, URLs, headers or the previous exception.
            throw new RuntimeException('Provider request failed.', (int) $exception->getCode());
        }
    }
}
