<?php

namespace App\Support\Accounts;

use App\Models\CommentOwnership;
use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Models\ConfessionOwnership;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

final class LegacyTransfer
{
    public static function owners(): Builder
    {
        return User::query()->whereNull('staff_enrolled_at')->whereDoesntHave('moderatorGrants')
            ->where(function (Builder $accounts): void {
                $accounts->whereIn('id', ConfessionOwnership::query()->whereNotNull('user_id')->select('user_id'))
                    ->orWhereIn('id', CommentOwnership::query()->whereNotNull('user_id')->select('user_id'));
            });
    }

    public static function available(): bool
    {
        return self::owners()->exists();
    }

    public static function items(User $owner, string $kind): Builder
    {
        abort_unless(in_array($kind, ['confession', 'comment'], true), 404);
        $query = $kind === 'comment' ? ConfessionComment::query() : Confession::query();

        return $query->where('status', '!=', 'deleted')
            ->whereHas('ownership', fn ($ownership) => $ownership->where('user_id', $owner->id));
    }

    public static function fingerprint(User $owner): string
    {
        return hash_hmac('sha256', 'legacy|'.$owner->id.'|'.$owner->getAuthPassword(), (string) config('app.key'));
    }

    public function release(User $owner, string $kind, string $publicId, #[\SensitiveParameter] string $codeHash, #[\SensitiveParameter] string $sessionId): void
    {
        DB::transaction(function () use ($owner, $kind, $publicId, $codeHash, $sessionId): void {
            $user = User::query()->lockForUpdate()->findOrFail($owner->id);
            abort_unless(hash_equals(self::fingerprint($owner), self::fingerprint($user)), 404);
            abort_if($user->staff_enrolled_at || $user->moderatorGrants()->lockForUpdate()->first(), 404);

            $items = self::items($user, $kind)->where('public_id', $publicId);
            if ($kind === 'comment') {
                $parentId = (clone $items)->value('confession_id');
                Confession::query()->where('status', '!=', 'deleted')->lockForUpdate()->findOrFail($parentId);
            }
            $item = $items->lockForUpdate()->firstOrFail();
            $record = $item->ownership()->where('user_id', $owner->id)->lockForUpdate()->firstOrFail();

            $record->forceFill([
                'user_id' => null,
                'session_token_hash' => hash_hmac('sha256', $sessionId, (string) config('app.key')),
                'device_token_hash' => null,
                'owner_token_hash' => bin2hex(random_bytes(32)),
                'recovery_token_hash' => $codeHash,
                'credential_version' => $record->credential_version + 1,
            ])->save();
        }, (int) config('database.transaction_retries'));
    }
}
