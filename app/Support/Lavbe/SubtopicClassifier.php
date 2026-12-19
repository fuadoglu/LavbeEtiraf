<?php

namespace App\Support\Lavbe;

use Illuminate\Container\Attributes\Scoped;
use Normalizer;

/**
 * Local nearest-example classifier. Learn inverse document frequencies across the
 * sibling labels of one language and category. Only editorial examples are cached.
 */
#[Scoped]
final class SubtopicClassifier
{
    // Require strong coverage of one example and an unambiguous winner.
    private const MINIMUM = 0.78;

    private const MARGIN = 0.08;

    private array $profiles = [];

    public function __construct(private readonly Subtopics $topics) {}

    public function classify(string $locale, string $category, string $title, string $body): ?string
    {
        $profiles = $this->profiles[$locale][$category] ??= $this->train($locale, $category);
        $scores = [];
        foreach ([$title, $body] as $field) {
            $text = $this->searchable($field, $locale);
            if ($text === '') {
                continue;
            }
            foreach ($this->matchField($profiles, $text, $locale) as $key => $score) {
                $scores[$key][] = $score;
            }
        }

        // Repetition in one field cannot manufacture confidence. Matching both
        // title and body breaks ties when the story mentions several subjects.
        $rank = array_map(static fn (array $hits) => max($hits) + (count($hits) === 2 ? 0.12 : 0.0), $scores);
        arsort($rank);
        $key = array_key_first($rank);

        return $key !== null && $rank[$key] - (array_values($rank)[1] ?? 0) >= self::MARGIN ? $key : null;
    }

    /** Prefer a specific phrase like "ended our marriage" over a nested "marriage". */
    private function matchField(array $profiles, string $text, string $locale): array
    {
        $exact = $near = [];
        foreach ($profiles as $key => $examples) {
            foreach ($examples as $example => $weights) {
                if (str_contains(' '.$text.' ', ' '.$example.' ')
                    || (in_array($locale, ['ja', 'ko'], true) && mb_strlen($example) >= 2 && str_contains($text, $example))) {
                    $exact[$key][] = $example;

                    continue;
                }
                if (! $exact && mb_strlen($example) >= 5 && ! in_array($locale, ['ja', 'ko'], true)) {
                    $score = $this->similarity($text, $example, $weights);
                    if ($score >= self::MINIMUM) {
                        $near[$key] = max($near[$key] ?? 0, $score);
                    }
                }
            }
        }
        if (! $exact) {
            return $near;
        }
        $hits = [];
        $all = array_merge(...array_values($exact));
        foreach ($exact as $key => $matches) {
            foreach ($matches as $example) {
                $remaining = $text;
                foreach ($all as $phrase) {
                    if ($phrase !== $example && str_contains($phrase, $example)) {
                        $remaining = str_replace($phrase, ' ', $remaining);
                    }
                }
                if (str_contains($remaining, $example)) {
                    $hits[$key] = 1.0;
                    break;
                }
            }
        }

        return $hits;
    }

    /** Score contiguous phrases only. Scattered trigrams in long stories are misleading. */
    private function similarity(string $text, string $example, array $weights): float
    {
        $tokens = array_map(static fn ($token) => mb_strlen($token) < 4
            ? $token : mb_substr($token, 0, max(3, intdiv(mb_strlen($token), 2))).'[^ ]{0,24}', explode(' ', $example));
        if (! preg_match_all('/(?<!\S)'.implode(' ', $tokens).'(?!\S)/u', $text, $matches)) {
            return 0.0;
        }

        $best = 0.0;
        foreach (array_unique($matches[0]) as $candidate) {
            $features = $this->features($candidate);
            $overlap = array_intersect_key($weights, $features);
            $best = max($best, array_sum($overlap) / array_sum($weights));
            // In a single long word a plural ending may occur only in the example.
            // Require a shared stem, not just a similar set of letters.
            if (count($tokens) === 1 && mb_strlen($candidate) >= 6 && str_starts_with($example, $candidate)
                && mb_strlen($example) - mb_strlen($candidate) <= 2) {
                $best = max($best, count($overlap) / count($features));
            }
        }

        return min(0.90, $best);
    }

    public static function normalize(string $text, string $locale): string
    {
        $folded = SearchPreview::fold(Normalizer::normalize($text, Normalizer::FORM_KC) ?: $text, $locale);

        return trim(preg_replace('/[^\pL\pN\pM]+/u', ' ', $folded) ?? '');
    }

    private function searchable(string $text, string $locale): string
    {
        $normalized = self::normalize($text, $locale);

        return in_array($locale, ['az', 'tr'], true)
            ? strtr($normalized, ['ə' => 'e', 'ı' => 'i'])
            : $normalized;
    }

    /** Binary term frequency keeps repeated letters and token stuffing from dominating. */
    private function features(string $text): array
    {
        $letters = mb_str_split(' '.$text.' ');
        $set = [];
        for ($i = 2, $n = count($letters); $i < $n; $i++) {
            $set[$letters[$i - 2].$letters[$i - 1].$letters[$i]] = 1;
        }

        return $set;
    }

    private function train(string $locale, string $category): array
    {
        $documents = $frequency = [];
        $extra = config('subtopic_terms.'.$locale, []);
        foreach ($this->topics->keys($category) as $key) {
            $seen = [];
            $terms = $this->topics->terms($category, $key, $locale);
            // Japanese compound labels use a middle dot to list alternatives.
            if ($locale === 'ja' && str_contains($terms[0] ?? '', '・')) {
                $terms = [...$terms, ...explode('・', $terms[0])];
            }
            foreach ([...$terms, ...($extra[$category.'.'.$key] ?? [])] as $term) {
                $text = $this->searchable($term, $locale);
                if ($text === '' || ! preg_match('/\pL/u', $text)) {
                    continue;
                }
                $grams = $this->features($text);
                $documents[$key][$text] = $grams;
                $seen += $grams;
            }
            foreach ($seen as $gram => $_) {
                $frequency[$gram] = ($frequency[$gram] ?? 0) + 1;
            }
        }

        $size = count($documents);
        foreach ($documents as $key => $examples) {
            foreach ($examples as $term => $grams) {
                foreach ($grams as $gram => $_) {
                    $documents[$key][$term][$gram] = 1 + log(($size + 1) / ($frequency[$gram] + 1));
                }
            }
        }

        return $documents;
    }
}
