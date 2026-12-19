<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('confession_subtopics', function (Blueprint $table): void {
            $table->foreignId('confession_id')->primary()->constrained('confessions')->cascadeOnDelete();
            $table->foreignId('revision_id')->constrained('confession_revisions')->cascadeOnDelete();
            $table->string('locale', 10);
            $table->string('category_key', 64);
            $table->string('subtopic_key', 64)->nullable();
            $table->char('content_hash', 64);
            $table->string('method', 12);
            $table->timestamps();
            $table->index(['locale', 'category_key', 'subtopic_key', 'content_hash'], 'confession_subtopic_discovery');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('confession_subtopics');
    }
};
