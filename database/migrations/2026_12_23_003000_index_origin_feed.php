<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('confessions', function (Blueprint $table): void {
            $table->index(['locale', 'status', 'origin', 'published_at', 'id'], 'confessions_public_origin_feed');
        });
    }

    public function down(): void
    {
        Schema::table('confessions', function (Blueprint $table): void {
            $table->dropIndex('confessions_public_origin_feed');
        });
    }
};
