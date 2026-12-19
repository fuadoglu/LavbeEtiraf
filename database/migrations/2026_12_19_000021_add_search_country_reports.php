<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('growth_search_countries', function (Blueprint $table): void {
            $table->char('month', 7);
            $table->string('locale', 16);
            $table->char('country', 3);
            $table->unsignedBigInteger('impressions');
            $table->unsignedBigInteger('clicks');
            $table->timestamp('fetched_at');
            $table->primary(['month', 'locale', 'country']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('growth_search_countries');
    }
};
