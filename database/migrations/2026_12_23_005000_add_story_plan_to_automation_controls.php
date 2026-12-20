<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('automation_controls', function (Blueprint $table) {
            $table->string('story_model', 120)->nullable();
            $table->boolean('story_rotation')->default(false);
        });
    }

    public function down(): void
    {
        Schema::table('automation_controls', function (Blueprint $table) {
            $table->dropColumn(['story_model', 'story_rotation']);
        });
    }
};
