<?php

namespace App\Support\Automation\Production;

use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Models\ConfessionRevision;
use App\Models\ModerationAudit;
use App\Models\ModerationOutbox;
use App\Models\User;
use App\Support\Automation\Engine;
use App\Support\Lavbe\AuthorAlias;
use App\Support\Lavbe\Subtopics;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** These writes are private to the guarded transaction in Studio. No guest credentials or staff impersonation. */
trait Publication
{
    private function publishStory(object $task, Draft $draft, ?User $admin): Confession
    {
        $story = Confession::query()->create([
            'origin' => 'ai', 'locale' => $task->locale, 'category_key' => $task->category,
            'title' => $draft->title, 'body' => $draft->body, 'status' => 'unpublished',
            'public_id' => (string) Str::uuid(), 'author_alias' => AuthorAlias::generateAvailable(),
            'reviews_open' => true, 'lock_version' => 1, 'visibility_version' => 1,
        ]);
        $brief = json_decode($task->brief ?? '{}', true);
        $subject = $brief['subtopic_key'] ?? null;
        $revision = $story->revisions()->make([
            'subtopic_key' => in_array($subject, app(Subtopics::class)->keys($task->category), true) ? $subject : null,
            'revision' => 1, 'category_key' => $task->category, 'title' => $draft->title,
            'body' => $draft->body, 'status' => 'approved',
        ]);
        $revision->forceFill(['reviewed_at' => now(), 'reviewed_by_user_id' => $admin?->id])->save();
        $story->forceFill([
            'public_revision_id' => $revision->id, 'status' => 'public', 'ever_public' => true,
            'public_updated_at' => now(), 'published_at' => now(), 'first_published_at' => now(),
            'excerpt' => Str::limit(preg_replace('/\s+/u', ' ', $draft->body), config('lavbe.seo_description_excerpt'), ''),
        ])->save();
        $this->discover($story, 'publish', $revision);

        return $story;
    }

    private function publishQuestion(Confession $parent, Draft $draft, ?User $admin): ConfessionComment
    {
        $comment = $parent->comments()->create([
            'origin' => 'ai', 'status' => 'unpublished', 'public_id' => (string) Str::uuid(),
            'author_alias' => config('production.question_author'), 'body' => $draft->body,
        ]);
        $revision = $comment->revisions()->create([
            'revision' => 1, 'body' => $draft->body, 'status' => 'approved',
            'reviewed_at' => now(), 'reviewed_by_user_id' => $admin?->id,
        ]);
        $comment->forceFill([
            'public_revision_id' => $revision->id, 'status' => 'public',
            'published_at' => now(), 'first_published_at' => now(),
        ])->save();
        $parent->lock_version++;
        $parent->visibility_version++;
        $parent->save();

        return $comment;
    }

    private function discover(Confession $story, string $event, ?ConfessionRevision $revision): void
    {
        ModerationOutbox::query()->create([
            'event_key' => hash('sha256', implode('|', [$story->public_id, $story->visibility_version, $event])),
            'target_public_id' => $story->public_id, 'event_type' => $event, 'visibility_version' => $story->visibility_version,
            'locale' => $story->locale, 'category_key' => $story->category_key, 'occurred_at' => now(),
            'revision_id' => $revision?->id,
            'revision_hash' => $revision ? hash_hmac('sha256', json_encode([
                'title' => $revision->title, 'author_display_name' => null,
                'body' => $revision->body, 'category_key' => $revision->category_key,
                ...($revision->subtopic_key !== null ? ['subtopic_key' => $revision->subtopic_key] : []),
            ], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR), config('app.key')) : null,
        ]);
    }

    private function withdraw(object $task): bool
    {
        $story = Confession::query()->where('origin', 'ai')->whereKey($task->parent_id ?? $task->published_id)
            ->lockForUpdate()->first();
        if (! $story) {
            return false;
        }
        if ($task->kind === 'confession') {
            if (! in_array($story->status, ['public', 'hidden'], true)) {
                return false;
            }
            // Do not lift a moderation hold. A later restore must still respect the withdrawal.
            $story->public_before_hide = false;
            if ($story->status === 'public') {
                $story->status = 'withdrawn';
            }
            $story->republish_requested_at = null;
            DB::table('ai_production_tasks')->where('parent_id', $story->id)->whereIn('status', ['draft', 'reserved'])
                ->update(['status' => 'skipped', 'lease_until' => null, 'ciphertext' => null, 'updated_at' => now()]);
        } else {
            $comment = $story->comments()->where('origin', 'ai')->whereKey($task->published_id)->lockForUpdate()->first();
            if (! $comment || ! in_array($comment->status, ['public', 'hidden'], true)) {
                return false;
            }
            $comment->status = 'withdrawn';
            $comment->body = '';
            $comment->lock_version++;
            $comment->visibility_version++;
            $comment->save();
            $comment->replies()->where('status', 'public')->update([
                'status' => 'hidden', 'body' => '', 'lock_version' => DB::raw('lock_version + 1'),
                'visibility_version' => DB::raw('visibility_version + 1'),
            ]);
        }
        $story->lock_version++;
        $story->visibility_version++;
        $story->save();
        if ($task->kind === 'confession') {
            $this->discover($story, 'withdraw', null);
        }

        return true;
    }

    private function transition(object $task, string $status, ?User $admin, array $attributes = []): void
    {
        DB::table('ai_production_tasks')->where('id', $task->id)->update($attributes + [
            'status' => $status, 'ciphertext' => null, 'lease_until' => null, 'updated_at' => now(),
        ]);
        ModerationAudit::query()->create([
            'actor_user_id' => $admin?->id, 'target_type' => 'production_task', 'target_key' => (string) $task->id,
            'grant_snapshot' => [
                'role' => $admin ? 'admin' : 'system', 'locale' => $task->locale, 'kind' => $task->kind,
                'model' => Engine::profile(story: $task->kind === 'confession')['model'], 'policy' => config('automation.policy'),
                'editor_assessment' => $attributes['editor_assessment'] ?? null,
                'category' => $task->category, 'published_id' => $attributes['published_id'] ?? $task->published_id,
            ],
            'decision' => 'production_'.$status, 'previous_state' => $task->status, 'new_state' => $status,
            'request_id' => $task->batch_id, 'created_at' => now(),
        ]);
    }
}
