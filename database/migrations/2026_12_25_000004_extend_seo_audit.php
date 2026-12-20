<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('seo_check_results', function (Blueprint $table): void {
            $table->char('origin_hash', 64)->nullable();
            $table->unsignedBigInteger('privacy')->nullable();
            $table->unsignedBigInteger('service_error')->nullable();
            $table->json('samples')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('seo_check_results', function (Blueprint $table): void {
            $table->dropColumn(['origin_hash', 'privacy', 'service_error', 'samples']);
        });
    }
};
