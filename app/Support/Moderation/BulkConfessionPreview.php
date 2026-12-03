<?php

namespace App\Support\Moderation;

use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Str;

final class BulkConfessionPreview
{
    private const SESSION_KEY = 'moderator.bulk_preview_return';

    public static function read(mixed $token, int $actorId): ?array
    {
        if (! is_string($token) || strlen($token) > 4 * (int) config('moderation.bulk.max_bytes')) {
            return null;
        }

        try {
            $batch = json_decode(Crypt::decryptString($token), true, flags: JSON_THROW_ON_ERROR);
        } catch (DecryptException|\JsonException) {
            return null;
        }

        if (! is_array($batch) || ($batch['actor'] ?? null) !== $actorId
            || ! is_int($batch['expires'] ?? null) || $batch['expires'] < now()->timestamp
            || ! Str::isUuid($batch['id'] ?? '') || ! is_array($batch['rows'] ?? null) || $batch['rows'] === []) {
            return null;
        }

        return $batch;
    }

    public static function remember(Request $request, string $locale): void
    {
        $token = $request->input('preview');
        $actorId = (int) $request->user()->id;
        $batch = self::read($token, $actorId);
        if ($batch === null) {
            return;
        }

        self::discard($request);
        $key = 'moderation:bulk-preview:'.Str::uuid();
        Cache::put($key, $token, max(1, $batch['expires'] - now()->timestamp));
        $request->session()->put(self::SESSION_KEY, ['key' => $key, 'actor' => $actorId, 'locale' => $locale]);
    }

    /** @return array{token: mixed, batch: ?array}|null */
    public static function resume(Request $request, string $locale): ?array
    {
        $return = $request->session()->get(self::SESSION_KEY);
        $actorId = (int) $request->user()->id;
        if (($return['actor'] ?? null) !== $actorId || ($return['locale'] ?? null) !== $locale) {
            return null;
        }

        $token = Cache::get($return['key']);
        $batch = self::read($token, $actorId);
        if ($batch === null) {
            self::discard($request);
        }

        return ['token' => $token, 'batch' => $batch];
    }

    public static function discard(Request $request): void
    {
        $previous = $request->session()->pull(self::SESSION_KEY);
        if (($previous['actor'] ?? null) === (int) $request->user()->id) {
            Cache::forget($previous['key']);
        }
    }
}
