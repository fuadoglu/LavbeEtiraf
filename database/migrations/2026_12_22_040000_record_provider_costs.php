<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('provider_costs', function (Blueprint $table): void {
            $table->char('month', 7)->primary();
            $table->char('project_hash', 64);
            $table->bigInteger('reported_microcents');
            $table->unsignedBigInteger('estimated_microcents')->nullable();
            $table->dateTime('checked_at');
        });
        Schema::table('automation_usage', function (Blueprint $table): void {
            $table->index(['status', 'created_at'], 'usage_state_time');
            $table->index('created_at', 'usage_utc_time');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('provider_costs');
        Schema::table('automation_usage', function (Blueprint $table): void {
            $table->dropIndex('usage_state_time');
            $table->dropIndex('usage_utc_time');
        });
    }
};
