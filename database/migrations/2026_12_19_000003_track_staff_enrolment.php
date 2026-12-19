<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Existing grant holders keep their identity. An ordinary verified
        // email alone never marks a former reader as a staff candidate.
        Schema::table('users', function (Blueprint $table): void {
            $table->timestamp('staff_enrolled_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('users', fn (Blueprint $table) => $table->dropColumn('staff_enrolled_at'));
    }
};
