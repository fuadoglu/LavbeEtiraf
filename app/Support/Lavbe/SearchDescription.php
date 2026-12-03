<?php

namespace App\Support\Lavbe;

final class SearchDescription
{
    public static function fromApprovedText(string $body): string
    {
        $text = trim(preg_replace('/\s+/u', ' ', $body) ?? '');
        $limit = (int) config('lavbe.seo_description_excerpt');

        if (mb_strlen($text, 'UTF-8') <= $limit) {
            return $text;
        }

        // Read one extra character to distinguish sentence/word ends from a clipped prefix.
        $prefix = mb_substr($text, 0, $limit + 1, 'UTF-8');
        preg_match_all('/[.!?…]+(?=\s)|[。！？]+/u', $prefix, $matches, PREG_OFFSET_CAPTURE);
        foreach (array_reverse($matches[0]) as [$punctuation, $offset]) {
            $sentence = substr($prefix, 0, $offset + strlen($punctuation));
            $length = mb_strlen($sentence, 'UTF-8');
            if ($length > $limit / 2 && $length <= $limit) {
                return $sentence;
            }
        }

        $clipped = mb_substr($text, 0, $limit - 1, 'UTF-8');
        $boundary = strrpos($clipped, ' ');
        if ($boundary !== false && mb_strlen(substr($clipped, 0, $boundary), 'UTF-8') > $limit / 2) {
            $clipped = substr($clipped, 0, $boundary);
        }

        return rtrim($clipped).'…';
    }
}
