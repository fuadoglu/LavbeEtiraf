<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('site_integration_settings', function (Blueprint $table): void {
            $table->boolean('ads_txt_enabled')->default(false);
            $table->string('mobile_story_slot_id', 20)->nullable();
        });
        Schema::table('growth_months', function (Blueprint $table): void {
            $table->unsignedBigInteger('ad_page_views')->nullable();
            $table->decimal('active_view_pct', 5, 2)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('growth_months', function (Blueprint $table): void {
            $table->dropColumn(['ad_page_views', 'active_view_pct']);
        });
        Schema::table('site_integration_settings', function (Blueprint $table): void {
            $table->dropColumn(['ads_txt_enabled', 'mobile_story_slot_id']);
        });
    }
};
