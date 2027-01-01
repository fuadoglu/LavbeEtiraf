<?php

namespace App\Support\Lavbe;

use Normalizer;

final class SearchPreview
{
    /** @return array{before: string, match: string, after: string}|null */
    public static function make(string $body, string $query, int $limit): ?array
    {
        if ($query === '') {
            return null;
        }

        $locale = app()->getLocale();
        $term = self::fold($query, $locale);
        $offset = $term === '' ? false : strpos(self::fold($body, $locale), $term);
        if ($offset === false) {
            return null;
        }

        // Map the folded match back to whole graphemes in the original text.
        $clusters = grapheme_str_split($body);
        if ($clusters === false) {
            return null;
        }
        $foldedOffset = 0;
        $start = null;
        foreach ($clusters as $index => $cluster) {
            $foldedOffset += strlen(self::fold($cluster, $locale));
            if ($foldedOffset > $offset) {
                $start ??= $index;
                if ($foldedOffset >= $offset + strlen($term)) {
                    return self::excerpt($clusters, $start, $index + 1, $limit);
                }
            }
        }

        return null;
    }

    /**
     * @param  list<string>  $clusters
     * @return array{before: string, match: string, after: string}
     */
    private static function excerpt(array $clusters, int $start, int $end, int $limit): array
    {
        $matched = implode('', array_slice($clusters, $start, $end - $start));
        $context = max(0, $limit - mb_strlen($matched));
        $left = min(mb_strlen(implode('', array_slice($clusters, 0, $start))), intdiv($context, 6));
        $right = $context - $left;

        // Both budgets count code points. Skip a cluster that straddles an edge.
        $from = $start;
        while ($from > 0 && ($left -= mb_strlen($clusters[$from - 1])) >= 0) {
            $from--;
        }
        $to = $end;
        while (isset($clusters[$to]) && ($right -= mb_strlen($clusters[$to])) >= 0) {
            $to++;
        }

        return [
            'before' => ($from > 0 ? '…' : '').implode('', array_slice($clusters, $from, $start - $from)),
            'match' => $matched,
            'after' => implode('', array_slice($clusters, $end, $to - $end)).(isset($clusters[$to]) ? '…' : ''),
        ];
    }

    public static function fold(string $value, string $locale): string
    {
        if (in_array($locale, ['az', 'tr'], true)) {
            $value = strtr($value, ["I\u{0307}" => 'i', 'İ' => 'i', 'I' => 'ı']);
        }

        $normalized = Normalizer::normalize(mb_convert_case($value, MB_CASE_FOLD), Normalizer::FORM_D);

        $latinFolded = preg_replace('/(\p{Latin})\p{M}+/u', '$1', $normalized ?: $value) ?? $value;

        return Normalizer::normalize($latinFolded, Normalizer::FORM_C) ?: $latinFolded;
    }
}
