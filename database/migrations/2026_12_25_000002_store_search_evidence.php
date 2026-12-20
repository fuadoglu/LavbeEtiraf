<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('search_evidence', function (Blueprint $table): void {
            $table->id();
            $table->char('site_key', 64);
            $table->foreignId('confession_id')->constrained()->cascadeOnDelete();
            $table->unsignedBigInteger('visibility_version');
            $table->unsignedBigInteger('public_revision_id');
            $table->string('engine', 20);
            $table->string('source', 16);
            $table->string('signal', 24);
            $table->unsignedBigInteger('value')->nullable();
            $table->dateTime('observed_at');
            $table->dateTime('created_at');
            $table->char('fingerprint', 64)->unique();
            $table->index(['site_key', 'engine', 'signal', 'observed_at'], 'evidence_filter');
            $table->index(['confession_id', 'visibility_version', 'public_revision_id', 'engine', 'observed_at'], 'evidence_version');
            $table->index(['site_key', 'observed_at', 'id'], 'evidence_recent');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('search_evidence');
    }
};
