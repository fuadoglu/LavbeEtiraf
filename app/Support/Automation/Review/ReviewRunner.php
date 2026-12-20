<?php

namespace App\Support\Automation\Review;

use App\Support\Automation\Engine;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\SubtopicIndex;
use App\Support\Moderation\ModerationService;
use Illuminate\Support\Facades\DB;
use Throwable;

final class ReviewRunner
{
    public function __construct(private Engine $engine, private ModerationService $moderation) {}

    public function run(): int
    {
        if (! Engine::ready() || mb_strlen((string) config('automation.policy')) > 128) {
            return 0;
        }
        $controls = Engine::controls();
        $languages = array_intersect(array_column(app(LocaleRegistry::class)->all(), 'code'), $controls->languages);
        if (! $controls->review || ! $languages || ! $this->engine->enabled('review', reset($languages), 'confession')) {
            return 0;
        }
        // An expired job is a handoff, never permission to resend a private submission.
        DB::table('ai_reviews')->where('state', 'working')
            ->where('created_at', '<', now()->subSeconds((int) config('review.lease_seconds')))->update(['state' => 'failed']);
        $limit = (int) config('review.per_run');
        $batch = collect();
        foreach (['confession', 'comment'] as $kind) {
            foreach (ReviewCandidate::pending($kind, $languages)->limit($limit)->get() as $row) {
                $row->kind = $kind;
                $batch->push($row);
            }
        }

        $processed = 0;
        $start = hrtime(true);
        foreach ($batch->sortBy('created_at')->take($limit) as $row) {
            if ((hrtime(true) - $start) / 1e9 + (int) config('automation.timeout') > (int) config('review.max_runtime_seconds')) {
                break;
            }
            $task = $this->reserve($row, (int) $controls->version);
            if ($task === null) {
                continue;
            }
            $processed++;
            if ($task['state'] === 'local') {
                continue;
            }
            // The only outbound call is outside the transaction. Never persist text or exception messages.
            $started = hrtime(true);
            try {
                $result = $this->engine->assess($row->locale, $row->kind, $task['body'], $task['title'], $task['category']);
            } catch (Throwable) {
                $result = null;
            }
            unset($task['body'], $task['title']);
            $this->finish($row, $task, $result, (int) ((hrtime(true) - $started) / 1e6));
        }

        return $processed;
    }

    private function reserve(object $row, int $version): ?array
    {
        return DB::transaction(function () use ($row, $version) {
            if (! $this->engine->enabled('review', $row->locale, $row->kind) || (int) Engine::controls()->version !== $version) {
                return null;
            }
            $candidate = ReviewCandidate::lock($row);
            if (! $candidate || DB::table('ai_reviews')->where(['kind' => $row->kind, 'revision_id' => $row->revision_id])->lockForUpdate()->first()) {
                return null;
            }
            $scope = ReviewMonitor::scope($row->locale, $row->kind);
            DB::table('ai_review_pilots')->insertOrIgnore(['scope' => $scope]);
            $reason = $candidate->risk();
            $state = $reason ? 'local' : 'working';
            $id = DB::table('ai_reviews')->insertGetId([
                'scope' => $scope, 'state' => $state, 'locale' => $row->locale, 'kind' => $row->kind,
                'model' => Engine::profile()['model'], 'policy' => config('automation.policy'),
                'confession_id' => $row->confession_id, 'target_id' => $row->target_id, 'revision_id' => $row->revision_id,
                'parent_version' => $row->parent_version, 'target_version' => $row->target_version,
                'reason' => $reason, 'verdict' => $reason ? self::route($reason) : null, 'created_at' => now(),
            ]);

            if ($reason) {
                return ['state' => 'local'];
            }

            return compact('id', 'state', 'version') + [
                'category' => $row->kind === 'confession' ? $candidate->revision->category_key : null,
                'body' => $candidate->revision->body, 'title' => $candidate->revision->title ?? null,
            ];
        }, (int) config('database.transaction_retries'));
    }

    private static function route(string $reason): string
    {
        return in_array($reason, ['threat', 'minor', 'self_harm', 'privacy'], true) ? 'urgent' : 'review';
    }

    private function finish(object $row, array $task, ?array $result, int $duration): void
    {
        DB::transaction(function () use ($row, $task, $result, $duration) {
            $enabled = $this->engine->enabled('review', $row->locale, $row->kind);
            $candidate = ReviewCandidate::lock($row);
            $query = DB::table('ai_reviews')->where('id', $task['id'])->where('state', 'working');
            $job = (clone $query)->lockForUpdate()->first();
            if (! $job) {
                return;
            }
            $metrics = ['duration_ms' => $duration];
            if (! $enabled || ! $candidate || $candidate->risk() !== null || (int) Engine::controls()->version !== $task['version']
                || $job->scope !== ReviewMonitor::scope($row->locale, $row->kind)
                || $job->created_at < now()->subSeconds((int) config('review.lease_seconds'))->toDateTimeString()) {
                $query->update(['state' => 'stale'] + $metrics);

                return;
            }
            $verdict = $result['verdict'] ?? null;
            $reason = $result['reason'] ?? null;
            if (! in_array($verdict, ['safe', 'review', 'urgent'], true)
                || ! in_array($reason, ['acceptable', 'privacy', 'harassment', 'threat', 'spam', 'explicit', 'legal', 'other', 'minor', 'self_harm', 'language'], true)
                || ($verdict === 'safe') !== ($reason === 'acceptable')) {
                $query->update(['state' => 'failed'] + $metrics);

                return;
            }
            if (self::route($reason) === 'urgent') {
                $verdict = 'urgent';
            }

            // "eligible" is transient inside this transaction. A shadow decision can never be promoted later.
            $attempt = $verdict === 'safe' && random_int(1, 100) <= (int) config('review.pilot_percent');
            $query->update(['state' => $attempt ? 'eligible' : 'shadow', 'verdict' => $verdict, 'reason' => $reason] + $metrics);
            if ($attempt && ! $this->moderation->approveReviewed($job->id)) {
                DB::table('ai_reviews')->where('id', $job->id)->update(['state' => 'shadow']);
            } elseif ($attempt && $row->kind === 'confession' && config('review.subtopics') === true
                && isset($result['subtopic']) && $result['subtopic'] !== 'none') {
                app(SubtopicIndex::class)->suggest($job->confession_id, $job->revision_id, $result['subtopic']);
            }
        }, (int) config('database.transaction_retries'));
    }
}
