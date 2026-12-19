<?php

namespace App\Support\Moderation;

use App\Models\ModerationAudit;
use App\Models\ModeratorGrant;
use App\Models\User;
use App\Support\Lavbe\ConfessionSubmission;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class EditorialCalendar
{
    public function schedule(User $admin, array $data, string $locale, string $key, string $fingerprint): void
    {
        DB::transaction(function () use ($admin, $data, $locale, $key, $fingerprint): void {
            $grant = ModeratorGrant::activeForLocale($admin, $locale)->where('role', 'admin')->lockForUpdate()->firstOrFail();
            $existing = DB::table('editorial_calendar')->where('submission_hash', $key)->lockForUpdate()->first();
            if ($existing) {
                abort_unless(hash_equals($existing->fingerprint, $fingerprint) && $existing->status === 'scheduled', 409);

                return;
            }
            unset($data['idempotency_key']);
            $id = DB::table('editorial_calendar')->insertGetId([
                'grant_id' => $grant->id, 'submission_hash' => $key, 'fingerprint' => $fingerprint,
                'locale' => $locale, 'category_key' => $data['category_key'],
                'publish_at' => str_replace('T', ' ', $data['publish_at']).':00',
                'ciphertext' => Crypt::encryptString(json_encode($data, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE)),
                'status' => 'scheduled', 'created_at' => now(), 'updated_at' => now(),
            ]);
            $this->audit($id, 'scheduled', $admin->id);
        }, 3);
    }

    public function cancel(int $id, User $admin): void
    {
        DB::transaction(function () use ($id, $admin): void {
            abort_unless(ModeratorGrant::activeForLocale($admin, '*')->where('role', 'admin')->lockForUpdate()->exists(), 404);
            $entry = DB::table('editorial_calendar')->lockForUpdate()->find($id);
            abort_unless($entry, 404);
            abort_unless($entry->status === 'scheduled', 409);
            $this->finish($id, 'cancelled', $admin->id);
        }, 3);
    }

    /** The caller holds the grant row lock. A later re-grant must not resurrect this queue. */
    public function blockForRevokedGrant(int $grant, int $actor): void
    {
        DB::table('editorial_calendar')->where('grant_id', $grant)->where('status', 'scheduled')
            ->lockForUpdate()->chunkById(100, function ($items) use ($actor): void {
                foreach ($items as $entry) {
                    $this->finish($entry->id, 'blocked', $actor);
                }
            });
    }

    public function run(): bool
    {
        $ids = DB::table('editorial_calendar')->where('status', 'scheduled')->where('publish_at', '<=', now())
            ->orderBy('publish_at')->orderBy('id')->limit(config('moderation.calendar.batch'))->pluck('id');
        $ok = true;
        foreach ($ids as $id) {
            try {
                DB::transaction(fn () => $this->publish($id), 3);
            } catch (\Throwable) {
                // A database error can include the decrypted SQL bindings. Report only the job state.
                $ok = false;
                DB::transaction(function () use ($id): void {
                    $entry = DB::table('editorial_calendar')->where('status', 'scheduled')->lockForUpdate()->find($id);
                    if ($entry) {
                        DB::table('editorial_calendar')->where('id', $id)->increment('attempts');
                        if ($entry->attempts + 1 >= config('moderation.calendar.attempts')) {
                            $this->finish($id, 'blocked');
                        }
                    }
                }, 3);
            }
        }

        return $ok;
    }

    private function publish(int $id): void
    {
        $entry = DB::table('editorial_calendar')->where('status', 'scheduled')->where('publish_at', '<=', now())->lockForUpdate()->find($id);
        if (! $entry) {
            return;
        }
        $grant = ModeratorGrant::query()->where('role', 'admin')->where('locale', '*')->where('is_active', true)
            ->whereNull('revoked_at')->lockForUpdate()->find($entry->grant_id);
        $admin = $grant ? User::query()->whereNotNull('email_verified_at')->lockForUpdate()->find($grant->user_id) : null;
        if (! $admin || ! $admin->moderatorMfa()->whereNotNull('confirmed_at')->lockForUpdate()->first()
            || now()->subMinutes(config('moderation.calendar.grace_minutes'))->gt($entry->publish_at)) {
            $this->finish($id, 'blocked');

            return;
        }

        $data = json_decode(Crypt::decryptString($entry->ciphertext), true, flags: JSON_THROW_ON_ERROR);
        [$story] = app(ConfessionSubmission::class)->create(
            $data, $entry->locale, $entry->submission_hash, $entry->fingerprint, bin2hex(random_bytes(32)),
            $admin->id, null, $admin,
        );
        $this->finish($id, 'published', $admin->id, $story->id);
    }

    private function finish(int $id, string $status, ?int $actor = null, ?int $story = null): void
    {
        DB::table('editorial_calendar')->where('id', $id)->update([
            'ciphertext' => null, 'status' => $status, 'confession_id' => $story, 'updated_at' => now(),
        ]);
        $this->audit($id, $status, $actor);
    }

    private function audit(int $id, string $status, ?int $actor): void
    {
        ModerationAudit::query()->create([
            'target_type' => 'calendar', 'target_key' => (string) $id, 'actor_user_id' => $actor,
            'decision' => $status, 'previous_state' => $status === 'scheduled' ? null : 'scheduled',
            'new_state' => $status, 'request_id' => (string) Str::uuid(), 'created_at' => now(),
        ]);
    }
}
