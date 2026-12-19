<?php

namespace App\Support\Moderation;

use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Pagination\LengthAwarePaginator;
use Illuminate\Support\Facades\DB;

final class StaffOutcomes
{
    /** Only anonymous totals and internal staff numbers reach the admin view. */
    public function forMonth(string $month): LengthAwarePaginator
    {
        $from = CarbonImmutable::createFromFormat('!Y-m', $month, 'UTC');
        $audit = DB::table('moderation_audits as a')
            ->whereNotNull('a.actor_user_id')
            ->where('a.created_at', '>=', $from)->where('a.created_at', '<', $from->addMonth());

        // Each report cycle has its own resolution audit, even when a later report reopens the group.
        $events = (clone $audit)->where('a.target_type', 'report_group')
            ->whereIn('a.decision', ['dismiss_report', 'hide_report', 'close_report'])
            ->selectRaw("a.actor_user_id AS staff, 'report' AS outcome, NULL AS seconds_waited")
            ->unionAll((clone $audit)->where('a.target_type', 'appeal')
                ->whereIn('a.decision', ['uphold_appeal', 'restore_appeal', 'close_appeal'])
                ->selectRaw('a.actor_user_id, a.decision, NULL'));

        // Ignore authoring, automatic publication and follow-up visibility changes.
        $seconds = DB::getDriverName() === 'sqlite'
            ? 'unixepoch(a.created_at) - unixepoch(r.created_at)'
            : 'TIMESTAMPDIFF(SECOND, r.created_at, a.created_at)';
        foreach ([
            'confession' => 'confession_revisions',
            'comment' => 'confession_comment_revisions',
            'response' => 'comment_response_revisions',
            'continuation' => 'confession_continuation_revisions',
        ] as $type => $table) {
            $reviews = (clone $audit)->where('a.target_type', $type)
                ->join($table.' as r', 'r.id', '=', 'a.revision_id')
                ->whereIn('a.decision', $type === 'confession'
                    ? ['approve', 'reject', 'request_changes'] : ['approve_'.$type, 'reject_'.$type]);
            if ($type === 'confession') {
                $reviews->join('confessions as c', 'c.id', '=', 'r.confession_id')->where('c.origin', 'guest');
            } elseif ($type === 'comment') {
                $reviews->join('confession_comments as c', 'c.id', '=', 'r.comment_id')->where('c.origin', 'guest');
            }
            $events->unionAll($reviews->selectRaw("a.actor_user_id, 'review',
                CASE WHEN a.created_at >= r.created_at THEN $seconds END"));
        }

        // Current pending reports have no historical assignee snapshot. Keep the live signal explicit.
        $events->unionAll(DB::table('report_groups')->where('status', 'pending')
            ->where(function (Builder $late): void {
                foreach (config('moderation.review_hours') as $priority => $hours) {
                    $late->orWhere(fn (Builder $queue) => $queue->where('priority', $priority)
                        ->whereRaw('COALESCE(review_started_at, first_reported_at) <= ?', [now()->subHours($hours)]));
                }
            })->selectRaw("COALESCE(staff_assignee_id, 0), 'overdue', NULL"));

        $rows = DB::query()->fromSub($events, 'events')
            ->selectRaw('staff, AVG(seconds_waited) AS mean_seconds')
            ->groupBy('staff')->orderBy('staff');
        foreach (['review', 'report', 'uphold_appeal', 'restore_appeal', 'close_appeal', 'overdue'] as $field) {
            $rows->selectRaw("COUNT(CASE WHEN outcome = ? THEN 1 END) AS $field", [$field]);
        }

        $page = request()->query('staff_page', '1');
        abort_unless(is_string($page) && preg_match('/^[1-9][0-9]{0,5}$/D', $page), 404);
        $result = $rows->paginate((int) config('lavbe.pagination.moderation'), ['*'], 'staff_page', (int) $page);
        abort_if($result->currentPage() > $result->lastPage(), 404);

        return $result->appends(request()->only(['month', 'language', 'country', 'countries_page']));
    }
}
