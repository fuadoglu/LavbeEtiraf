<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('confessions', function (Blueprint $table): void {
            $table->timestamp('participation_pruned_at')->nullable();
            $table->index(['status', 'participation_pruned_at', 'deleted_at'], 'confessions_prunable_participation');
        });
        Schema::table('moderation_appeals', function (Blueprint $table): void {
            $table->text('details')->nullable()->change();
        });
    }

    public function down(): void
    {
        // A missing explanation stays missing when rolling back this schema change.
        DB::table('moderation_appeals')->whereNull('details')->update(['details' => Crypt::encryptString('')]);
        Schema::table('moderation_appeals', function (Blueprint $table): void {
            $table->text('details')->nullable(false)->change();
        });
        Schema::table('confessions', function (Blueprint $table): void {
            $table->dropIndex('confessions_prunable_participation');
            $table->dropColumn('participation_pruned_at');
        });
    }
};
