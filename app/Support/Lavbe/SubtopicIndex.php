<?php

namespace App\Support\Lavbe;

use App\Models\Confession;
use Illuminate\Support\Facades\DB;

/** One decision for one currently published revision. Never store source text here. */
final readonly class SubtopicIndex
{
    public function __construct(
        private Subtopics $topics,
        private SubtopicClassifier $classifier,
        private LocaleRegistry $locales,
    ) {}

    public function refresh(int $confessionId, bool $restoring = false): void
    {
        $this->sync($confessionId, 'local', restoring: $restoring);
    }

    /** The caller must authenticate the moderator, verify their scope and record the audit. */
    public function override(int $confessionId, int $revisionId, ?string $key): void
    {
        $this->sync($confessionId, 'manual', $revisionId, $key);
    }

    /** Provider results can arrive after an edit or a manual exclusion. */
    public function suggest(int $confessionId, int $revisionId, string $key): bool
    {
        return $this->sync($confessionId, 'openai', $revisionId, $key);
    }

    private function sync(int $id, string $method, ?int $expectedRevision = null, ?string $key = null, bool $restoring = false): bool
    {
        return DB::transaction(function () use ($id, $method, $expectedRevision, $key, $restoring): bool {
            // Match the moderation lock order and always reload the current publication.
            $story = Confession::query()->lockForUpdate()->find($id, [
                'id', 'public_revision_id', 'category_key', 'locale', 'origin', 'status', 'published_at', 'deleted_at',
            ]);
            $rows = DB::table('confession_subtopics')->where('confession_id', $id);
            $revision = null;
            if ($story?->status === 'public' && $story->published_at && ! $story->published_at->isFuture()
                && ! $story->deleted_at && $story->origin !== 'ai' && $story->public_revision_id
                && $this->topics->keys((string) $story->category_key)
                && ($this->locales->resolveTag($story->locale)['code'] ?? null) === $story->locale) {
                $revision = $story->publicRevision()->where('confession_id', $id)->where('status', 'approved')
                    ->where('category_key', $story->category_key)->lockForUpdate()->first(['id', 'title', 'body', 'subtopic_key']);
            }
            if (! $revision || ($expectedRevision !== null && $expectedRevision !== $revision->id)) {
                abort_if($method === 'manual', 409);
                if ($method === 'local') {
                    $rows->delete();
                }

                return false;
            }

            $previous = $rows->lockForUpdate()->first();
            $sameEdition = $previous && (int) $previous->revision_id === $revision->id
                && $previous->category_key === $story->category_key && $previous->locale === $story->locale;
            if ($sameEdition && $previous->method === 'manual' && $method !== 'manual') {
                return false;
            }

            // Hiding purges the public index. Restore only the latest staff decision
            // for this exact revision, including an explicit exclusion or reset.
            if ($restoring) {
                $choice = DB::table('moderation_audits')->where('target_type', 'confession')
                    ->where('target_key', (string) $id)->where('revision_id', $revision->id)
                    ->where('decision', 'set_subtopic')->latest('id')->value('new_state');
                if ($choice === 'none' || in_array($choice, $this->topics->keys($story->category_key), true)) {
                    $method = 'manual';
                    $key = $choice === 'none' ? null : $choice;
                }
            }

            // A public revision's valid author choice survives a full rebuild, a
            // hidden/restored publication and even the absence of the index row.
            $hasAuthorChoice = in_array($revision->subtopic_key, $this->topics->keys($story->category_key), true);
            if ($method === 'openai' && ($hasAuthorChoice || ($sameEdition && $previous->subtopic_key !== null))) {
                return false;
            }
            if ($method === 'local' && $hasAuthorChoice) {
                $method = 'author';
                $key = $revision->subtopic_key;
            } elseif ($method === 'local') {
                if ($sameEdition && $previous->method === 'openai') {
                    return false;
                }
                $key = $this->classifier->classify($story->locale, $story->category_key, (string) $revision->title, $revision->body);
            } elseif ($key !== null && ! in_array($key, $this->topics->keys($story->category_key), true)) {
                abort_if($method === 'manual', 422);

                return false;
            }

            $hash = hash('sha256', SubtopicClassifier::normalize($revision->body, $story->locale));
            if ($sameEdition && $previous->method === $method && $previous->subtopic_key === $key && $previous->content_hash === $hash) {
                return false;
            }

            $entry = [
                'revision_id' => $revision->id, 'locale' => $story->locale, 'category_key' => $story->category_key,
                'subtopic_key' => $key, 'method' => $method, 'content_hash' => $hash, 'updated_at' => now(),
            ];
            if ($previous) {
                $rows->update($entry);
            } else {
                $rows->insert($entry + ['confession_id' => $id, 'created_at' => now()]);
            }

            return true;
        }, (int) config('database.transaction_retries'));
    }
}
