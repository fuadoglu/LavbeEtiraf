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

        $pattern = '~'.preg_quote($query, '~').'~iu';
        if (preg_match($pattern, $body, $found, PREG_OFFSET_CAPTURE) === 1) {
            [$matched, $start] = $found[0];
            $end = $start + strlen($matched);
        } else {
            $range = self::accentInsensitiveRange($body, $query, app()->getLocale());
            if ($range === null) {
                return null;
            }
            [$start, $end] = $range;
            $matched = substr($body, $start, $end - $start);
        }

        $before = substr($body, 0, $start);
        $after = substr($body, $end);
        $context = max(0, $limit - mb_strlen($matched));
        $left = min(mb_strlen($before), intdiv($context, 6));
        $right = min(mb_strlen($after), $context - $left);

        return [
            'before' => ($left < mb_strlen($before) ? '…' : '').($left === 0 ? '' : mb_substr($before, -$left)),
            'match' => $matched,
            'after' => mb_substr($after, 0, $right).($right < mb_strlen($after) ? '…' : ''),
        ];
    }

    /** @return array{int, int}|null */
    private static function accentInsensitiveRange(string $body, string $query, string $locale): ?array
    {
        $term = self::fold($query, $locale);
        $offset = $term === '' ? false : strpos(self::fold($body, $locale), $term);
        if ($offset === false) {
            return null;
        }

        // Preserve the original spelling and full graphemes in the preview.
        preg_match_all('/\X/u', $body, $clusters, PREG_OFFSET_CAPTURE);
        $foldedOffset = 0;
        $start = null;
        foreach ($clusters[0] as [$cluster, $byteOffset]) {
            $foldedOffset += strlen(self::fold($cluster, $locale));
            if ($foldedOffset > $offset) {
                $start ??= $byteOffset;
                if ($foldedOffset >= $offset + strlen($term)) {
                    return [$start, $byteOffset + strlen($cluster)];
                }
            }
        }

        return null;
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
