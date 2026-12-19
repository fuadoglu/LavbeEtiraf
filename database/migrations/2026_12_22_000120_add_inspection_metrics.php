<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('search_url_checks', function (Blueprint $table): void {
            $table->string('reason', 32)->nullable();
            $table->unsignedBigInteger('first_pass_seconds')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('search_url_checks', function (Blueprint $table): void {
            $table->dropColumn(['reason', 'first_pass_seconds']);
        });
    }
};
