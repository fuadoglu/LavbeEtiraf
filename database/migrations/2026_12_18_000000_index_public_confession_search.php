<?php

use App\Support\Lavbe\ConfessionSearch;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('confession_search_documents')) {
            Schema::create('confession_search_documents', function (Blueprint $table): void {
                $table->foreignId('confession_id')->primary()->constrained('confessions')->cascadeOnDelete();
                $table->text('title');
                $table->text('body');
            });
        }
        if (! Schema::hasTable('confession_search_grams')) {
            Schema::create('confession_search_grams', function (Blueprint $table): void {
                $table->string('locale', 10);
                $table->char('gram', 16);
                $table->foreignId('confession_id')->constrained('confession_search_documents', 'confession_id')->cascadeOnDelete();
                $table->primary(['locale', 'gram', 'confession_id']);
                $table->index('confession_id');
            });
        }

        DB::table('confessions')->join('confession_revisions as revision', function ($join): void {
            $join->on('revision.id', '=', 'confessions.public_revision_id')
                ->on('revision.confession_id', '=', 'confessions.id')->where('revision.status', 'approved');
        })
            ->where('confessions.status', 'public')->whereNotNull('confessions.published_at')
            ->select(['confessions.id', 'confessions.locale', 'confessions.title', 'confessions.body'])
            ->chunkById(100, function ($stories): void {
                foreach ($stories as $story) {
                    ConfessionSearch::store($story->id, $story->locale, $story->title, $story->body);
                }
            }, 'confessions.id', 'id');
    }

    public function down(): void
    {
        Schema::dropIfExists('confession_search_grams');
        Schema::dropIfExists('confession_search_documents');
    }
};
