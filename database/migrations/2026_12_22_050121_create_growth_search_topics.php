<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('growth_search_topics', function (Blueprint $table): void {
            $table->char('site_key', 64);
            $table->char('month', 7);
            $table->string('locale', 10);
            $table->char('country', 3);
            $table->string('category_key', 40);
            $table->string('intent', 12);
            $table->unsignedBigInteger('impressions');
            $table->unsignedBigInteger('clicks');
            $table->timestamp('fetched_at');
            $table->primary(['site_key', 'month', 'locale', 'country', 'category_key', 'intent'], 'search_topic_pk');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('growth_search_topics');
    }
};
