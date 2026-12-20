<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('automation_usage', function (Blueprint $table) {
            $table->unsignedInteger('elapsed_ms')->nullable();
            $table->boolean('quality_flagged')->nullable();
        });
        Schema::table('ai_production_tasks', function (Blueprint $table) {
            $table->char('editor_scope', 64)->nullable();
            $table->index(['editor_scope', 'locale', 'kind', 'day'], 'ai_editor_samples');
        });
    }

    public function down(): void
    {
        Schema::table('ai_production_tasks', function (Blueprint $table) {
            $table->dropIndex('ai_editor_samples');
            $table->dropColumn('editor_scope');
        });
        Schema::table('automation_usage', fn (Blueprint $table) => $table->dropColumn(['elapsed_ms', 'quality_flagged']));
    }
};
