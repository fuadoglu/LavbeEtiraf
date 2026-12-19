<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('moderation_audits', function (Blueprint $table): void {
            $table->index(['target_type', 'created_at', 'actor_user_id'], 'moderation_audits_month_actor');
        });
    }

    public function down(): void
    {
        Schema::table('moderation_audits', function (Blueprint $table): void {
            $table->dropIndex('moderation_audits_month_actor');
        });
    }
};
