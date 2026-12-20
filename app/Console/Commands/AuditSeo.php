<?php

namespace App\Console\Commands;

use App\Models\Confession;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Operations\ReleaseChecks;
use App\Support\Search\DiscoveryUrls;
use App\Support\Search\InspectionBudget;
use App\Support\Search\InspectionWindows;
use App\Support\Search\SearchConsoleClient;
use DOMDocument;
use DOMXPath;
use Illuminate\Console\Command;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use XMLReader;

final class AuditSeo extends Command
{
    protected $signature = 'lavbe:seo-audit {--locale= : Limit checks to a catalog language code} {--observations : Print private aggregate URL measurements without fetching any URLs}';

    protected $description = 'Check published stories against canonical HTML, feed links and sitemaps. Record aggregate faults and internal public version references.';

    private int $serverErrors = 0;

    public function handle(LocaleRegistry $locales): int
    {
        $origin = rtrim((string) config('app.url'), '/');
        $languages = collect($locales->all())
            ->when($this->option('locale') !== null, fn ($items) => $items->where('code', $this->option('locale')));
        $permitted = match (true) {
            app()->environment('production') && ! config('app.debug') && ! ReleaseChecks::hasDemo() => preg_match('~\Ahttps://[a-zA-Z0-9.-]+\z~D', $origin),
            app()->environment('local', 'testing') => preg_match('~\Ahttps?://(?:localhost|127\.0\.0\.1)(?::[0-9]+)?\z~D', $origin),
            default => false,
        };
        if ($languages->isEmpty() || ! $permitted) {
            $this->error('Use a catalog locale and a non-debug production HTTPS origin or local loopback origin.');

            return self::FAILURE;
        }

        if ($this->option('observations')) {
            $site = app(SearchConsoleClient::class)->siteKey();
            foreach ($languages as $language) {
                $this->line(json_encode(['locale' => $language['code'], 'remaining' => InspectionBudget::remaining($site)] + InspectionWindows::report($site, $language['code']), JSON_THROW_ON_ERROR));
            }

            return self::SUCCESS;
        }

        $this->serverErrors = 0;
        $index = $this->locations($origin.'/sitemap.xml', 'sitemapindex');
        $indexErrors = $this->serverErrors;
        $passed = $index !== null;
        foreach ($languages as $language) {
            $this->serverErrors = $indexErrors;
            [$result, $samples] = $this->checkLocale($origin, $language, $index ?? []);
            $result['service_error'] = $this->serverErrors;
            if ($index === null) {
                $result['sitemap_errors']++;
            }
            $ok = array_sum($result) === $result['checked'];
            $passed = $passed && $ok;
            DB::table('seo_check_results')->updateOrInsert(
                ['locale' => $language['code']], $result + [
                    'checked_at' => now(), 'origin_hash' => hash('sha256', $origin),
                    'samples' => json_encode($samples, JSON_THROW_ON_ERROR),
                ],
            );
            $this->line($language['code'].' '.($ok ? 'OK' : 'FAIL').' '.json_encode($result));
        }

        return $passed ? self::SUCCESS : self::FAILURE;
    }

