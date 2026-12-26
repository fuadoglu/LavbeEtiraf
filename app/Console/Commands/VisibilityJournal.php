<?php

namespace App\Console\Commands;

use App\Models\CommentResponse;
use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Models\ConfessionContinuation;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\RoutePatterns;
use App\Support\Moderation\ConfessionErasure;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use JsonException;
use SplFileObject;
use Symfony\Component\Console\Output\OutputInterface;

final class VisibilityJournal extends Command
{
    protected $signature = 'lavbe:visibility-journal {file? : Saved journal to compare with a restored database} {--apply : Apply restrictions to an isolated restore}';

    protected $description = 'Export or replay confession and participation restrictions without exporting content.';

    private const RESTRICTED = ['hidden', 'withdrawn', 'deleted'];

    private const PARTICIPATION = [
        'comment' => ['hidden', 'withdrawn', 'rejected'],
        'reply' => ['hidden', 'withdrawn', 'rejected'],
        'response' => ['hidden', 'rejected'],
        'continuation' => ['hidden', 'rejected'],
    ];

    public function handle(LocaleRegistry $locales): int
    {
        $path = $this->argument('file');
        $apply = $this->option('apply');
        if ($apply && (! $path || ! app()->environment(['local', 'testing', 'restore']))) {
            $this->error('Apply requires a journal file and an isolated restore environment.');

            return self::FAILURE;
        }
        if ($path === null) {
            return $this->export();
        }
        if (! is_file($path) || ! is_readable($path)) {
            $this->error('The journal is not a readable local file.');

            return self::FAILURE;
        }
        $file = new SplFileObject($path);
        if (! $file->flock(LOCK_SH)) {
            $this->error('The journal could not be locked for reading.');

            return self::FAILURE;
        }

        $allowedLocales = array_column($locales->all(), 'code');
        foreach ($file as $line) {
            if (trim($line) !== '' && $this->decode($line, $allowedLocales) === null) {
                $this->error('Invalid journal row at line '.($file->key() + 1).'.');

                return self::FAILURE;
            }
        }
        $changed = 0;
        // Apply story restrictions first, before any child advances the story generation.
        foreach ([true, false] as $stories) {
            foreach ($file as $line) {
                if (trim($line) === '') {
                    continue;
                }
                $row = $this->decode($line, $allowedLocales);
                if (($row['type'] === 'confession') === $stories) {
                    $changed += $this->replay($row, $apply);
                }
            }
        }
        $this->info($changed.($apply ? ' restrictions applied.' : ' restrictions to apply.'));

        return self::SUCCESS;
    }

    private function export(): int
    {
        foreach (Confession::query()->whereIn('status', self::RESTRICTED)
            ->select(['id', 'public_id', 'locale', 'status', 'visibility_version', 'ever_public', 'deleted_at'])
            ->lazyById() as $row) {
            $this->output->writeln(json_encode([
                'type' => 'confession',
                'public_id' => $row->public_id,
                'locale' => $row->locale,
                'status' => $row->status,
                'version' => (int) $row->visibility_version,
                'ever_public' => $row->ever_public,
                'deleted_at' => $row->deleted_at?->timestamp,
            ], JSON_THROW_ON_ERROR), OutputInterface::OUTPUT_RAW);
        }

        $columns = ['id', 'status', 'visibility_version'];
        $story = 'confession:id,public_id,visibility_version,status';
        $comments = ConfessionComment::query()->with([$story, 'parent:id,public_id'])
            ->select([...$columns, 'public_id', 'confession_id', 'parent_comment_id'])
            ->whereIn('status', self::PARTICIPATION['comment']);
        foreach ($comments->lazyById() as $row) {
            $this->writeParticipation($row->parent_comment_id ? 'reply' : 'comment', $row, $row->confession,
                $row->public_id, $row->parent?->public_id);
        }
        $responses = CommentResponse::query()->with(['comment:id,public_id,confession_id', 'comment.'.$story])
            ->select([...$columns, 'comment_id'])->whereIn('status', self::PARTICIPATION['response']);
        foreach ($responses->lazyById() as $row) {
            // A comment has exactly one author response and its UUID is stable across restores.
            $this->writeParticipation('response', $row, $row->comment->confession, $row->comment->public_id);
        }
        $continuations = ConfessionContinuation::query()->with($story)
            ->select([...$columns, 'public_id', 'confession_id'])->whereIn('status', self::PARTICIPATION['continuation']);
        foreach ($continuations->lazyById() as $row) {
            $this->writeParticipation('continuation', $row, $row->confession, $row->public_id);
        }

        return self::SUCCESS;
    }

