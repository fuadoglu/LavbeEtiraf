<?php

namespace App\Support\Lavbe;

use App\Models\Confession;
use App\Models\User;
use App\Support\Moderation\ModerationService;
use Illuminate\Database\QueryException;
use Illuminate\Support\Str;

final class ConfessionSubmission
{
    public function __construct(private readonly ModerationService $moderation) {}

    /** Call inside a transaction. The return value contains a private recovery secret. */
    public function create(
        array $data,
        string $locale,
        string $submissionKey,
        string $fingerprint,
        string $sessionHash,
        ?int $ownerId,
        ?string $deviceHash,
        ?User $staff = null,
        ?string $requestId = null,
    ): array {
        $recoveryCode = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
        $confession = Confession::query()->create([
            'origin' => $staff !== null ? 'staff' : 'guest',
            'locale' => $locale,
            'status' => 'unpublished',
            'title' => '',
            'body' => '',
            'public_id' => (string) Str::uuid(),
            'author_alias' => AuthorAlias::generateAvailable(),
            'submission_key_hash' => $submissionKey,
            'payload_fingerprint' => $fingerprint,
            'age_confirmed_at' => now(),
            'reviews_open' => (bool) ($data['reviews_open'] ?? true),
        ]);

        $revision = $confession->revisions()->create([
            'revision' => 1,
            'title' => $data['title'],
            'author_display_name' => ($data['author_display_name'] ?? null) ?: null,
            'body' => $data['body'],
            'category_key' => $data['category_key'] ?? null,
            'subtopic_key' => $data['subtopic_key'] ?? null,
            'response_expectation' => $data['response_expectation'] ?? null,
            'status' => 'pending',
        ]);

        $ownership = $confession->ownership()->create([
            'session_token_hash' => $sessionHash,
            'owner_token_hash' => $sessionHash,
            'recovery_token_hash' => hash_hmac('sha256', $recoveryCode, (string) config('app.key')),
            'device_token_hash' => $deviceHash,
        ]);
        if ($ownerId !== null) {
            $ownership->forceFill(['user_id' => $ownerId])->save();
        }

        if ($staff !== null) {
            $confession = $this->moderation->decide(
                $staff, $confession->id, $revision->id, $confession->fresh()->lock_version,
                'approve', 'acceptable', null, null, bin2hex(random_bytes(16)), false, $requestId ?? (string) Str::uuid(),
            )['confession'];
        }

        return [$confession, $recoveryCode];
    }

    public static function aliasCollision(QueryException $exception): bool
    {
        $message = strtolower((string) ($exception->errorInfo[2] ?? ''));

        return str_contains($message, 'confessions_author_alias_unique')
            || str_contains($message, 'confessions.author_alias');
    }
}