    private function checkLocale(string $origin, array $language, array $index): array
    {
        $base = $origin.'/'.$language['segment'];
        $stories = Confession::query()->public()->where('locale', $language['code']);
        $samples = [];
        $references = [];
        $result = ['privacy' => 0, 'checked' => 0, 'unavailable' => 0, 'wrong_canonical' => 0, 'not_indexable' => 0, 'missing_link' => 0, 'sitemap_errors' => 0];
        if (! $stories->exists()) {
            $response = $this->fetch($base);
            $home = $this->html($response);
            $this->collectLinks($home, $origin, $base, $references);
            if (! $home) {
                $result['unavailable'] += (int) ! $response?->serverError();
            } elseif (! $home->evaluate('boolean(//head/meta[@name="robots" and @content="noindex,follow"])')
                || $home->evaluate('boolean(//head/link[@hreflang])')) {
                $result['not_indexable']++;
            }
            foreach ($index as $url => $count) {
                if (str_starts_with($url, $origin.'/sitemap-'.$language['segment'].'-')) {
                    $result['sitemap_errors'] += $count;
                }
            }

            // Empty locales may still have a stale shard listed by the index.
            for ($part = 1; $part <= count($index); $part++) {
                $path = DiscoveryUrls::sitemap($language['segment'], $part);
                if (! isset($index[$path])) {
                    break;
                }
                foreach ($this->locations($path, 'urlset') ?? [] as $url => $count) {
                    $this->reference($url, $base, $references);
                }
            }
            $result['privacy'] = $this->privateCount($references);

            return [$result, $samples];
        }
        // Only fetch trusted application paths. XML and HTML links are compared as values.
        $part = 1;
        $sitemap = [];
        do {
            $path = DiscoveryUrls::sitemap($language['segment'], $part);
            $result['sitemap_errors'] += (int) (($index[$path] ?? 0) !== 1);
            $urls = $this->locations($path, 'urlset') ?? [];
            if (($urls[$base] ?? 0) !== (int) ($part === 1)) {
                $result['sitemap_errors']++;
            }
            foreach ($urls as $url => $count) {
                if (str_starts_with($url, $base.'/confession/')) {
                    $this->reference($url, $base, $references);
                    $sitemap[$url] = ($sitemap[$url] ?? 0) + $count;
                }
            }
            $part++;
        } while (isset($index[DiscoveryUrls::sitemap($language['segment'], $part)]) && $part <= count($index));

        $stories->select(['id', 'public_id', 'visibility_version', 'public_revision_id'])->orderByDesc('published_at')->orderByDesc('id')
            ->chunk((int) config('feed.page_size'), function ($items, $page) use ($origin, $base, $language, &$sitemap, &$result, &$samples, &$references): void {
                $feedResponse = $this->fetch($base.($page === 1 ? '' : '?page='.$page));
                $feed = $this->html($feedResponse);
                $links = $this->collectLinks($feed, $origin, $base, $references);
                if (! $feed && ! $feedResponse?->serverError()) {
                    $result['unavailable']++;
                }
                foreach ($items as $item) {
                    $result['checked']++;
                    $url = $base.'/confession/'.rawurlencode($item->public_id);
                    $version = [$item->id, $item->visibility_version, $item->public_revision_id];
                    if ($feed && ! isset($links[$url])) {
                        $result['missing_link']++;
                        $samples['missing_link'] ??= $version;
                    }
                    if (($sitemap[$url] ?? 0) !== 1) {
                        $result['sitemap_errors']++;
                        $samples['sitemap_errors'] ??= $version;
                    }
                    unset($sitemap[$url]);
                    $response = $this->fetch($url);
                    if ($response?->serverError()) {
                        $samples['service_error'] ??= $version;

                        continue;
                    }
                    $html = $this->html($response);
                    $this->collectLinks($html, $origin, $base, $references);
                    if (! $html || ! $html->evaluate('boolean(//div[contains(@class, "confession-body")])')) {
                        $result['unavailable']++;
                        $samples['unavailable'] ??= $version;

                        continue;
                    }
                    $canonical = $html->query('//head/link[@rel="canonical"]');
                    if ($canonical->length !== 1 || $canonical->item(0)->getAttribute('href') !== $url) {
                        $result['wrong_canonical']++;
                        $samples['wrong_canonical'] ??= $version;
                    }
                    $robots = $response->header('X-Robots-Tag');
                    foreach ($html->query('//head/meta[@name="robots" or @name="googlebot"]') as $tag) {
                        $robots .= ' '.$tag->getAttribute('content');
                    }
                    if (preg_match('/\b(noindex|none)\b/i', $robots)
                        || $html->evaluate('string(/html/@lang)') !== $language['code']
                        || ! $html->evaluate('normalize-space(//head/meta[@name="description"]/@content)')) {
                        $result['not_indexable']++;
                        $samples['not_indexable'] ??= $version;
                    }
                }
            });
        $result['sitemap_errors'] += count($sitemap);

        $result['privacy'] = $this->privateCount($references);

        return [$result, $samples];
    }

    private function collectLinks(?DOMXPath $html, string $origin, string $base, array &$references): array
    {
        $links = [];
        foreach ($html?->query('//a[@href]') ?? [] as $link) {
            $url = $link->getAttribute('href');
            $url = str_starts_with($url, '/') ? $origin.$url : $url;
            $links[$url] = true;
            $this->reference($url, $base, $references);
        }

        return $links;
    }

    // Untrusted links are never requested. Count only known non-public records and store no identifiers for them.
    private function reference(string $url, string $base, array &$references): void
    {
        $prefix = $base.'/confession/';
        if (str_starts_with($url, $prefix)) {
            $id = preg_split('/[?#]/', substr($url, strlen($prefix)), 2)[0];
            if (Str::isUuid($id)) {
                $references[$id] = true;
            }
        }
    }

    private function privateCount(array $references): int
    {
        $total = 0;
        foreach (array_chunk(array_keys($references), 500) as $ids) {
            $total += Confession::query()->whereIn('public_id', $ids)
                ->whereNotIn('id', Confession::query()->public()->select('id'))->count();
        }

        return $total;
    }

    private function fetch(string $url): ?Response
    {
        usleep(max(0, (int) config('growth.seo_delay_ms')) * 1000);
        try {
            $response = Http::withoutRedirecting()->timeout((int) config('growth.seo_timeout_seconds'))
                ->withUserAgent('Lavbe SEO checker bot')->get($url);

            $this->serverErrors += (int) $response->serverError();

            return $response;
        } catch (ConnectionException) {
            return null;
        }
    }

    private function html(?Response $response): ?DOMXPath
    {
        if (! $response?->ok() || ! $response->body()) {
            return null;
        }

        $document = new DOMDocument;

        return $document->loadHTML($response->body(), LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING)
            ? new DOMXPath($document) : null;
    }

    private function locations(string $url, string $root): ?array
    {
        $response = $this->fetch($url);
        $xml = $response?->ok() ? $response->body() : null;
        if (! $xml) {
            return null;
        }
        $urls = [];
        $reader = new XMLReader;
        $reader->XML($xml, null, LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING);
        $validRoot = false;
        while ($reader->read()) {
            if ($reader->depth === 0 && $reader->localName === $root && ($reader->nodeType === XMLReader::END_ELEMENT || $reader->isEmptyElement)) {
                $validRoot = true;
            }
            if ($reader->nodeType !== XMLReader::ELEMENT) {
                continue;
            }
            if ($reader->depth === 0 && $reader->localName !== $root) {
                return null;
            }
            if ($reader->depth === 2 && $reader->localName === 'loc') {
                $key = $reader->readString();
                $urls[$key] = ($urls[$key] ?? 0) + 1;
            }
        }

        return $validRoot ? $urls : null;
    }
}