    private function writeParticipation(
        string $type,
        ConfessionComment|CommentResponse|ConfessionContinuation $target,
        Confession $story,
        string $targetId,
        ?string $parentId = null,
    ): void {
        if ($story->status === 'deleted') {
            return;
        }
        $this->output->writeln(json_encode([
            'type' => $type,
            'public_id' => $story->public_id,
            'story_version' => $story->visibility_version,
            'target_public_id' => $targetId,
            'parent_public_id' => $parentId,
            'status' => $target->status,
            'version' => $target->visibility_version,
        ], JSON_THROW_ON_ERROR), OutputInterface::OUTPUT_RAW);
    }

    private function validId(mixed $id): bool
    {
        return is_string($id) && preg_match('/^'.RoutePatterns::UUID_V4.'$/D', $id) === 1;
    }

    private function decode(string $line, array $locales): ?array
    {
        try {
            $row = json_decode($line, true, flags: JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            return null;
        }

        if (! is_array($row) || ! $this->validId($row['public_id'] ?? null)
            || ! is_int($row['version'] ?? null) || $row['version'] < 1) {
            return null;
        }
        // Older exports contain only confession rows, without a type.
        $row += ['type' => 'confession'];
        $type = $row['type'];
        if ($type !== 'confession') {
            if (! is_string($type) || ! isset(self::PARTICIPATION[$type])
                || ! in_array($row['status'] ?? null, self::PARTICIPATION[$type], true)
                || ! is_int($row['story_version'] ?? null) || $row['story_version'] < 1
                || ! $this->validId($row['target_public_id'] ?? null)
                || ($type === 'reply' ? ! $this->validId($row['parent_public_id'] ?? null) : isset($row['parent_public_id']))) {
                return null;
            }

            return $row;
        }
        if (! in_array($row['locale'] ?? null, $locales, true)
            || ! in_array($row['status'] ?? null, self::RESTRICTED, true)
            || ! is_bool($row['ever_public'] ?? null)
            || ($row['status'] === 'deleted' && (! is_int($row['deleted_at'] ?? null) || $row['deleted_at'] < 1 || $row['deleted_at'] > now()->timestamp))) {
            return null;
        }

        return $row;
    }

    private function replay(array $row, bool $apply): int
    {
        return DB::transaction(function () use ($row, $apply): int {
            $query = Confession::query()->where('public_id', $row['public_id']);
            $found = ($apply ? $query->lockForUpdate() : $query)->first();
            if ($row['type'] !== 'confession') {
                return $this->replayParticipation($found, $row, $apply);
            }
            if ($found && ($found->status === 'deleted' || $found->visibility_version >= $row['version'])) {
                return 0;
            }
            if (! $found && $row['status'] !== 'deleted') {
                return 0;
            }
            if (! $apply) {
                return 1;
            }

            $confession = $found ?? new Confession(['public_id' => $row['public_id'], 'locale' => $row['locale']]);
            if ($row['status'] === 'deleted') {
                ConfessionErasure::scrub($confession, Carbon::createFromTimestampUTC($row['deleted_at']));
            }
            $confession->forceFill([
                'locale' => $row['locale'],
                'status' => $row['status'],
                'ever_public' => $confession->ever_public || $row['ever_public'],
                'visibility_version' => $row['version'],
                'lock_version' => (int) $confession->lock_version + 1,
                'staff_assignee_id' => null,
                'republish_requested_at' => null,
            ])->save();

            return 1;
        }, (int) config('database.transaction_retries'));
    }

    private function replayParticipation(?Confession $story, array $row, bool $apply): int
    {
        if (! $story || $story->status === 'deleted') {
            return 0;
        }
        $id = $row['target_public_id'];
        $query = match ($row['type']) {
            'comment' => $story->comments()->where('public_id', $id)->whereNull('parent_comment_id'),
            'reply' => $story->comments()->where('public_id', $id)
                ->whereHas('parent', fn ($parent) => $parent->where('confession_id', $story->id)->where('public_id', $row['parent_public_id'])),
            'response' => CommentResponse::query()
                ->whereHas('comment', fn ($comment) => $comment->where('confession_id', $story->id)->where('public_id', $id)),
            'continuation' => $story->continuations()->where('public_id', $id),
        };
        $target = ($apply ? $query->lockForUpdate() : $query)->first();
        if (! $target || in_array($target->status, ['deleted', 'withdrawn'], true)
            || $target->visibility_version >= $row['version']) {
            return 0;
        }
        if (! $apply) {
            return 1;
        }

        // Each reply has its own decision. Cascading an older parent decision could undo a newer review.
        $target->forceFill([
            'status' => $row['status'],
            'body' => '',
            'visibility_version' => $row['version'],
            'lock_version' => $target->lock_version + 1,
        ])->save();
        $target->revisions()->where('status', 'pending')->update(['status' => 'cancelled']);
        $story->lock_version++;
        $story->visibility_version = max($story->visibility_version, $row['story_version']);
        $story->save();

        return 1;
    }
}
