<?php

namespace App\Support\Automation\Production;

use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Models\User;
use App\Support\Automation\Engine;
use App\Support\Automation\Review\LocalRisk;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class Studio
{
    use Publication;

    public const ASSESSMENTS = ['natural', 'language', 'setting', 'repeat', 'risk'];

    public function __construct(private Planner $planner, private Engine $engine) {}

    public function drafts(?string $locale = null, ?string $status = null, ?string $batch = null): LengthAwarePaginator
    {
        $tasks = DB::table('ai_production_tasks')
            ->when($locale, fn ($q) => $q->where('locale', $locale))
            ->when($status, fn ($q) => $q->where('status', $status))
            ->when($batch, fn ($q) => $q->where('batch_id', $batch))
            ->orderByDesc('id')->paginate(config('lavbe.pagination.moderation'));

        // Publication destroys the draft copy. Identify an item for withdrawal
        // from its live approved version only. Never recover withdrawn text.
        $items = $tasks->getCollection()->whereIn('status', ['draft', 'published']);
        $questions = $items->whereStrict('kind', 'comment');
        $ids = $items->whereStrict('kind', 'confession')->pluck('published_id')->merge($questions->pluck('parent_id'));
        $titles = Confession::query()->public()->where('origin', 'ai')->whereIn('id', $ids->filter())->pluck('title', 'id');
        $bodies = ConfessionComment::query()->publicApproved()->where('origin', 'ai')
            ->whereIn('id', $questions->pluck('published_id')->filter())->whereIn('confession_id', $titles->keys())->pluck('body', 'id');

        return $tasks->through(function ($row) use ($titles, $bodies) {
            $draft = $row->day === $this->planner->day() && $row->status === 'draft' ? Draft::read($row) : null;
            $row->title = $draft?->title;
            $row->body = $draft?->body;
            if ($row->status === 'published' || ($draft && $row->kind === 'comment')) {
                $row->title = $titles->get($row->parent_id ?? $row->published_id);
                if ($row->kind === 'comment' && $row->status === 'published') {
                    $row->body = $bodies->get($row->published_id);
                }
            }
            $row->brief = $row->brief && ($row->title || $row->body) ? json_decode($row->brief, true) : null;
            unset($row->fingerprint, $row->similarity, $row->ciphertext, $row->title_hash, $row->opening_hash, $row->ending_hash, $row->premise_hash, $row->premise_signatures);

            return $row;
        });
    }

    /** Reserve short-lived slots before contacting the provider, never a whole day's workload. */
    public function run(?int $limit = null): array
    {
        $batch = (string) Str::uuid();
        $count = max(0, min($limit ?? PHP_INT_MAX, config('automation.production.batch'), 10));
        $deadline = hrtime(true) / 1e9 + (int) config('production.max_runtime_seconds');
        $attempted = $errors = 0;
        $seen = [];
        do {
            $id = DB::transaction(function () use ($batch, $count, $deadline, $seen) {
                $this->planner->lock();
                $rows = $this->planner->synchronize();
                $count = min($count, $this->planner->due($this->planner->pool($rows)['available']) - array_sum(array_column($rows, 'ai')) - array_sum(array_column($rows, 'reserved')));
                if ($count < 1) {
                    return null;
                }
                $rows = $this->planner->schedule($rows);
                $enabled = [];
                foreach ($rows as $row) {
                    ['locale' => $locale, 'category' => $category, 'kind' => $kind] = $row;
                    $key = "$locale|$category|$kind";
                    $seconds = config($kind === 'confession' ? 'automation.story_timeout' : 'automation.timeout');
                    if (isset($seen[$key]) || hrtime(true) / 1e9 + $seconds > $deadline) {
                        continue;
                    }
                    $enabled[$locale][$kind] ??= $this->engine->enabled('generate', $locale, $kind);
                    if (! $enabled[$locale][$kind]) {
                        continue;
                    }
                    $parent = null;
                    if ($kind === 'comment' && ! ($parent = $this->questionParent($locale, $category))) {
                        continue;
                    }

                    return [$key, DB::table('ai_production_tasks')->insertGetId(compact('locale', 'category', 'kind') + [
                        'batch_id' => $batch, 'day' => $this->planner->day(), 'status' => 'reserved',
                        'slot' => $row['attempts'] + 1, 'parent_id' => $parent?->id, 'parent_version' => $parent?->lock_version,
                        'lease_until' => now()->addMinutes(config('production.lease_minutes')), 'created_at' => now(), 'updated_at' => now(),
                    ])];
                }

                return null;
            }, (int) config('database.transaction_retries'));
            if (! $id) {
                break;
            }
            [$key,$id] = $id;
            $seen[$key] = true;
            $attempted++;
            try {
                $this->generate($id, $deadline);
            } catch (\Throwable) {
                // Never propagate provider content, SQL bindings or failed draft text.
                DB::table('ai_production_tasks')->where('id', $id)->where('status', 'reserved')
                    ->update(['status' => 'failed', 'lease_until' => null, 'updated_at' => now()]);
                $errors++;
            }
        } while ($attempted < $count);

        return compact('batch', 'attempted', 'errors');
    }

    private function scope(): array
    {
        $controls = Engine::controls();

        return [$controls->version, Engine::profile($controls)['model'], Engine::profile($controls, true)['model'], config('automation.policy')];
    }

    private function generate(int $id, float $deadline): void
    {
        $ticket = $this->guard($id, 'reserved', null, function ($task, $parent) {
            $subject = null;
            if ($task->kind === 'confession' && Engine::controls()->story_rotation) {
                $subject = app(StoryCalendar::class)->on($task->locale, $task->day)[$task->category];
            }

            return [$task, $parent?->body, $this->scope(), $subject];
        });
        if (! $ticket) {
            return;
        }
        [$task, $parentBody, $scope, $subject] = $ticket;
        $brief = EditorialBrief::for($task->locale, $task->kind, $task->category, $task->day, $task->slot, $subject);
        $response = $this->engine->generate($task->locale, $task->kind, $task->category, $parentBody, $brief, $id);
        $draft = Draft::validate($task, $response);
        $auto = $this->guard($id, 'reserved', null, function ($task) use ($draft, $scope, $brief) {
            if ($scope !== $this->scope()) {
                $this->transition($task, 'skipped', null);

                return false;
            }
            $fields = $draft?->store($task);
            if (! $fields) {
                $this->transition($task, 'failed', null);

                return false;
            }
            $fields['editor_scope'] = EditorGate::scope(Engine::controls());
            $fields['brief'] = json_encode($brief, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
            $this->transition($task, 'draft', null, $fields);

            return $this->engine->enabled('publish', $task->locale, $task->kind);
        });
        if ($auto && hrtime(true) / 1e9 + config('automation.timeout') <= $deadline
            && $this->engine->checkDraft($task->locale, $task->kind, $draft->body, $draft->title, $brief, $id)) {
            $this->publish($id, null, $scope);
        }
    }

    public function decide(User $admin, int $id, string $decision, ?string $assessment = null): bool
    {
        abort_unless(in_array($decision, ['publish', 'skip', 'withdraw'], true), 422);
        if ($assessment !== null) {
            abort_unless(in_array($assessment, self::ASSESSMENTS, true)
                && ($assessment === 'natural' ? $decision === 'publish' : $decision === 'skip'), 422);
        }
        if ($decision === 'publish') {
            return $this->publish($id, $admin, assessment: $assessment);
        }

        return DB::transaction(function () use ($admin, $id, $decision, $assessment) {
            $this->planner->lock($admin);
            $task = DB::table('ai_production_tasks')->where('id', $id)->lockForUpdate()->firstOrFail();
            if ($assessment !== null) {
                if ($task->status !== 'draft' || $task->day !== $this->planner->day() || ! Draft::read($task)) {
                    return false;
                }
                $this->transition($task, 'skipped', $admin, ['editor_assessment' => $assessment]);

                return true;
            }

            return $this->cancel($task, $admin, $decision);
        }, (int) config('database.transaction_retries'));
    }

    public function withdrawBatch(User $admin, string $batch): int
    {
        abort_unless(Str::isUuid($batch), 422);

        return DB::transaction(function () use ($admin, $batch) {
            $this->planner->lock($admin);
            $count = 0;
            foreach (DB::table('ai_production_tasks')->where('batch_id', $batch)->orderBy('id')->lockForUpdate()->get() as $task) {
                $count += (int) $this->cancel($task, $admin, $task->status === 'published' ? 'withdraw' : 'skip');
            }

            return $count;
        }, (int) config('database.transaction_retries'));
    }

    private function cancel(object $task, User $admin, string $decision): bool
    {
        if ($decision === 'skip' && in_array($task->status, ['reserved', 'draft'], true)) {
            $this->transition($task, 'skipped', $admin);

            return true;
        }
        if ($decision === 'withdraw' && $task->status === 'published' && $this->withdraw($task)) {
            $this->transition($task, 'withdrawn', $admin);

            return true;
        }

        return false;
    }

    private function publish(int $id, ?User $admin, ?array $checkedScope = null, ?string $assessment = null): bool
    {
        return (bool) $this->guard($id, 'draft', $admin, function ($task, $parent) use ($admin, $checkedScope, $assessment) {
            if (! $admin && ($checkedScope !== $this->scope() || ! $this->engine->enabled('publish', $task->locale, $task->kind))) {
                return false;
            }
            $draft = Draft::read($task);
            if (! $draft) {
                $this->transition($task, 'failed', $admin);

                return false;
            }
            $content = $task->kind === 'confession'
                ? $this->publishStory($task, $draft, $admin)
                : $this->publishQuestion($parent, $draft, $admin);
            $this->transition($task, 'published', $admin, ['published_id' => $content->id, 'published_at' => now(), 'editor_assessment' => $assessment]);

            return true;
        });
    }

    /** Recheck the current rule, daily capacity and parent state at both ends of each network request. */
    private function guard(int $id, string $status, ?User $admin, callable $action): mixed
    {
        return DB::transaction(function () use ($id, $status, $admin, $action) {
            $this->planner->lock($admin);
            $task = DB::table('ai_production_tasks')->where('id', $id)->lockForUpdate()->firstOrFail();
            if ($task->status !== $status) {
                return false;
            }
            if ($task->day !== $this->planner->day() || ($task->lease_until && now()->gte($task->lease_until))) {
                $this->transition($task, 'expired', $admin);

                return false;
            }
            $parent = null;
            if ($task->kind === 'comment') {
                $parent = $this->questionParent($task->locale, $task->category, $task);
            }
            $enabled = $this->engine->enabled('generate', $task->locale, $task->kind);
            // A paused channel must not turn a stale publish click into a destructive skip.
            if (! $enabled && $admin && $status === 'draft') {
                return false;
            }
            if (($task->kind === 'comment' && ! $parent)
                || ! $enabled
                || ! $this->hasCapacity($task)) {
                $this->transition($task, 'skipped', $admin);

                return false;
            }

            return $action($task, $parent);
        }, (int) config('database.transaction_retries'));
    }

    private function hasCapacity(object $task): bool
    {
        $rows = $this->planner->rows();
        $held = DB::table('ai_production_tasks')->where('day', $task->day)->where('id', '<=', $task->id)
            ->whereIn('status', ['reserved', 'draft']);
        if (array_sum(array_column($rows, 'ai')) + (clone $held)->count() > $this->planner->pool($rows)['available']) {
            return false;
        }
        foreach ($rows as $row) {
            if ($row['kind'] === $task->kind && $row['category'] === $task->category && $row['locale'] === $task->locale) {
                return $held->where(['locale' => $task->locale, 'kind' => $task->kind, 'category' => $task->category])->count() <= $row['capacity'];
            }
        }

        return false;
    }

    private function questionParent(string $locale, string $category, ?object $task = null): ?Confession
    {
        $story = Confession::query()->public()->where('origin', 'ai')->where('reviews_open', true)
            ->where('locale', $locale)->where('category_key', $category)
            ->where(fn ($q) => $q->whereNull('response_expectation')->orWhere('response_expectation', '!=', 'share'))
            ->whereDoesntHave('comments', fn ($q) => $q->whereIn('status', ['public', 'unpublished'])->orWhere('origin', 'ai'))
            ->whereNotExists(fn ($q) => $q->selectRaw('1')->from('report_groups')->whereColumn('confession_id', 'confessions.id')->where('status', 'pending'))
            ->when($task, fn ($q) => $q->whereKey($task->parent_id)->where('lock_version', $task->parent_version),
                fn ($q) => $q->whereNotExists(fn ($sub) => $sub->selectRaw('1')->from('ai_production_tasks')
                    ->whereColumn('parent_id', 'confessions.id')->whereIn('status', ['reserved', 'draft', 'published', 'withdrawn'])))
            ->orderByDesc('id')->lockForUpdate()->first();
        if ($story && LocalRisk::reason($story->title."\n".$story->body) === null) {
            return $story;
        }

        return null;
    }
}
