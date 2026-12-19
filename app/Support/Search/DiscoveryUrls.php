<?php

namespace App\Support\Search;

use App\Models\Confession;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\Subtopics;

final readonly class DiscoveryUrls
{
    public function __construct(private LocaleRegistry $locales, private Subtopics $topics) {}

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

        return $this->links($category, $eligible);
    }

    /** @param array<string, array<string, array<string, int>>> $counts */
    public function subtopicAlternates(string $category, string $subtopic, array $counts): array
    {
        $minimum = $this->topics->indexingMinimum();

        return $this->links($category, array_filter($counts,
            static fn (array $groups): bool => ($groups[$category][$subtopic] ?? 0) >= $minimum
        ), $subtopic);
    }

    /**
     * @param  array<string, array<string, int>>  $counts
     * @return array<string, list<array<string, string>>> Alternate groups by locale, ordered like the reader menu.
     */
    public function sitemapLandings(array $counts): array
    {
        $eligible = $this->topics->eligible();
        $groups = [$this->alternates(null, $counts)];
        foreach ($this->locales->catalog()['categories'] as $category) {
            $key = $category['key'];
            $groups[] = $this->alternates($key, $counts);
            foreach ($this->topics->keys($key) as $subtopic) {
                $groups[] = $this->subtopicAlternates($key, $subtopic, $eligible);
            }
        }

        $landings = [];
        foreach ($groups as $group) {
            foreach (array_keys($group) as $code) {
                if ($code !== 'x-default') {
                    $landings[$code][] = $group;
                }
            }
        }

        return $landings;
    }

    private function links(?string $category, array $eligible, ?string $subtopic = null): array
    {
        $base = rtrim((string) config('app.url'), '/');
        $links = [];
        foreach ($this->locales->all() as $language) {
            $code = $language['code'];
            if (! isset($eligible[$code])) {
                continue;
            }

            $links[$code] = $base.'/'.$language['segment'].($category === null ? '' : '/topics/'.$category)
                .($subtopic === null ? '' : '/'.$subtopic);
        }
        $fallback = $this->locales->fallback()['code'];
        if (isset($links[$fallback])) {
            $links['x-default'] = $links[$fallback];
        }

        return $links;
    }
}
