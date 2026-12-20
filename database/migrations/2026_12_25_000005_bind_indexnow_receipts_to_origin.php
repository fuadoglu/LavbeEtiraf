<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('indexnow_deliveries', function (Blueprint $table): void {
            // Existing receipts have no trustworthy origin. Do not infer one or requeue them.
            $table->char('site_key', 64)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('indexnow_deliveries', function (Blueprint $table): void {
            $table->dropColumn('site_key');
        });
    }
};
