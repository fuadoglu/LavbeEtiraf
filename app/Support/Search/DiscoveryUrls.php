<?php

namespace App\Support\Search;

use App\Models\Confession;
use App\Support\Lavbe\LocaleRegistry;

final readonly class DiscoveryUrls
{
    public function __construct(private LocaleRegistry $locales) {}

    public static function sitemap(string $segment, int $part): string
    {
        return rtrim((string) config('app.url'), '/').route('sitemap.part', ['locale' => $segment, 'page' => $part], false);
    }

    /**
     * Landing pages share a single alternate set in HTML and XML. Numbered pages
     * and individual stories have no equivalent translations in this catalog.
     *
     * @param  array<string, array<string, int>>|null  $knownCounts  Existing sitemap counts by locale and category.
     * @return array<string, string>
     */
    public function alternates(?string $category = null, ?array $knownCounts = null): array
    {
        $minimum = max(1, (int) config('seo.category_min_public_items'));
        if ($category !== null && $knownCounts === null) {
            $knownCounts = [];
            $counts = Confession::query()->public()->where('origin', '!=', 'ai')->where('category_key', $category)
                ->selectRaw('locale, COUNT(*) AS total')->groupBy('locale')->get();
            foreach ($counts as $count) {
                $knownCounts[$count->locale][$category] = (int) $count->total;
            }
        }

        $base = rtrim((string) config('app.url'), '/');
        $links = [];
        foreach ($this->locales->all() as $language) {
            $code = $language['code'];
            if ($category !== null && ($knownCounts[$code][$category] ?? 0) < $minimum) {
                continue;
            }

            $links[$code] = $base.'/'.$language['segment'].($category === null ? '' : '/topics/'.$category);
        }
        $fallback = $this->locales->fallback()['code'];
        if (isset($links[$fallback])) {
            $links['x-default'] = $links[$fallback];
        }

        return $links;
    }
}
