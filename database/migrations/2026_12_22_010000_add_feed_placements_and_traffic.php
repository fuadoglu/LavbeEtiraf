<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('site_integration_settings', function (Blueprint $table): void {
            foreach (['home', 'topic'] as $surface) {
                $table->boolean($surface.'_slot_enabled')->default(false);
                $table->string($surface.'_slot_id', 20)->nullable();
                $table->string('mobile_'.$surface.'_slot_id', 20)->nullable();
            }
        });
        Schema::create('public_traffic_months', function (Blueprint $table): void {
            $table->char('month', 7);
            $table->string('locale', 12);
            $table->string('surface', 16);
            $table->unsignedBigInteger('responses')->default(0);
            $table->unsignedBigInteger('slot_responses')->default(0);
            $table->primary(['month', 'locale', 'surface']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('public_traffic_months');
        Schema::table('site_integration_settings', function (Blueprint $table): void {
            foreach (['home', 'topic'] as $surface) {
                $table->dropColumn([$surface.'_slot_enabled', $surface.'_slot_id', 'mobile_'.$surface.'_slot_id']);
            }
        });
    }
};
