<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Keep the existing approval column fail-closed for old application versions.
        Schema::table('confessions', function (Blueprint $table): void {
            $table->unsignedBigInteger('ad_rejection_visibility_version')->nullable();
        });

        Schema::create('growth_months', function (Blueprint $table): void {
            $table->char('month', 7);
            $table->string('locale', 16);
            $table->unsignedBigInteger('indexed_pages')->nullable();
            $table->unsignedBigInteger('impressions')->nullable();
            $table->unsignedBigInteger('clicks')->nullable();
            $table->unsignedBigInteger('ad_impressions')->nullable();
            $table->decimal('earnings', 16, 4)->nullable();
            $table->char('currency', 3)->nullable();
            $table->timestamp('search_updated_at')->nullable();
            $table->timestamp('ads_updated_at')->nullable();
            $table->primary(['month', 'locale']);
        });

        Schema::create('scheduled_job_statuses', function (Blueprint $table): void {
            $table->string('job', 48)->primary();
            $table->timestamp('succeeded_at')->nullable();
            $table->timestamp('failed_at')->nullable();
        });

        Schema::create('seo_check_results', function (Blueprint $table): void {
            $table->string('locale', 16)->primary();
            $table->timestamp('checked_at');
            $table->unsignedBigInteger('checked');
            $table->unsignedBigInteger('unavailable');
            $table->unsignedBigInteger('wrong_canonical');
            $table->unsignedBigInteger('not_indexable');
            $table->unsignedBigInteger('missing_link');
            $table->unsignedBigInteger('sitemap_errors');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('seo_check_results');
        Schema::dropIfExists('scheduled_job_statuses');
        Schema::dropIfExists('growth_months');
        Schema::table('confessions', fn (Blueprint $table) => $table->dropColumn('ad_rejection_visibility_version'));
    }
};
