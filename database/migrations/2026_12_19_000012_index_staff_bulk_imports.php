<?php

use App\Support\Moderation\BulkImportHistory;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('bulk_import_rows', function (Blueprint $table): void {
            $table->foreignId('revision_id')->primary()->constrained('confession_revisions')->cascadeOnDelete();
            $table->char('fingerprint', 64);
            // Only an explicitly permitted reprint can use the nullable slot.
            $table->boolean('original')->nullable();
            $table->unique(['fingerprint', 'original'], 'bulk_original_unique');
        });

        // Rebuild only from actual bulk receipts, never from ordinary guest submissions.
        DB::table('moderation_audits as approvals')
            ->join('moderation_audits as batches', 'batches.target_key', '=', 'approvals.request_id')
            ->join('confession_revisions as revisions', 'revisions.id', '=', 'approvals.revision_id')
            ->join('confessions as stories', 'stories.id', '=', 'revisions.confession_id')
            ->where('batches.target_type', 'staff_bulk_import')->where('batches.decision', 'bulk_publish')
            ->where('approvals.target_type', 'confession')->where('approvals.decision', 'approve')
            ->whereColumn('approvals.actor_user_id', 'batches.actor_user_id')
            ->select(['revisions.id as revision_id', 'revisions.body', 'stories.locale'])
            ->chunkById(100, function ($rows): void {
                $bodies = $rows->map(fn ($row) => BulkImportHistory::fingerprint($row->locale, $row->body));
                $known = DB::table('bulk_import_rows')->whereIn('fingerprint', $bodies)->pluck('fingerprint')->flip()->all();
                $records = [];
                foreach ($rows as $index => $row) {
                    $key = $bodies[$index];
                    $records[] = ['revision_id' => $row->revision_id, 'fingerprint' => $key, 'original' => isset($known[$key]) ? null : true];
                    $known[$key] = true;
                }
                DB::table('bulk_import_rows')->insert($records);
            }, 'revisions.id', 'revision_id');
    }

    public function down(): void
    {
        Schema::dropIfExists('bulk_import_rows');
    }
};
