<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('ai_production_tasks', function (Blueprint $table): void {
            $table->json('premise_signatures')->nullable();
            $table->index(['kind', 'id'], 'production_recent_stories');
        });
    }

    public function down(): void
    {
        Schema::table('ai_production_tasks', function (Blueprint $table): void {
            $table->dropIndex('production_recent_stories');
            $table->dropColumn('premise_signatures');
        });
    }
};
