<?php

namespace App\Support\Moderation;

use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

final class ModerationRetention
{
    public function run(bool $apply): array
    {
        $counts = [];
        $days = (int) config('retention.rejected_days');
        if ($days > 0) {
            foreach ([
                ['confession_revisions', 'confessions', 'confession_id', null],
                ['confession_comment_revisions', 'confession_comments', 'comment_id', 'confession_id'],
                ['confession_continuation_revisions', 'confession_continuations', 'continuation_id', 'confession_id'],
                ['comment_response_revisions', 'comment_responses', 'response_id', null],
            ] as [$table, $parent, $foreignKey, $parentKey]) {
                $source = DB::table($table.' as r')->join($parent.' as p', 'p.id', '=', 'r.'.$foreignKey);
                $confession = $parentKey ? 'p.'.$parentKey : 'p.id';
                if ($parent === 'comment_responses') {
                    $source->join('confession_comments as c', 'c.id', '=', 'p.comment_id');
                    $confession = 'c.confession_id';
                }
                $fields = $table === 'confession_revisions'
                    ? ['title' => null, 'author_display_name' => null, 'subtopic_key' => null, 'body' => '', 'moderator_message' => null]
                    : ['body' => ''];
                $source->where('r.status', 'rejected')->where('r.reviewed_at', '<=', now()->subDays($days))
                    ->where(fn (Builder $query) => $query->whereNull('p.public_revision_id')
                        ->orWhereColumn('p.public_revision_id', '!=', 'r.id'))
                    ->where(function (Builder $query) use ($fields): void {
                        foreach ($fields as $field => $empty) {
                            if ($empty === null) {
                                $query->orWhereNotNull('r.'.$field);
                            } else {
                                $query->orWhere('r.'.$field, '!=', $empty);
                            }
                        }
                    });
                $counts[$table] = $this->process($source, 'r.id', $confession, $apply,
                    fn (int $id) => DB::table($table)->where('id', $id)->update($fields));
            }
        }

        $days = (int) config('retention.resolved_days');
        if ($days > 0) {
            $cutoff = now()->subDays($days);
            $reports = DB::table('report_submissions as s')->join('report_groups as g', 'g.id', '=', 's.report_group_id')
                ->where('g.status', 'resolved')->where('g.resolved_at', '<=', $cutoff)->whereNotNull('s.details');
            $counts['report_submissions'] = $this->process($reports, 's.id', 'g.confession_id', $apply,
                fn (int $id) => DB::table('report_submissions')->where('id', $id)->update(['details' => null]));

            $appeals = DB::table('moderation_appeals as a')->where('a.status', 'resolved')
                ->where('a.reviewed_at', '<=', $cutoff)->whereNotNull('a.details');
            $counts['moderation_appeals'] = $this->process($appeals, 'a.id', 'a.confession_id', $apply,
                fn (int $id) => DB::table('moderation_appeals')->where('id', $id)->update(['details' => null]));
        }

        $days = (int) config('retention.deleted_participation_days');
        if ($days > 0) {
            $deleted = DB::table('confessions as c')->where('c.status', 'deleted')
                ->where('c.deleted_at', '<=', now()->subDays($days))->whereNull('c.participation_pruned_at');
            $counts['deleted_confession_participation'] = $this->process($deleted, 'c.id', 'c.id', $apply,
                fn (int $id) => $this->pruneParticipation($id));
        }

        return $counts;
    }

    private function process(Builder $query, string $id, string $confession, bool $apply, callable $redact): int
    {
        // Report and appeal writers lock the confession before opening or resolving a case.
        foreach (['report_groups', 'moderation_appeals'] as $cases) {
            $query->whereNotExists(fn (Builder $check) => $check->from($cases)
                ->whereColumn($cases.'.confession_id', $confession)->where($cases.'.status', 'pending'));
        }

        $rows = (clone $query)->orderBy($id)->limit((int) config('retention.batch_size'))
            ->get([$id.' as record_id', $confession.' as parent_id']);
        if (! $apply) {
            return $rows->count();
        }

        $count = 0;
        foreach ($rows as $row) {
            $count += DB::transaction(function () use ($query, $row, $id, $redact): int {
                $parent = DB::table('confessions')->where('id', $row->parent_id)->lockForUpdate()->first(['id']);
                if (! $parent || ! (clone $query)->where($id, $row->record_id)->exists()) {
                    return 0;
                }
                $redact((int) $row->record_id);

                return 1;
            }, (int) config('database.transaction_retries'));
        }

        return $count;
    }

    private function pruneParticipation(int $confessionId): void
    {
        $commentIds = DB::table('confession_comments')->where('confession_id', $confessionId)->select('id');
        $responseIds = DB::table('comment_responses')->whereIn('comment_id', $commentIds)->select('id');
        $continuationIds = DB::table('confession_continuations')->where('confession_id', $confessionId)->select('id');
        $empty = ['body' => '', 'status' => 'deleted', 'public_revision_id' => null];
        DB::table('confession_comments')->where('confession_id', $confessionId)
            ->update($empty + ['idempotency_hash' => null, 'idempotency_fingerprint' => null]);
        DB::table('comment_responses')->whereIn('comment_id', $commentIds)->update($empty);
        DB::table('confession_continuations')->where('confession_id', $confessionId)->update($empty);

        DB::table('confession_comment_revisions')->whereIn('comment_id', $commentIds)->delete();
        DB::table('comment_response_revisions')->whereIn('response_id', $responseIds)->delete();
        DB::table('confession_continuation_revisions')->whereIn('continuation_id', $continuationIds)->delete();
        DB::table('comment_ownerships')->whereIn('comment_id', $commentIds)->delete();
        DB::table('confession_comment_reactions')->whereIn('comment_id', $commentIds)->delete();
        foreach (['confession_participants', 'confession_support_reactions', 'confession_follows'] as $table) {
            DB::table($table)->where('confession_id', $confessionId)->delete();
        }
        DB::table('confessions')->where('id', $confessionId)->update(['participation_pruned_at' => now(), 'support_count' => 0]);
    }
}
