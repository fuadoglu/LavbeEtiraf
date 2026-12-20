<?php

namespace Tests;

use App\Support\Automation\Engine;
use App\Support\Automation\Production\EditorGate;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

trait SeedsEditorEvidence
{
    private function seedEvidence(string $locale, string $kind = 'confession'): void
    {
        $scope = EditorGate::scope(Engine::controls());
        for ($slot = 1; $slot <= config('production.editor_samples'); $slot++) {
            DB::table('ai_production_tasks')->insert([
                'editor_scope' => $scope, 'locale' => $locale, 'kind' => $kind, 'category' => 'family',
                'day' => Engine::today(), 'batch_id' => (string) Str::uuid(), 'slot' => $slot,
                'status' => 'published', 'editor_assessment' => 'natural', 'updated_at' => now(),
            ]);
        }
    }
}
