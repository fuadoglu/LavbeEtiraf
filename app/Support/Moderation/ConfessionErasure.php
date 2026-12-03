<?php

namespace App\Support\Moderation;

use App\Models\Confession;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\DB;

final class ConfessionErasure
{
    public static function scrub(Confession $confession, CarbonInterface $deletedAt): void
    {
        $confession->forceFill([
            'status' => 'deleted',
            'title' => '',
            'body' => '',
            'excerpt' => null,
            'category_key' => null,
            'response_expectation' => null,
            'public_revision_id' => null,
            'published_at' => null,
            'public_updated_at' => null,
            'unique_read_count' => 0,
            'submission_key_hash' => null,
            'payload_fingerprint' => null,
            'author_alias' => null,
            'deleted_at' => $deletedAt,
            'republish_requested_at' => null,
            'staff_assignee_id' => null,
        ]);
        foreach (['confession_ownerships', 'confession_readers', 'confession_revisions'] as $table) {
            DB::table($table)->where('confession_id', $confession->id)->delete();
        }
    }
}
