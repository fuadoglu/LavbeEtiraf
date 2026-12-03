<?php

namespace App\Support\Security;

final class NewPassword
{
    public static function rules(): array
    {
        return [
            'bail', 'required', 'string', 'confirmed', 'not_regex:/\x00/',
            'min:'.config('lavbe.limits.account_password_min'),
            'max:'.config('lavbe.limits.account_password'),
            static function (string $attribute, string $value, \Closure $fail): void {
                if (config('hashing.driver') === 'bcrypt' && strlen($value) > (int) config('lavbe.limits.bcrypt_password_bytes')) {
                    $fail('moderation.profile_password_long')->translate();
                }
            },
        ];
    }
}
