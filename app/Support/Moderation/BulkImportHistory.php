<?php

namespace App\Support\Moderation;

use Illuminate\Support\Facades\DB;

final class BulkImportHistory
{
    public static function fingerprint(string $locale, string $body): string
    {
        $body = trim(preg_replace('/\s+/u', ' ', $body));

        return hash_hmac('sha256', 'bulk-body|'.$locale.'|'.$body, (string) config('app.key'));
    }

    /**
     * A confirmed exception may repeat a currently published version only.
     * Hidden or superseded text never qualifies for that exception.
     *
     * @return array<int, bool> Row index to whether the matched publication can be reprinted.
     */
    public static function duplicates(array $rows, bool $lock = false): array
    {
        $fingerprints = array_map(fn (array $row) => self::fingerprint($row['locale'], $row['body']), $rows);
        $matches = DB::table('bulk_import_rows as imports')
            ->join('confession_revisions as revisions', 'imports.revision_id', '=', 'revisions.id')
            ->join('confessions as stories', 'revisions.confession_id', '=', 'stories.id')
            ->whereIn('imports.fingerprint', $fingerprints)
            ->orderBy('imports.fingerprint')->orderBy('imports.revision_id')
            ->when($lock, fn ($query) => $query->lockForUpdate())
            ->get(['imports.fingerprint', 'imports.revision_id', 'stories.public_revision_id', 'stories.status']);
        $existing = [];
        foreach ($matches as $match) {
            $existing[$match->fingerprint] = ($existing[$match->fingerprint] ?? true)
                && $match->status === 'public' && $match->public_revision_id === $match->revision_id;
        }
        $duplicates = [];
        foreach ($fingerprints as $i => $fingerprint) {
            if (isset($existing[$fingerprint])) {
                $duplicates[$i] = $existing[$fingerprint];
            }
            $existing[$fingerprint] = false;
        }

        return $duplicates;
    }

    public static function record(int $revision, string $locale, string $body, bool $reprint): void
    {
        DB::table('bulk_import_rows')->insert([
            'revision_id' => $revision,
            'fingerprint' => self::fingerprint($locale, $body),
            'original' => $reprint ? null : true,
        ]);
    }
}
