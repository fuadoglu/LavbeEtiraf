<?php

namespace Tests\Unit;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class ThemeContrastTest extends TestCase
{
    public static function palettes(): array
    {
        return ['reader' => ['theme'], 'staff' => ['staff-theme']];
    }

    #[DataProvider('palettes')]
    public function test_both_palettes_keep_body_text_controls_and_statuses_legible(string $palette): void
    {
        $themes = require __DIR__.'/../../config/'.$palette.'.php';

        foreach (['day', 'night'] as $mode) {
            $theme = $themes[$mode];
            foreach (['page', 'surface', 'surface_raised'] as $background) {
                foreach (['text', 'muted', 'action', 'danger', 'success', 'warning', 'brand_logo', 'edge'] as $ink) {
                    self::assertGreaterThanOrEqual(
                        $ink === 'edge' ? 3 : 4.5,
                        $this->contrast($theme[$ink], $theme[$background]),
                        "$mode $ink on $background",
                    );
                }
            }
            self::assertGreaterThanOrEqual(4.5, $this->contrast($theme['action_contrast'], $theme['action']), "$mode button");
        }
    }

    private function contrast(string $foreground, string $background): float
    {
        $a = $this->luminance($foreground);
        $b = $this->luminance($background);

        return (max($a, $b) + 0.05) / (min($a, $b) + 0.05);
    }

    private function luminance(string $color): float
    {
        self::assertMatchesRegularExpression('/^#[0-9a-f]{6}$/i', $color);
        [$red, $green, $blue] = array_map(static function (string $pair): float {
            $value = hexdec($pair) / 255;

            return $value <= 0.04045 ? $value / 12.92 : (($value + 0.055) / 1.055) ** 2.4;
        }, str_split(substr($color, 1), 2));

        return 0.2126 * $red + 0.7152 * $green + 0.0722 * $blue;
    }
}
