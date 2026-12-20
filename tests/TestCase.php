<?php

namespace Tests;

use App\Models\User;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;

abstract class TestCase extends BaseTestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        config(['app.key' => 'base64:'.base64_encode(str_repeat('a', 32))]);
    }

    protected function verifiedStaffSession(User $user): array
    {
        $verifiedAt = now();

        return [
            'moderator.mfa_user_id' => (int) $user->id,
            'moderator.mfa_verified_at' => $verifiedAt->timestamp,
            'moderator.mfa_expires_at' => $verifiedAt->addHours(config('moderation.mfa_session_hours'))->timestamp,
        ];
    }
}
