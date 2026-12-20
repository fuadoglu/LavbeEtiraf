<?php

namespace App\Support\Search;

use App\Models\Confession;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

final readonly class SearchInsights
{
    public function __construct(private SearchConsoleClient $client, private TopicDemand $demand) {}

    /**
     * The first observed PASS measures inspection latency too, never Google's exact index time.
     * A URL check is valid for one property and one currently visible revision.
     *
     * @param  array<int, array{int, array{indexed: bool, reason: ?string}, Carbon}>  $inspections  Results by story ID.
     */
    public static function record(string $site, array $inspections): bool
    {
        if (! $inspections) {
            return true;
        }

        return DB::transaction(function () use ($site, $inspections): bool {
            $ids = array_keys($inspections);
            $stories = Confession::query()->public()->whereKey($ids)->orderBy('id')->lockForUpdate()
                ->get(['id', 'published_at', 'public_updated_at', 'visibility_version', 'public_revision_id']);
            if ($stories->count() !== count($ids)) {
                return false;
            }
            $prior = DB::table('search_url_checks')->where('site_key', $site)
                ->whereIn('confession_id', $ids)->lockForUpdate()->get()->keyBy('confession_id');

            $rows = [];
            $history = [];
            foreach ($stories as $story) {
                [$version, $result, $checked] = $inspections[$story->id];
                if ((int) $story->visibility_version !== (int) $version) {
                    return false;
                }
                $old = $prior->get($story->id);
                if ($old && (int) $old->visibility_version !== (int) $version) {
                    $old = null;
                }
                if ($old && $old->checked_at > $checked->toDateTimeString()) {
                    return false;
                }
                if ($old && $old->checked_at < $checked->toDateTimeString()) {
                    array_push($history, ...EvidenceStore::priorInspection($story, $old));
                }
                $seconds = $old?->first_pass_seconds;
                $date = $story->public_updated_at ?? $story->published_at;
                if ($seconds === null && ($old?->indexed || $result['indexed'])) {
                    $observed = $old?->indexed ? Carbon::parse($old->checked_at) : $checked;
                    if ($observed >= $date) {
                        $seconds = $observed->timestamp - $date->timestamp;
                    }
                }
                $age = $checked->timestamp - $date->timestamp;
                if ($age < 0) {
                    return false;
                }
                $crawl = $result['last_crawled_at'] ?? null;
                $fresh = $old?->first_fresh_pass_seconds;
                if ($fresh === null && $result['indexed'] && $crawl !== null && $crawl >= $date->toDateTimeString() && $crawl <= $checked->toDateTimeString()) {
                    $fresh = $age;
                }
                $rows[] = [
                    'observed_windows' => json_encode(InspectionWindows::capture($old, $age, $result['indexed']), JSON_THROW_ON_ERROR),
                    'last_crawled_at' => $crawl,
                    'first_fresh_pass_seconds' => $fresh,
                    'confession_id' => $story->id, 'site_key' => $site, 'visibility_version' => $version,
                    'indexed' => $result['indexed'], 'reason' => $result['reason'],
                    'first_pass_seconds' => $seconds, 'checked_at' => $checked,
                ];
            }
            // No side effects before the entire batch has passed the visibility fences.
            foreach (array_chunk($history, 60) as $batch) {
                DB::table('search_evidence')->upsert($batch, ['fingerprint'], ['fingerprint']);
            }
            foreach (array_chunk($rows, 100) as $chunk) {
                DB::table('search_url_checks')->upsert($chunk, ['confession_id', 'site_key']);
            }

            return true;
        }, (int) config('database.transaction_retries'));
    }

    public function report(string $locale, ?string $month = null, ?string $country = null, ?Collection $coverage = null): array
    {
        $site = $this->client->siteKey();
        $now = now();
        $current = Confession::query()->public()->where('confessions.locale', $locale)
            ->where('published_at', '<=', $now)
            ->leftJoin('search_url_checks as checks', static function ($join) use ($site): void {
                $join->on('checks.confession_id', '=', 'confessions.id')
                    ->on('checks.visibility_version', '=', 'confessions.visibility_version')
                    ->where('checks.site_key', '=', $site);
            });
        $windows = [];
        foreach ([7, 28] as $days) {
            $windows[$days] = (clone $current)->where('published_at', '>=', $now->copy()->subDays($days))
                ->selectRaw('COUNT(*) AS published, COUNT(checks.checked_at) AS checked, SUM(checks.indexed) AS indexed_count,
                    COUNT(checks.first_pass_seconds) AS observed, AVG(checks.first_pass_seconds) AS mean_seconds')
                ->first();
        }

        $reasons = $current->where('checks.checked_at', '>=', $now->copy()->subDays(28))->where('checks.indexed', false)
            ->selectRaw('checks.reason, COUNT(*) AS total')->groupBy('checks.reason')->orderByDesc('total')
            ->pluck('total', 'reason');

        $topics = $month && $coverage !== null ? $this->demand->plan($locale, $month, $country, $coverage) : collect();

        return compact('locale', 'windows', 'reasons', 'topics') + [
            'observations' => InspectionWindows::report($site, $locale),
            'status' => InspectionBudget::status($this->client),
        ];
    }
}
