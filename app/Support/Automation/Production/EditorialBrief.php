<?php

namespace App\Support\Automation\Production;

use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\Subtopics;
use InvalidArgumentException;

final class EditorialBrief
{
    private const DIMENSIONS = [
        'voice' => ['quiet', 'candid', 'wry', 'tender', 'conflicted', 'flustered'],
        'form' => ['scene', 'memory', 'note', 'dialogue', 'habit', 'contrast'],
        'opening' => ['mid-action', 'small omission', 'overheard fragment', 'sensory detail', 'unexpected relief', 'repeated gesture'],
        'ending' => ['unfinished action', 'small decision', 'unanswered thought', 'changed routine', 'concrete image', 'plain admission'],
        'tension' => ['loyalty versus honesty', 'relief mixed with guilt', 'pride versus needing help', 'kindness with a hidden motive', 'independence versus belonging', 'envy alongside affection', 'duty versus desire', 'what I said versus what I did'],
        'perspective' => ['first time living alone', 'adult caring for another adult', 'newcomer trying to fit in', 'person usually asked for help', 'someone starting over in midlife', 'adult revisiting a once familiar place', 'person learning to set boundaries'],
    ];

    // Unicode character ranges, not token counts. Keep room for a natural ending.
    private const LENGTHS = [
        'confession' => [[170, 330], [280, 490], [390, 670], [510, 850], [690, 1080], [900, 1450]],
        'comment' => [[24, 100], [35, 135], [45, 170]],
    ];

    public static function for(string $locale, string $kind, string $category, string $day, int $slot, ?string $subject = null): array
    {
        $profile = config('editorial')[$locale] ?? null;
        $topic = app(LocaleRegistry::class)->category($category);
        if (! $profile || ! isset(self::LENGTHS[$kind], $topic['labels'][$locale]) || $slot < 1) {
            throw new InvalidArgumentException('Unknown editorial assignment.');
        }

        // Each dimension has its own shuffled deck. A retry of the same slot
        // keeps the brief, and the first six stories get six distinct voices.
        $seed = implode('|', [$day, $locale, $category, $kind]);
        $pick = static function (string $axis, array $values, ?int $position = null) use ($seed, $slot) {
            $position ??= $slot;
            $round = intdiv($position - 1, count($values));
            $order = [];
            foreach ($values as $index => $value) {
                $order[$index] = hash_hmac('sha256', "editorial|$seed|$axis|$round|$index", config('app.key'));
            }
            asort($order);

            return $values[array_keys($order)[($position - 1) % count($values)]];
        };

        [$min, $max] = $pick('length', self::LENGTHS[$kind]);
        $scale = match ($locale) {
            'ja' => 0.45, 'ko' => 0.65, default => 1,
        };
        $brief = [
            'topic' => $topic['labels'][$locale],
            'context' => $topic['descriptions'][$locale] ?? '',
            'register' => $profile['register'],
            'dialogue' => $profile['dialogue'],
            'min_chars' => (int) floor($min * $scale),
            'max_chars' => min((int) ceil($max * $scale), config('lavbe.limits.'.$kind.'_body')),
            'setting' => null, 'reference' => null,
        ];
        if ($kind === 'comment') {
            $brief['focus'] = $pick('focus', ['a choice', 'a detail', 'an alternative', 'a turning point', 'an unspoken feeling']);

            return $brief + array_fill_keys(array_keys(self::DIMENSIONS), null);
        }
        $topics = app(Subtopics::class);
        $keys = $topics->keys($category);
        if ($keys) {
            // Swap only the first two places when the previous deck ends on the
            // new opening subject. The final place stays stable across retries.
            $size = count($keys);
            $offset = ($slot - 1) % $size;
            $start = $slot - $offset;
            $position = $size <= 2 ? $offset + 1 : $slot;
            if ($size > 2 && $start > 1 && $offset < 2
                && $pick('subject', $keys, $start - 1) === $pick('subject', $keys, $start)) {
                $position = $start + 1 - $offset;
            }
            $subject ??= $pick('subject', $keys, $position);
            $brief['subtopic_key'] = $subject;
            $brief['subject'] = $topics->label($category, $subject, $locale);
            if ($brief['subject'] === '') {
                throw new InvalidArgumentException('Unknown editorial subject.');
            }
        }
        // Each six-story cycle contains five everyday scenes and one sourced scene.
        $cycle = intdiv($slot - 1, 6) + 1;
        $scenes = $pick('scene-pack', [$profile['scenes'], $profile['more_scenes']], $cycle);
        $fact = $pick('fact', $profile['facts'], $cycle);
        $brief['setting'] = $pick('setting', [$fact['setting'], ...$scenes]);
        if ($brief['setting'] === $fact['setting']) {
            $brief['reference'] = $fact['reference'];
        }
        foreach (self::DIMENSIONS as $key => $values) {
            $brief[$key] = $pick($key, $values);
        }

        return $brief;
    }

    /** Attribution stays with staff. The provider only needs the approved detail. */
    public static function instructions(array $brief): array
    {
        $brief['sourced_detail'] = isset($brief['reference']);
        unset($brief['reference'], $brief['subtopic_key']);

        return array_filter($brief, static fn ($value) => $value !== null);
    }
}
