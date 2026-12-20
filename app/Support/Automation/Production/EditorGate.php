<?php

namespace App\Support\Automation\Production;

use App\Support\Automation\Engine;
use Illuminate\Support\Facades\DB;

final class EditorGate
{
    public static function scope(object $controls): string
    {
        return hash('sha256', json_encode([
            config('automation.policy'), Engine::profile($controls, true)['model'],
            Engine::profile($controls)['model'], config('production.brief_version'),
        ], JSON_THROW_ON_ERROR));
    }

    /** Only explicit human assessments can qualify a language. A withdrawal resets the streak. */
    public static function samples(object $controls, ?string $locale = null, ?string $kind = null): array
    {
        $minimum = config('production.editor_samples');
        $today = now(config('automation.production.timezone'));
        $records = DB::table('ai_production_tasks')
            ->where('editor_scope', self::scope($controls))
            ->when($locale, fn ($q) => $q->where('locale', $locale))
            ->when($kind, fn ($q) => $q->where('kind', $kind))
            ->whereBetween('day', [$today->copy()->subDays(config('production.editor_days') - 1)->toDateString(), $today->toDateString()])
            ->where(fn ($q) => $q->whereNotNull('editor_assessment')->orWhere('status', 'withdrawn'))
            ->orderByDesc('updated_at')->orderByDesc('id')
            ->when($locale && $kind, fn ($q) => $q->limit($minimum))
            ->get(['locale', 'kind', 'status', 'editor_assessment']);
        $counts = $stopped = [];
        foreach ($records as $record) {
            $key = $record->locale.'|'.$record->kind;
            if (isset($stopped[$key])) {
                continue;
            }
            if ($record->status !== 'published' || $record->editor_assessment !== 'natural') {
                $stopped[$key] = true;

                continue;
            }
            $counts[$key] = min($minimum, ($counts[$key] ?? 0) + 1);
        }

        return $counts;
    }

    public static function qualified(object $controls, string $locale, string $kind): bool
    {
        return (self::samples($controls, $locale, $kind)[$locale.'|'.$kind] ?? 0) >= config('production.editor_samples');
    }
}
