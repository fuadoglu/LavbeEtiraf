<?php

namespace App\Http\Controllers;

use App\Models\Confession;
use App\Models\ModerationAudit;
use App\Models\ModeratorGrant;
use App\Support\Lavbe\SubtopicIndex;
use App\Support\Lavbe\Subtopics;
use App\Support\Moderation\StaffDestination;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class ModerateSubtopicController extends Controller
{
    public function __invoke(Request $request, string $locale, int $confessionId, SubtopicIndex $index, Subtopics $topics): RedirectResponse
    {
        $actor = $request->user();
        $data = $request->validate([
            'revision_id' => ['required', 'integer', 'min:1'],
            'selection' => ['required', 'string', 'max:64'],
            'previous' => ['required', 'string', 'size:64'],
        ]);
        DB::transaction(function () use ($actor, $data, $confessionId, $index, $topics): void {
            $story = Confession::query()->public()->where('origin', '!=', 'ai')->lockForUpdate()->findOrFail($confessionId);
            $grant = ModeratorGrant::activeForLocale($actor, $story->locale)->lockForUpdate()->firstOrFail();
            $revision = (int) $data['revision_id'];
            $category = (string) $story->category_key;
            abort_unless($topics->keys($category), 404);
            $current = $topics->assignment($story);
            abort_unless((int) $story->public_revision_id === $revision && hash_equals($current['token'], $data['previous']), 409);
            $choice = $data['selection'];
            if ($choice === $current['selection']) {
                return;
            }
            if ($choice === 'auto') {
                DB::table('confession_subtopics')->where('confession_id', $story->id)->delete();
                $index->refresh($story->id);
            } else {
                abort_unless($choice === 'none' || in_array($choice, $topics->keys($category), true), 422);
                $index->override($story->id, $revision, $choice === 'none' ? null : $choice);
            }
            $updated = $topics->assignment($story);
            if ($updated['selection'] !== $current['selection'] || $updated['key'] !== $current['key']) {
                ModerationAudit::query()->create([
                    'actor_user_id' => $actor->id, 'grant_snapshot' => ['role' => $grant->role, 'locale' => $grant->locale],
                    'target_type' => 'confession', 'target_key' => (string) $story->id,
                    'revision_id' => $revision, 'decision' => 'set_subtopic',
                    'previous_state' => $current['selection'], 'new_state' => $updated['selection'],
                    'request_id' => (string) Str::uuid(), 'created_at' => now(),
                ]);
            }
        }, (int) config('database.transaction_retries'));

        $back = StaffDestination::safeQuery('moderation.queue', (array) $request->query('back', []));

        return redirect()->route('moderation.show', compact('locale', 'confessionId', 'back') + ['revision_id' => $data['revision_id']])
            ->with('topic_updated', true);
    }
}
