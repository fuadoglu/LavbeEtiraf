<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('ai_production_tasks', function (Blueprint $table): void {
            $table->char('title_hash', 64)->nullable()->unique();
            $table->char('premise_hash', 64)->nullable()->unique();
            $table->char('opening_hash', 64)->nullable();
            $table->char('ending_hash', 64)->nullable();
            $table->json('brief')->nullable();
            $table->index(['day', 'locale', 'kind', 'category'], 'production_history');
        });
        Schema::table('automation_usage', function (Blueprint $table): void {
            $table->unsignedInteger('input_tokens')->nullable();
            $table->unsignedInteger('output_tokens')->nullable();
            $table->string('failure_code', 24)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('automation_usage', function (Blueprint $table): void {
            $table->dropColumn(['input_tokens', 'output_tokens', 'failure_code']);
        });
        Schema::table('ai_production_tasks', function (Blueprint $table): void {
            $table->dropIndex('production_history');
            $table->dropUnique(['title_hash']);
            $table->dropUnique(['premise_hash']);
            $table->dropColumn(['title_hash', 'premise_hash', 'opening_hash', 'ending_hash', 'brief']);
        });
    }
};
