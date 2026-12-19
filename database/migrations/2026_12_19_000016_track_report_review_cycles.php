<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('report_groups', function (Blueprint $table) {
            $table->timestamp('review_started_at')->nullable();
            $table->string('urgent_reason', 16)->nullable();
            $table->index(['status', 'priority', 'review_started_at']);
        });
        DB::table('report_groups')->update(['review_started_at' => DB::raw('first_reported_at')]);
        DB::table('report_groups')->where('channel', 'community')->where('status', 'pending')
            ->where('priority', 'urgent')->update(['urgent_reason' => 'threat']);
        DB::table('report_groups')->where('channel', 'community')->where('status', 'pending')
            ->where('priority', 'normal')->where('last_reason_code', 'privacy')
            ->update(['priority' => 'urgent', 'urgent_reason' => 'privacy']);
    }

    public function down(): void
    {
        Schema::table('report_groups', function (Blueprint $table) {
            $table->dropIndex(['status', 'priority', 'review_started_at']);
            $table->dropColumn(['review_started_at', 'urgent_reason']);
        });
    }
};
