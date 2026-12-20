<?php

namespace App\Http\Controllers;

use App\Models\Confession;
use App\Support\Http\ResponseHeaders;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Search\DiscoveryUrls;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\Response as IlluminateResponse;
use Illuminate\Support\Carbon;
use Symfony\Component\HttpFoundation\StreamedResponse;

class SitemapController extends Controller
{
    private const PROTOCOL_MAX_URLS = 50_000;

    public function index(LocaleRegistry $locales, DiscoveryUrls $discovery): StreamedResponse
    {
        $localesList = $locales->all();

        return response()->stream(function () use ($localesList, $discovery): void {
            $stats = $this->localeStats($discovery);
            echo '<?xml version="1.0" encoding="UTF-8"?>';
            echo '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">';
            foreach ($localesList as $locale) {
                $parts = $this->pageCount($locale['code'], $stats);
                for ($page = 1; $page <= $parts; $page++) {
                    echo '<sitemap><loc>'.$this->xml(DiscoveryUrls::sitemap($locale['segment'], $page)).'</loc></sitemap>';
                }
            }
            echo '</sitemapindex>';
        }, 200, ['Content-Type' => ResponseHeaders::CONTENT_TYPE_XML, 'Cache-Control' => ResponseHeaders::CACHE_PUBLIC_REVALIDATE]);
    }

    public function locale(string $locale, int|string $page, LocaleRegistry $locales, DiscoveryUrls $discovery): StreamedResponse
    {
        $localeRecord = $locales->bySegment($locale);
        abort_unless($localeRecord && filter_var($page, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]) !== false, 404);
        $page = (int) $page;
        $code = $localeRecord['code'];
        abort_if($page - 1 > intdiv(PHP_INT_MAX, $this->limit()), 404);
        $start = ($page - 1) * $this->confessionPageSize();

        // Resolve status before headers. Legacy first parts may be empty. A
        // bounded existence probe suffices except for a landing-only tail.
        if ($page > 1 || request()->routeIs('sitemap.part')) {
            $hasStory = $this->publicQuery($locale)->offset($start)->limit(1)->exists();
            if (! $hasStory) {
                abort_unless($page > 1 && $page <= $this->pageCount($code, $this->localeStats($discovery)), 404);
            }
        }

        // A queued response may start streaming after a publish or withdrawal.
        // Derive offsets, landings and alternates from the same fresh counts.
        return response()->stream(function () use ($locale, $code, $page, $start, $discovery): void {
            $stats = $this->localeStats($discovery);
            $storyCount = $stats['totals'][$code] ?? 0;
            $offset = min($start, $storyCount);
            $perPage = min($this->confessionPageSize(), $storyCount - $offset);
            $landingOffset = ($page - 1) * $this->limit() - $offset;
            $landings = array_slice($stats['landings'][$code] ?? [], $landingOffset, $this->limit() - $perPage);
            $base = rtrim((string) config('app.url'), '/');

            echo '<?xml version="1.0" encoding="UTF-8"?>';
            echo '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">';
            foreach ($landings as $links) {
                $this->writeAlternateUrl($links[$code], $links);
            }
            foreach ($this->confessionRows($locale, $offset, $perPage) as $row) {
                $path = '/'.$locale.'/confession/'.$row->public_id;
                $lastmod = $row->public_updated_at ?: $row->published_at;
                echo '<url><loc>'.$this->xml($base.$path).'</loc>';
                if ($lastmod) {
                    echo '<lastmod>'.$this->xml(Carbon::parse($lastmod)->toAtomString()).'</lastmod>';
                }
                echo '</url>';
            }
            echo '</urlset>';
        }, 200, ['Content-Type' => ResponseHeaders::CONTENT_TYPE_XML, 'Cache-Control' => ResponseHeaders::CACHE_PUBLIC_REVALIDATE]);
    }

    public function robots(): IlluminateResponse
    {
        $base = rtrim((string) config('app.url'), '/');
        $body = "User-agent: *\nDisallow: /*/my/\nDisallow: /*/moderation\nDisallow: /*/search\nSitemap: ".$base."/sitemap.xml\n";

        return response($body, 200, ['Content-Type' => ResponseHeaders::CONTENT_TYPE_TEXT, 'Cache-Control' => ResponseHeaders::CACHE_PUBLIC_MAX_AGE_PREFIX.(int) config('seo.robots_cache_seconds')]);
    }

    private function writeAlternateUrl(string $url, array $links): void
    {
        echo '<url><loc>'.$this->xml($url).'</loc>';
        foreach ($links as $code => $href) {
            echo '<xhtml:link rel="alternate" hreflang="'.$this->xml($code).'" href="'.$this->xml($href).'"/>';
        }
        echo '</url>';
    }

    /** @return array{totals: array<string, int>, landings: array<string, list<array<string, string>>>} */
    private function localeStats(DiscoveryUrls $discovery): array
    {
        $totals = $categories = [];
        $groups = $this->publicQuery()
            ->leftJoin('confession_subtopics as st', function ($join) {
                $join->on('st.confession_id', 'confessions.id')
                    ->on('st.revision_id', 'confessions.public_revision_id')
                    ->on('st.locale', 'confessions.locale')
                    ->on('st.category_key', 'confessions.category_key');
            })->select('confessions.locale', 'confessions.category_key')
            ->selectRaw('COUNT(*) AS total, COUNT(DISTINCT st.content_hash) AS texts')
            ->groupBy('confessions.locale', 'confessions.category_key')->get();
        foreach ($groups as $row) {
            $totals[$row->locale] = ($totals[$row->locale] ?? 0) + (int) $row->total;
            $categories[$row->locale][(string) $row->category_key] = (int) $row->texts;
        }

        return ['totals' => $totals, 'landings' => $discovery->sitemapLandings($categories)];
    }

    private function confessionRows(string $locale, int $offset, int $remaining): \Generator
    {
        $lastId = null;
        $batchSize = max(1, min((int) config('seo.sitemap_read_batch_max'), (int) config('seo.sitemap_read_batch')));
        while ($remaining > 0) {
            $query = $this->publicQuery($locale)->orderBy('id')->limit(min($batchSize, $remaining));
            if ($lastId === null) {
                $query->offset($offset);
            } else {
                $query->where('id', '>', $lastId);
            }
            $rows = $query->get(['id', 'public_id', 'public_updated_at', 'published_at']);
            if ($rows->isEmpty()) {
                break;
            }
            foreach ($rows as $row) {
                yield $row;
                $lastId = $row->id;
                $remaining--;
            }
        }
    }

    /** @param array{totals: array<string, int>, landings: array<string, list<array<string, string>>>} $stats */
    private function pageCount(string $code, array $stats): int
    {
        $count = $stats['totals'][$code] ?? 0;
        $landings = count($stats['landings'][$code] ?? []);

        return (int) max(ceil($count / $this->confessionPageSize()), ceil(($count + $landings) / $this->limit()));
    }

    private function limit(): int
    {
        return max(1, min(self::PROTOCOL_MAX_URLS, (int) config('seo.sitemap_max_urls')));
    }

    private function confessionPageSize(): int
    {
        return max(1, $this->limit() - max(1, (int) config('seo.sitemap_reserved_urls')));
    }

    private function publicQuery(?string $locale = null): Builder
    {
        return Confession::query()->public()->toBase()
            ->when($locale !== null, fn (Builder $query) => $query->where('confessions.locale', app(LocaleRegistry::class)->contentCode($locale)));
    }

    private function xml(string $value): string
    {
        return htmlspecialchars($value, ENT_XML1 | ENT_QUOTES, 'UTF-8');
    }
}
