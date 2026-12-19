<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        foreach (['confessions', 'confession_comments'] as $name) {
            Schema::table($name, function (Blueprint $table) {
                $table->string('origin', 12)->default('unknown');
                $table->timestamp('first_published_at')->nullable();
                $table->index(['first_published_at', 'origin']);
            });
            DB::table($name)->whereNotNull('published_at')->update(['first_published_at' => DB::raw('published_at')]);
        }
        // An attested bulk import has a staff operator. Never infer authorship from an alias.
        DB::table('confessions')->whereIn('id', DB::table('confession_revisions as r')
            ->join('bulk_import_rows as b', 'b.revision_id', '=', 'r.id')->select('r.confession_id'))->update(['origin' => 'staff']);
        Schema::create('automation_controls', function (Blueprint $table) {
            $table->unsignedInteger('id')->primary();
            $table->unsignedInteger('version')->default(1);
            foreach (['generate', 'review', 'publish', 'approve'] as $switch) {
                $table->boolean($switch)->default(false);
            }
            $table->json('languages');
            $table->json('pilot');
            $table->unsignedInteger('generation_budget')->default(0);
            $table->unsignedInteger('review_budget')->default(0);
            $table->timestamps();
        });
        DB::table('automation_controls')->insert(['id' => 1, 'languages' => '[]', 'pilot' => '[]', 'created_at' => now(), 'updated_at' => now()]);
        Schema::create('automation_usage', function (Blueprint $table) {
            $table->id();
            $table->date('day');
            $table->string('purpose', 16);
            $table->string('locale', 12);
            $table->string('kind', 16);
            $table->string('model', 120);
            $table->unsignedInteger('reserved_cents');
            $table->string('status', 16);
            // Application-supplied UTC time, independent of legacy TIMESTAMP defaults.
            $table->dateTime('created_at');
            $table->index(['day', 'purpose']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('automation_usage');
        Schema::dropIfExists('automation_controls');
        foreach (['confession_comments', 'confessions'] as $table) {
            Schema::table($table, function (Blueprint $t) {
                $t->dropIndex(['first_published_at', 'origin']);
                $t->dropColumn(['first_published_at', 'origin']);
            });
        }
    }
};
