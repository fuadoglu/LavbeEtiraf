<?php

namespace App\Support\Security;

use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;

final class AccountSessions
{
    public static function bind(Request $request): void
    {
        $request->session()->put('password_hash_web', Auth::guard('web')->hashPasswordForCookie(
            $request->user()->getAuthPassword(),
        ));
    }

    public static function revokeStored(User $user): void
    {
        if (config('session.driver') === 'database') {
            DB::connection(config('session.connection'))->table(config('session.table'))
                ->where('user_id', $user->id)->delete();
        }
    }
}
