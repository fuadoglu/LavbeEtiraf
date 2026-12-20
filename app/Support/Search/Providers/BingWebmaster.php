<?php

namespace App\Support\Search\Providers;

use App\Models\Confession;
use DateTimeImmutable;
use RuntimeException;

final readonly class BingWebmaster
{
    public function __construct(private WebmasterClient $client) {}

    /** @return array{signals: list<array{Confession,string,DateTimeImmutable}>, checked: int, after: int} */
    public function batch(int $after, int $limit): array
    {
        if ($after < 0 || $limit < 1 || $limit > config('search_providers.bing.max_stories')) {
            throw new RuntimeException;
        }

        $signals = [];
        $stories = Confession::query()->public()->where('id', '>', $after)
            ->orderBy('id')->limit($limit)->get(WebmasterClient::FIELDS);

        foreach ($stories as $story) {
            $after = $story->id;
            $data = $this->client->bing($story)['d'] ?? null;
            if (! is_array($data) || ! is_bool($data['IsPage'] ?? null) || ! is_string($data['Url'] ?? null)) {
                throw new RuntimeException;
            }
            // A directory, another canonical or discovery alone is not a page crawl.
            if (! $data['IsPage'] || $data['Url'] !== $this->client->canonical($story)) {
                continue;
            }
            $date = $data['LastCrawledDate'] ?? null;
            if ($date === null || $date === '/Date(-62135596800000)/') {
                continue;
            }
            if (! is_string($date) || ! preg_match('~^/Date\((\d{1,13})(?:[+-]\d{4})?\)/$~D', $date, $parts)) {
                throw new RuntimeException;
            }

            // WCF epoch milliseconds are UTC even when the display offset is present.
            // GetUrlInfo exposes no definitive index verdict, including for HTTP 200.
            $signals[] = [$story, 'crawled', new DateTimeImmutable('@'.intdiv((int) $parts[1], 1000))];
        }

        return ['signals' => $signals, 'checked' => $stories->count(), 'after' => $after];
    }
}
