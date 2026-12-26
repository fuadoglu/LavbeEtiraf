<?php

namespace App\Support\Moderation;

use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Models\ModerationAppeal;
use App\Models\ReportGroup;

final class CaseTarget
{
    // A deleted story or withdrawn comment leaves the case, but no readable target.
    public static function resolve(
        ReportGroup|ModerationAppeal $case,
        Confession $story,
        bool $lock = false,
    ): Confession|ConfessionComment|null {
        abort_unless((int) $case->confession_id === $story->id, 404);
        if ($case->target_type === 'confession') {
            abort_unless((int) $case->target_id === $story->id, 404);
            $target = $story;
        } else {
            abort_unless($case->target_type === 'comment', 404);
            $query = ConfessionComment::query()->whereKey($case->target_id);
            $target = ($lock ? $query->lockForUpdate() : $query)->first();
            if (! $target) {
                return null;
            }
            abort_unless((int) $target->confession_id === $story->id, 404);
            if (in_array($target->status, ['withdrawn', 'deleted'], true)) {
                return null;
            }
        }

        return $story->status === 'deleted' || $story->deleted_at ? null : $target;
    }

    // The missing-target marker cannot be replayed against an existing revision.
    public static function forDecision(
        ReportGroup|ModerationAppeal $case,
        Confession $story,
        int $version,
        int $revision,
        string $decision,
    ): Confession|ConfessionComment|null {
        $target = self::resolve($case, $story, lock: true);
        abort_unless(($target || $decision === 'close')
            && ($target?->lock_version ?? 0) === $version
            && (int) $target?->public_revision_id === $revision, 409);

        return $target;
    }
}
