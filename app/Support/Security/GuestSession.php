<?php

namespace App\Support\Security;

use App\Models\CommentOwnership;
use App\Models\ConfessionOwnership;
use Illuminate\Http\Request;

final class GuestSession
{
    /** Call inside the transaction which verifies the recovery or transfer proof. */
    public static function rotate(Request $request): void
    {
        $session = $request->session();
        $previous = $session->getId();
        $session->remember('lavbe_participation_session', fn () => $previous);
        $session->regenerate(true);

        // Move only this session's other records. Never touch a bound staff account.
        $key = (string) config('app.key');
        $old = hash_hmac('sha256', $previous, $key);
        $new = hash_hmac('sha256', $session->getId(), $key);
        foreach ([ConfessionOwnership::class, CommentOwnership::class] as $model) {
            $model::query()->whereNull('user_id')->where('session_token_hash', $old)
                ->update(['session_token_hash' => $new]);
        }
    }
}
