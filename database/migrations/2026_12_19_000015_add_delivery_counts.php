<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('growth_months', function (Blueprint $table): void {
            $table->unsignedBigInteger('measured_responses')->nullable();
            $table->unsignedBigInteger('ad_responses')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('growth_months', function (Blueprint $table): void {
            $table->dropColumn(['measured_responses', 'ad_responses']);
        });
    }
};
