<?php

namespace App\Support\Search;

use App\Models\Confession;
use Carbon\CarbonImmutable;
use DateTimeInterface;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

final class EvidenceStore
{
    public const ENGINES = ['google', 'bing', 'yandex', 'naver', 'yahoo_japan', 'duckduckgo'];

    public const SIGNALS = ['crawled', 'indexed', 'excluded', 'observed', 'clicks'];

    public static function siteKey(): string
    {
        return hash('sha256', rtrim((string) config('app.url'), '/'));
    }

    /** Preserve only actual observations when an inspection is replaced. Never reconstruct lost history. */
    public static function priorInspection(Confession $story, object $old): array
    {
        $start = ($story->public_updated_at ?? $story->published_at)->toDateTimeString();
        if ($old->checked_at < $start) {
            return [];
        }
        $signals = [$old->indexed ? 'indexed' : ($old->reason === 'excluded' ? 'excluded' : 'unknown') => $old->checked_at];
        if ($old->last_crawled_at !== null && $old->last_crawled_at >= $start && $old->last_crawled_at <= $old->checked_at) {
            $signals['crawled'] = $old->last_crawled_at;
        }
        $history = [];
        foreach ($signals as $signal => $date) {
            $row = ['site_key' => $old->site_key, 'confession_id' => $story->id, 'visibility_version' => $old->visibility_version,
                'public_revision_id' => $story->public_revision_id, 'engine' => 'google', 'source' => 'api', 'signal' => $signal, 'observed_at' => $date];
            $history[] = $row + ['fingerprint' => hash('sha256', json_encode($row, JSON_THROW_ON_ERROR)), 'value' => null, 'created_at' => now()];
        }

        return $history;
    }

    /** An append-only observation, never a prediction or an instruction to fetch the URL. */
    public function record(Confession $story, string $engine, string $signal, string $source, DateTimeInterface $observedAt, ?int $value = null): bool
    {
        $observed = CarbonImmutable::instance($observedAt)->utc()->startOfSecond();
        if (! in_array($engine, self::ENGINES, true) || ! in_array($signal, self::SIGNALS, true) ||
            ! in_array($source, ['operator', 'api'], true) || $observed->isFuture() ||
            ($value !== null && (! in_array($signal, ['observed', 'clicks'], true) || $value < 1)) ||
            ($source === 'api' && ! match ($engine) {
                'bing' => $signal === 'crawled',
                'yandex' => in_array($signal, ['crawled', 'indexed', 'excluded'], true),
                default => false,
            })) {
            throw new InvalidArgumentException('Invalid observation');
        }

        return DB::transaction(function () use ($engine, $story, $signal, $source, $observed, $value): bool {
            $current = Confession::query()->public()->whereKey($story->getKey())
                ->where('visibility_version', $story->visibility_version)
                ->where('public_revision_id', $story->public_revision_id)
                ->lockForUpdate()->first(['id', 'public_id', 'locale', 'published_at', 'public_updated_at', 'visibility_version', 'public_revision_id']);
            if (! $current || $observed->lt($current->published_at) ||
                ($current->public_updated_at && $observed->lt($current->public_updated_at))) {
                throw new InvalidArgumentException('Stale observation');
            }
            $row = [
                'site_key' => self::siteKey(),
                'confession_id' => $current->id, 'visibility_version' => $current->visibility_version,
                'public_revision_id' => $current->public_revision_id,
                'engine' => $engine, 'source' => $source, 'signal' => $signal,
                'observed_at' => $observed->toDateTimeString(),
            ];
            $key = hash('sha256', json_encode($row, JSON_THROW_ON_ERROR));
            $prior = DB::table('search_evidence')->where('fingerprint', $key)->first(['value']);
            if ($prior) {
                if ((string) $prior->value !== (string) $value) {
                    throw new InvalidArgumentException('Conflicting observations');
                }

                return false;
            }
            // Locking the same confession also serializes competing opposite verdicts.
            if (in_array($signal, ['indexed', 'excluded'], true) && DB::table('search_evidence')
                ->where(array_diff_key($row, ['signal' => true]))
                ->where('signal', $signal === 'indexed' ? 'excluded' : 'indexed')->exists()) {
                throw new InvalidArgumentException('Conflicting verdicts');
            }

            return DB::table('search_evidence')->insert($row + ['fingerprint' => $key, 'created_at' => now(), 'value' => $value]);
        }, 3);
    }
}
