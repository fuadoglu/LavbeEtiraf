<?php

namespace App\Support\Moderation;

use App\Models\Confession;
use App\Models\ModerationAudit;
use App\Models\ModeratorGrant;
use App\Support\Lavbe\SubtopicIndex;
use App\Support\Lavbe\Subtopics;
use Illuminate\Support\Facades\DB;

/** Called in the approval or correction transaction with publication and grant locked. */
final readonly class SubtopicDecision
{
    public function __construct(private SubtopicIndex $index, private Subtopics $topics) {}

    public function apply(Confession $story, ModeratorGrant $grant, string $choice, string $requestId, ?string $previous = null): void
    {
        $keys = $this->topics->keys((string) $story->category_key);
        abort_unless($keys && $story->origin !== 'ai', 404);
        $current = $this->topics->assignment($story);
        abort_if($previous !== null && ! hash_equals($current['token'], $previous), 409);
        if ($choice === $current['selection']) {
            return;
        }
        if ($choice === 'auto') {
            DB::table('confession_subtopics')->where('confession_id', $story->id)->delete();
            $this->index->refresh($story->id);
        } else {
            abort_unless($choice === 'none' || in_array($choice, $keys, true), 422);
            $this->index->override($story->id, $story->public_revision_id, $choice === 'none' ? null : $choice);
        }
        ModerationAudit::query()->create([
            'actor_user_id' => $grant->user_id, 'grant_snapshot' => ['role' => $grant->role, 'locale' => $grant->locale],
            'target_type' => 'confession', 'target_key' => (string) $story->id,
            'revision_id' => $story->public_revision_id, 'decision' => 'set_subtopic',
            'previous_state' => $current['selection'], 'new_state' => $choice,
            'request_id' => $requestId, 'created_at' => now(),
        ]);
    }
}
