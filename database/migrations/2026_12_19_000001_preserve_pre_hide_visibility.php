<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('confessions', function (Blueprint $table): void {
            $table->boolean('public_before_hide')->default(false);
        });

        // Missing history must never grant publication rights.
        DB::table('confessions')->where('status', 'hidden')->select('id')->chunkById(250, function ($items): void {
            $ids = $items->pluck('id');
            $hides = DB::table('moderation_audits')->where('target_type', 'confession')
                ->whereIn('target_key', $ids->map(fn ($id) => (string) $id))
                ->where('decision', 'hide')->where('new_state', 'hidden')
                ->groupBy('target_key')->selectRaw('MAX(id) as id');
            $previouslyPublic = DB::table('moderation_audits')->whereIn('id', $hides)
                ->where('previous_state', 'public')->pluck('target_key');
            DB::table('confessions')->whereIn('id', $previouslyPublic)->where('status', 'hidden')
                ->update(['public_before_hide' => true]);
        });
    }

    public function down(): void
    {
        Schema::table('confessions', fn (Blueprint $table) => $table->dropColumn('public_before_hide'));
    }
};
