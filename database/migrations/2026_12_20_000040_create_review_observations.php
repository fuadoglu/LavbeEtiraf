<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('ai_review_pilots', function (Blueprint $table): void {
            $table->char('scope', 64)->primary();
            $table->timestamp('stopped_at')->nullable();
        });

        // Metadata only. No prompt, provider response, author, session or duplicate of the revision text.
        Schema::create('ai_reviews', function (Blueprint $table): void {
            $table->id();
            $table->char('scope', 64);
            $table->string('model', 128);
            $table->string('policy', 128);
            $table->string('locale', 10);
            $table->string('kind', 16);
            $table->unsignedBigInteger('confession_id');
            $table->unsignedBigInteger('target_id');
            $table->unsignedBigInteger('revision_id');
            $table->unsignedInteger('parent_version');
            $table->unsignedInteger('target_version');
            $table->string('state', 16);
            $table->string('verdict', 16)->nullable();
            $table->string('reason', 32)->nullable();
            $table->unsignedInteger('duration_ms')->nullable();
            $table->string('human_decision', 24)->nullable();
            $table->unsignedInteger('wait_seconds')->nullable();
            $table->boolean('sample')->default(false);
            $table->timestamp('hidden_at')->nullable();
            $table->timestamp('restored_at')->nullable();
            // Application-supplied UTC time, independent of legacy TIMESTAMP defaults.
            $table->dateTime('created_at');
            $table->unique(['kind', 'revision_id']);
            $table->index(['scope', 'state', 'id']);
            $table->index(['state', 'created_at']);
            $table->index(['locale', 'sample', 'id']);
            $table->index(['locale', 'verdict', 'id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('ai_reviews');
        Schema::dropIfExists('ai_review_pilots');
    }
};
