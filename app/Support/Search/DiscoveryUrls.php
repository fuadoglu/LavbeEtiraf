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
        $minimum = $category === null ? 1 : max(1, (int) config('seo.category_min_public_items'));
        if ($knownCounts === null) {
            $stories = Confession::query()->public()->where('origin', '!=', 'ai');
            $eligible = $category === null
                ? $stories->distinct()->pluck('locale')->flip()->all()
                : $stories->where('category_key', $category)->groupBy('locale')
                    ->havingRaw('COUNT(*) >= ?', [$minimum])->pluck('locale')->flip()->all();
        } else {
            $eligible = array_filter($knownCounts, static fn (array $counts): bool => $category === null
                ? array_sum($counts) > 0
                : ($counts[$category] ?? 0) >= $minimum);
        }

        $base = rtrim((string) config('app.url'), '/');
        $links = [];
        foreach ($this->locales->all() as $language) {
            $code = $language['code'];
            if (! isset($eligible[$code])) {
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
