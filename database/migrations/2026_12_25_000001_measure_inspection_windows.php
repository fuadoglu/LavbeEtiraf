<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('search_sync_state', fn (Blueprint $table) => $table->string('last_issue', 24)->nullable());
        Schema::table('search_url_checks', function (Blueprint $table) {
            $table->timestamp('last_crawled_at')->nullable();
            $table->unsignedBigInteger('first_fresh_pass_seconds')->nullable();
            $table->json('observed_windows')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('search_sync_state', fn (Blueprint $table) => $table->dropColumn('last_issue'));
        Schema::table('search_url_checks', fn (Blueprint $table) => $table->dropColumn(['last_crawled_at', 'first_fresh_pass_seconds', 'observed_windows']));
    }
};
