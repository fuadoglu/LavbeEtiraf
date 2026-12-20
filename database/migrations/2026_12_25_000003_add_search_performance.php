<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('growth_search_performance', function (Blueprint $table): void {
            $table->char('site_key', 64);
            $table->string('locale', 16);
            // YYYY-MM for final totals, YYYY-MM-DD for the optional Pacific day series.
            $table->string('period', 10);
            $table->unsignedBigInteger('clicks');
            $table->unsignedBigInteger('impressions');
            $table->decimal('position', 16, 8)->nullable();
            $table->boolean('incomplete');
            $table->timestamp('fetched_at');
            $table->primary(['site_key', 'period', 'locale']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('growth_search_performance');
    }
};
