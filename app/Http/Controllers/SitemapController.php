<?php

namespace App\Http\Controllers;

use App\Support\Http\ResponseHeaders;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Search\DiscoveryUrls;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\Response as IlluminateResponse;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\StreamedResponse;

class SitemapController extends Controller
{
    private const PROTOCOL_MAX_URLS = 50_000;

    public function index(LocaleRegistry $locales, DiscoveryUrls $discovery): StreamedResponse
    {
        $localesList = $locales->all();
        $stats = $this->localeStats($discovery);

        return response()->stream(function () use ($localesList, $stats): void {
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
        $stats = $this->localeStats($discovery);
        $code = $localeRecord['code'];
        $parts = $this->pageCount($code, $stats);
        // Preserve old /{locale}/sitemap*.xml links after the last withdrawal.
        abort_unless($page <= $parts || ($page === 1 && ! request()->routeIs('sitemap.part')), 404);
        // Story slices retain their fixed offsets. Landing URLs use the spare
        // space in each part, including the unused tail of the last story page.
        $storyCount = $stats['totals'][$code] ?? 0;
        $offset = min(($page - 1) * $this->confessionPageSize(), $storyCount);
        $perPage = min($this->confessionPageSize(), $storyCount - $offset);
        $landingOffset = ($page - 1) * $this->limit() - $offset;
        $landings = array_slice($stats['landings'][$code] ?? [], $landingOffset, $this->limit() - $perPage);
        $base = rtrim((string) config('app.url'), '/');

        return response()->stream(function () use ($locale, $localeRecord, $landings, $base, $offset, $perPage): void {
            echo '<?xml version="1.0" encoding="UTF-8"?>';
            echo '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">';
            foreach ($landings as $links) {
                $this->writeAlternateUrl($links[$localeRecord['code']], $links);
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
        foreach ($this->publicQuery()->select('locale', 'category_key')->selectRaw('COUNT(*) AS total, SUM(CASE WHEN origin = ? THEN 0 ELSE 1 END) AS human_total', ['ai'])
            ->groupBy('locale', 'category_key')->get() as $row) {
            $total = (int) $row->total;
            $totals[$row->locale] = ($totals[$row->locale] ?? 0) + $total;
            $categories[$row->locale][(string) $row->category_key] = (int) $row->human_total;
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
        return DB::table('confessions')
            ->when($locale !== null, fn (Builder $query) => $query->where('confessions.locale', app(LocaleRegistry::class)->contentCode($locale)))
            ->where('confessions.status', 'public')
            ->whereNotNull('confessions.published_at')
            ->whereNotNull('confessions.public_revision_id')
            ->whereExists(function ($query): void {
                $query->selectRaw('1')->from('confession_revisions')
                    ->whereColumn('confession_revisions.id', 'confessions.public_revision_id')
                    ->whereColumn('confession_revisions.confession_id', 'confessions.id')
                    ->where('confession_revisions.status', 'approved');
            });
    }

    private function xml(string $value): string
    {
        return htmlspecialchars($value, ENT_XML1 | ENT_QUOTES, 'UTF-8');
    }
}
