<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        foreach (['confessions', 'report_groups', 'moderation_appeals'] as $name) {
            Schema::table($name, function (Blueprint $table): void {
                $table->foreignId('staff_assignee_id')->nullable()->constrained('users')->nullOnDelete();
                $table->index(['staff_assignee_id', 'status']);
            });
        }
    }

    public function down(): void
    {
        foreach (['confessions', 'report_groups', 'moderation_appeals'] as $name) {
            Schema::table($name, function (Blueprint $table): void {
                $table->dropForeign(['staff_assignee_id']);
                $table->dropIndex(['staff_assignee_id', 'status']);
                $table->dropColumn('staff_assignee_id');
            });
        }
    }
};
