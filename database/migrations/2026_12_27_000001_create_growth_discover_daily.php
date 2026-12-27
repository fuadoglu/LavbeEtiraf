<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('growth_discover_daily', function (Blueprint $table): void {
            $table->char('site_key', 64);
            $table->date('day');
            $table->unsignedBigInteger('clicks');
            $table->unsignedBigInteger('impressions');
            $table->timestamp('fetched_at');
            $table->primary(['site_key', 'day']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('growth_discover_daily');
    }
};
