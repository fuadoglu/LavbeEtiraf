<?php

namespace App\Support\Automation\Production;

use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\Subtopics;
use DateTimeImmutable;
use DateTimeZone;
use InvalidArgumentException;

/** Candidate briefs, not permission to call a provider or to publish. */
final class StoryCalendar
{
    // Each language has two quiet days and two double days in every twelve.
    private const PACE = [1, 2, 1, 0, 1, 1, 1, 2, 0, 1, 1, 1];

    private array $deck = [];

    private array $offsets;

    public function __construct(LocaleRegistry $locales, private Subtopics $subjects)
    {
        $this->offsets = array_flip(array_column($locales->all(), 'code'));
        // Stagger category phases so different-sized groups remain evenly
        // spaced, including the two assignments straddling the cycle boundary.
        $categories = $locales->catalog()['categories'];
        foreach ($categories as $position => $topic) {
            $phase = ($position + 0.5) / count($categories);
            $category = $topic['key'];
            $keys = $subjects->keys($category);
            foreach ($keys as $index => $key) {
                $this->deck[] = [($index + $phase) / count($keys), $category, $key];
            }
        }
        sort($this->deck);
    }

    public function cycle(): int
    {
        return count($this->deck);
    }

    /** @return array<string,string> Category to subtopic key, in planning order. */
    public function on(string $locale, string $day): array
    {
        $index = $this->offsets[$locale] ?? throw new InvalidArgumentException('Unknown language');
        $date = new DateTimeImmutable($day, new DateTimeZone('UTC'));
        $days = intdiv($date->getTimestamp(), 86400) + $index;
        $step = $days % count(self::PACE);
        $start = intdiv($days, count(self::PACE)) * array_sum(self::PACE)
            + array_sum(array_slice(self::PACE, 0, $step)) + $index * 4;
        $slots = [];
        for ($n = 0; $n < self::PACE[$step]; $n++) {
            [, $category, $key] = $this->deck[($start + $n) % $this->cycle()];
            if (isset($slots[$category])) {
                throw new InvalidArgumentException('Duplicate daily category in the editorial calendar.');
            }
            $slots[$category] = $key;
        }

        return $slots;
    }

    public function preview(string $locale, string $day): array
    {
        $start = new DateTimeImmutable($day, new DateTimeZone('UTC'));
        $days = [];
        for ($i = 0; $i < $this->cycle(); $i++) {
            $date = $start->modify("+$i days")->format('Y-m-d');
            $days[$date] = [];
            foreach ($this->on($locale, $date) as $category => $key) {
                $days[$date][$category] = $this->subjects->label($category, $key, $locale);
            }
        }

        return $days;
    }
}
