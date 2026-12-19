<?php

namespace App\Http\Controllers;

use App\Models\Confession;
use App\Models\ModeratorGrant;
use App\Support\Moderation\StaffDestination;
use App\Support\Moderation\SubtopicDecision;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class ModerateSubtopicController extends Controller
{
    public function __invoke(Request $request, string $locale, int $confessionId, SubtopicDecision $decision): RedirectResponse
    {
        $actor = $request->user();
        $data = $request->validate([
            'revision_id' => ['required', 'integer', 'min:1'],
            'selection' => ['required', 'string', 'max:64'],
            'previous' => ['required', 'string', 'size:64'],
        ]);
        DB::transaction(function () use ($actor, $data, $confessionId, $decision): void {
            $story = Confession::query()->public()->where('origin', '!=', 'ai')->lockForUpdate()->findOrFail($confessionId);
            $grant = ModeratorGrant::activeForLocale($actor, $story->locale)->lockForUpdate()->firstOrFail();
            abort_unless((int) $story->public_revision_id === (int) $data['revision_id'], 409);
            $decision->apply($story, $grant, $data['selection'], (string) Str::uuid(), $data['previous']);
        }, (int) config('database.transaction_retries'));

        $back = StaffDestination::safeQuery('moderation.queue', (array) $request->query('back', []));

        return redirect()->route('moderation.show', compact('locale', 'confessionId', 'back') + ['revision_id' => $data['revision_id']])
            ->with('topic_updated', true);
    }
}
