<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('editorial_calendar', function (Blueprint $table) {
            $table->id();
            $table->foreignId('grant_id')->nullable()->constrained('moderator_grants')->nullOnDelete();
            $table->char('submission_hash', 64)->unique();
            $table->char('fingerprint', 64);
            $table->string('locale', 16);
            $table->string('category_key', 64);
            $table->dateTime('publish_at');
            $table->text('ciphertext')->nullable();
            $table->string('status', 16);
            $table->unsignedSmallInteger('attempts')->default(0);
            $table->foreignId('confession_id')->nullable()->constrained()->nullOnDelete();
            $table->timestamps();
            $table->index(['status', 'publish_at', 'id'], 'editorial_due');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('editorial_calendar');
    }
};
