<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('ai_production_rules', function (Blueprint $table) {
            $table->id();
            $table->string('locale', 10);
            $table->string('category', 40);
            $table->string('kind', 16);
            $table->unsignedSmallInteger('minimum')->default(0);
            $table->unsignedSmallInteger('maximum')->default(0);
            $table->unsignedSmallInteger('ceiling')->default(0);
            $table->timestamps();
            $table->unique(['locale', 'category', 'kind']);
        });
        foreach (['confession', 'comment'] as $kind) {
            DB::table('ai_production_rules')->insert(['locale' => '*', 'category' => '*', 'kind' => $kind]);
        }

        Schema::create('ai_production_days', function (Blueprint $table) {
            $table->date('day');
            $table->string('locale', 10);
            $table->string('category', 40);
            $table->string('kind', 16);
            $table->unsignedSmallInteger('target');
            $table->primary(['day', 'locale', 'category', 'kind']);
        });

        Schema::create('ai_production_tasks', function (Blueprint $table) {
            $table->id();
            $table->uuid('batch_id')->index();
            $table->date('day');
            $table->string('locale', 10);
            $table->string('category', 40);
            $table->string('kind', 16);
            $table->unsignedSmallInteger('slot');
            $table->string('status', 16);
            $table->unsignedBigInteger('parent_id')->nullable()->index();
            $table->unsignedBigInteger('parent_version')->nullable();
            $table->unsignedBigInteger('published_id')->nullable();
            $table->timestamp('published_at')->nullable();
            $table->timestamp('lease_until')->nullable();
            $table->text('ciphertext')->nullable();
            $table->char('fingerprint', 64)->nullable()->unique();
            $table->char('similarity', 16)->nullable();
            $table->timestamps();
            $table->unique(['day', 'locale', 'category', 'kind', 'slot'], 'ai_daily_slot');
            $table->index(['day', 'status']);
            $table->index(['locale', 'kind', 'id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('ai_production_tasks');
        Schema::dropIfExists('ai_production_days');
        Schema::dropIfExists('ai_production_rules');
    }
};
