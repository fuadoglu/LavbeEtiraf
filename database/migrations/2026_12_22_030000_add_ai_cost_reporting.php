<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('automation_controls', function (Blueprint $table) {
            $table->unsignedInteger('monthly_budget')->nullable();
        });
        Schema::table('automation_usage', function (Blueprint $table) {
            $table->unsignedBigInteger('production_task_id')->nullable()->index();
            // Null represents missing provider usage. One unit is a millionth of a US cent.
            $table->unsignedBigInteger('estimated_microcents')->nullable();
        });
        Schema::table('ai_production_tasks', function (Blueprint $table) {
            $table->string('editor_assessment', 16)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('ai_production_tasks', function (Blueprint $table) {
            $table->dropColumn('editor_assessment');
        });
        Schema::table('automation_usage', function (Blueprint $table) {
            $table->dropIndex(['production_task_id']);
            $table->dropColumn(['production_task_id', 'estimated_microcents']);
        });
        Schema::table('automation_controls', function (Blueprint $table) {
            $table->dropColumn('monthly_budget');
        });
    }
};
