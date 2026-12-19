<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('adsense_regions', function (Blueprint $table): void {
            $table->char('month', 7);
            $table->string('locale', 12);
            $table->char('region', 2);
            $table->unsignedBigInteger('impressions');
            $table->bigInteger('usd_micros');
            $table->timestamp('fetched_at');
            $table->primary(['month', 'locale', 'region']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('adsense_regions');
    }
};
