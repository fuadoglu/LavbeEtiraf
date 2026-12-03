<?php

use App\Support\Lavbe\LocaleRegistry;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        $locales = app(LocaleRegistry::class);

        DB::table('moderator_grants')->where('role', 'moderator')->chunkById(200, function ($grants) use ($locales): void {
            foreach ($grants as $grant) {
                $canonical = $locales->bySegment($grant->locale)['code'] ?? null;
                if ($canonical === null || $canonical === $grant->locale) {
                    continue;
                }

                $duplicate = DB::table('moderator_grants')->where('role', 'moderator')
                    ->where('user_id', $grant->user_id)->where('locale', $canonical)
                    ->where('id', '<>', $grant->id)->first();
                if ($duplicate) {
                    // A recorded revocation must not be undone by consolidating variants.
                    if (! $grant->is_active || $grant->revoked_at !== null) {
                        DB::table('moderator_grants')->where('id', $duplicate->id)->update([
                            'is_active' => false,
                            'revoked_at' => $grant->revoked_at ?? now(),
                        ]);
                    }
                    DB::table('moderator_grants')->where('id', $grant->id)->delete();
                } else {
                    DB::table('moderator_grants')->where('id', $grant->id)->update(['locale' => $canonical]);
                }
            }
        });
    }
};
