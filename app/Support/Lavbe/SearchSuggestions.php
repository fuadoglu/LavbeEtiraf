<?php

namespace App\Support\Lavbe;

final class SearchSuggestions
{
    /**
     * Resolve only public labels. A matching subtopic may not have an archive yet.
     *
     * @param  array<int, array{key: string, label: string, icon: string}>  $categories
     * @return array{key: string, label: string, retry: ?string}|null
     */
    public static function find(string $query, string $locale, array $categories, Subtopics $topics): ?array
    {
        $term = SearchPreview::fold($query, $locale);
        $retry = config('lavbe.search_retries.'.$locale, [])[$term] ?? null;
        $needles = $retry === null ? [$term] : [$term, SearchPreview::fold($retry, $locale)];
        $exact = $partial = [];
        foreach ($categories as ['key' => $key, 'label' => $label]) {
            $labels = [$label, ...array_values($topics->labels($key, $locale))];
            foreach ($labels as $index => $name) {
                $folded = SearchPreview::fold($name, $locale);
                if (in_array($folded, $needles, true)) {
                    $exact[$key] = compact('key', 'label', 'retry');
                    break;
                }
                if (self::matchesPart($folded, $needles, $locale, $index === 0)) {
                    $partial[$key] = compact('key', 'label', 'retry');
                }
            }
        }

        // A whole label wins over parts of another label. Never guess between tied parents.
        $matches = $exact ?: $partial;

        return count($matches) === 1 ? reset($matches) : null;
    }

    /** @param  list<string>  $needles */
    private static function matchesPart(string $label, array $needles, string $locale, bool $parent): bool
    {
        // Look for a distinctive word in a category heading.
        // Japanese and Korean headings can join several words without spaces.
        $words = $parent ? preg_split('/[^\p{L}\p{M}]+/u', $label) : [];
        foreach ($needles as $term) {
            if (mb_strlen($term) >= 3 && in_array($term, $words ?: [], true)) {
                return true;
            }
            if (in_array($locale, ['ja', 'ko'], true) && mb_strlen($term) >= 2 && str_contains($label, $term)) {
                return true;
            }
        }

        return false;
    }
}
