<?php

namespace App\Support\Security;

use Illuminate\Http\Request;

final class DraftScope
{
    public static function key(Request $request): string
    {
        if (! $request->user()) {
            return 'guest';
        }

        $context = $request->routeIs('moderation.*') ? 'staff' : 'account';

        return hash_hmac('sha256', 'draft:'.$context.':'.$request->user()->id, (string) config('app.key'));
    }
}
