<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('search_sync_state', function (Blueprint $table): void {
            $table->char('site_key', 64);
            $table->string('task', 48);
            $table->date('work_day')->nullable();
            $table->unsignedInteger('attempts')->default(0);
            $table->timestamp('attempted_at')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->primary(['site_key', 'task']);
        });
        Schema::create('search_url_checks', function (Blueprint $table): void {
            $table->foreignId('confession_id')->constrained()->cascadeOnDelete();
            $table->char('site_key', 64);
            $table->unsignedBigInteger('visibility_version');
            $table->boolean('indexed');
            $table->timestamp('checked_at');
            $table->primary(['confession_id', 'site_key']);
            $table->index(['site_key', 'checked_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('search_url_checks');
        Schema::dropIfExists('search_sync_state');
    }
};
