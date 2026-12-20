<?php

namespace App\Support\Search\Providers;

use App\Models\Confession;
use App\Support\Lavbe\RoutePatterns;
use DateTimeImmutable;
use RuntimeException;

final readonly class YandexWebmaster
{
    public function __construct(private WebmasterClient $client) {}

    /** @return array{signals: list<array{Confession,string,DateTimeImmutable}>, checked: int, after: ?int} */
    public function batch(?int $offset): array
    {
        $payload = $this->client->yandex($offset);
        $rows = $payload[$offset === null ? 'urls' : 'samples'] ?? null;
        if (! is_array($rows) || ! array_is_list($rows) || count($rows) > 100) {
            throw new RuntimeException;
        }
        if ($offset !== null && (! is_int($payload['count'] ?? null) || $payload['count'] < 0 ||
            count($rows) > max(0, min(50000, $payload['count']) - $offset))) {
            throw new RuntimeException;
        }

        // Match only known public URLs. Never follow a returned URL or store its title.
        $pattern = '~^'.preg_quote($this->client->origin(), '~').'/'.RoutePatterns::LOCALE_SEGMENT
            .'/confession/('.RoutePatterns::UUID_V4.')$~D';
        $candidates = [];
        foreach ($rows as $row) {
            if (! is_array($row) || ! is_string($row['url'] ?? null)) {
                throw new RuntimeException;
            }
            if (preg_match($pattern, $row['url'], $match)) {
                if (isset($candidates[$row['url']])) {
                    throw new RuntimeException;
                }
                $candidates[$row['url']] = $match[1];
            }
        }
        $stories = Confession::query()->public()->whereIn('public_id', array_values($candidates))
            ->get(WebmasterClient::FIELDS)->keyBy(fn (Confession $story) => $this->client->canonical($story));

        $signals = [];
        foreach ($rows as $row) {
            $story = $stories->get($row['url']);
            if (! $story) {
                continue;
            }
            if ($offset !== null) {
                // Samples are positive-only. Missing pages carry no negative evidence.
                $signals[] = [$story, 'indexed', $this->instant($row['last_access'] ?? null)];

                continue;
            }
            $crawl = $row['indexing_status'] ?? null;
            if ($crawl !== null) {
                if (! is_array($crawl) || ! is_string($crawl['status'] ?? null)) {
                    throw new RuntimeException;
                }
                if (in_array($crawl['status'], ['HTTP_2XX', 'HTTP_3XX', 'HTTP_4XX', 'HTTP_5XX'], true)) {
                    $signals[] = [$story, 'crawled', $this->instant($crawl['access_date'] ?? null)];
                }
            }
            $status = $row['search_status'] ?? null;
            if ($status === null) {
                continue;
            }
            if (! is_array($status) || ! is_bool($status['searchable'] ?? null)) {
                throw new RuntimeException;
            }
            if ($status['searchable'] && isset($status['excluded_url_status'])) {
                throw new RuntimeException;
            }
            // Use the version seen by the provider. A newer metadata update alone
            // cannot move an old verdict onto the current version of the page.
            if (isset($status['last_access'])) {
                $version = $this->instant($status['last_access']);
                $reported = isset($row['update_date']) ? $this->instant($row['update_date']) : $version;
                if ($reported < $version) {
                    throw new RuntimeException;
                }
                if ($version >= $story->published_at && (! $story->public_updated_at || $version >= $story->public_updated_at)) {
                    $signals[] = [$story, $status['searchable'] ? 'indexed' : 'excluded', $reported];
                }
            }
        }

        $next = $offset !== null && $rows && $offset + count($rows) < min(50000, $payload['count'])
            ? $offset + count($rows) : null;

        return ['signals' => $signals, 'checked' => count($rows), 'after' => $next];
    }

    private function instant(mixed $raw): DateTimeImmutable
    {
        // The provider documents both 00,000+0300 and 00.000+03:00.
        if (! is_string($raw) || ! preg_match('/^\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d(?:[.,]\d{1,6})?(?:Z|[+-](?:0\d|1[0-4]):?[0-5]\d)$/D', $raw)) {
            throw new RuntimeException;
        }
        $instant = new DateTimeImmutable(str_replace(',', '.', $raw));
        if (DateTimeImmutable::getLastErrors() !== false) {
            throw new RuntimeException;
        }

        return $instant;
    }
}
