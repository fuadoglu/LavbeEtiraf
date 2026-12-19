<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        foreach (['comment_ownerships', 'confession_ownerships'] as $name) {
            Schema::table($name, fn (Blueprint $table) => $table->index('recovery_token_hash'));
        }
        Schema::table('confession_ownerships', fn (Blueprint $table) => $table->index('session_token_hash'));
    }

    public function down(): void
    {
        foreach (['comment_ownerships', 'confession_ownerships'] as $name) {
            Schema::table($name, fn (Blueprint $table) => $table->dropIndex(['recovery_token_hash']));
        }
        Schema::table('confession_ownerships', fn (Blueprint $table) => $table->dropIndex(['session_token_hash']));
    }
};
