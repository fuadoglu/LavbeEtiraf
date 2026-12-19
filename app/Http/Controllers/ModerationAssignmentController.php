<?php

namespace App\Http\Controllers;

use App\Models\Confession;
use App\Models\ModerationAppeal;
use App\Models\ModerationAudit;
use App\Models\ModeratorGrant;
use App\Models\ReportGroup;
use App\Support\Moderation\StaffDestination;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

final class ModerationAssignmentController extends Controller
{
    public function update(Request $request, string $locale, string $kind, int $caseId): RedirectResponse
    {
        $data = $request->validate(['assignment' => ['required', 'in:claim,release']]);
        $actor = $request->user();
        [$model, $route, $parameter] = match ($kind) {
            'confession' => [Confession::class, 'moderation.show', 'confessionId'],
            'report_group' => [ReportGroup::class, 'moderation.reports.show', 'groupId'],
            'appeal' => [ModerationAppeal::class, 'moderation.appeals.show', 'appealId'],
        };
        $parentId = $kind === 'confession' ? $caseId : $model::query()->findOrFail($caseId)->confession_id;

        $result = DB::transaction(function () use ($actor, $caseId, $kind, $model, $parentId, $data): bool {
            $parent = Confession::query()->whereKey($parentId)->lockForUpdate()->firstOrFail();
            $case = $kind === 'confession' ? $parent : $model::query()->whereKey($caseId)->where('confession_id', $parentId)->lockForUpdate()->firstOrFail();
            $grant = ModeratorGrant::activeForLocale($actor, $parent->locale)->lockForUpdate()->first();
            abort_unless($grant, 404);

            if ($case instanceof Confession) {
                $revision = $case->revisions()->latest('revision')->first();
                $open = $revision && $case->canReviewRevision($revision);
            } else {
                $open = $case->status === 'pending';
            }
            if (! $open) {
                return false;
            }

            $assignee = $case->staff_assignee_id;
            $claim = $data['assignment'] === 'claim';
            $next = $claim ? $actor->id : null;
            if ((string) $assignee === (string) $next) {
                return true;
            }
            if ($assignee !== null && ($claim || ((int) $assignee !== $actor->id
                && ! ModeratorGrant::activeForLocale($actor, '*')->where('role', 'admin')->lockForUpdate()->first()))) {
                return false;
            }

            $case->forceFill(['staff_assignee_id' => $next])->save();
            ModerationAudit::query()->create([
                'actor_user_id' => $actor->id,
                'grant_snapshot' => ['grant_id' => $grant->id, 'role' => $grant->role, 'locale' => $grant->locale,
                    'previous_assignee_id' => $assignee, 'next_assignee_id' => $next],
                'target_type' => $kind, 'target_key' => (string) $caseId,
                'decision' => $claim ? 'assignment_claim' : 'assignment_release',
                'previous_state' => $assignee === null ? 'unassigned' : 'assigned',
                'new_state' => $next === null ? 'unassigned' : 'assigned', 'created_at' => now(),
            ]);

            return true;
        }, (int) config('database.transaction_retries'));

        $response = redirect()->route($route, ['locale' => $locale, $parameter => $caseId] + StaffDestination::safeQuery($route, $request->query()));

        return $result ? $response->with('status', __('moderation.assignment_saved'))
            : $response->withErrors(['assignment' => __('moderation.assignment_conflict')]);
    }
}
