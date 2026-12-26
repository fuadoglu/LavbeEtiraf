<?php

namespace Tests\Feature;

use App\Models\CommentResponse;
use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Models\ConfessionContinuation;
use App\Models\ModeratorGrant;
use App\Models\User;
use App\Support\Moderation\ModerationService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Tests\TestCase;

class RestoredParticipationTest extends TestCase
{
    use RefreshDatabase;

    private Confession $story;

    private User $moderator;

    private string $file;

    protected function setUp(): void
    {
        parent::setUp();
        $this->story = Confession::factory()->create()->refresh();
        $this->moderator = User::factory()->create();
        ModeratorGrant::query()->create([
            'user_id' => $this->moderator->id, 'role' => 'moderator', 'locale' => 'az', 'reason' => 'Synthetic exercise',
        ]);
        $this->file = tempnam(sys_get_temp_dir(), 'lavbe-participation-');
    }

    protected function tearDown(): void
    {
        unlink($this->file);
        parent::tearDown();
    }

    public function test_replayed_independent_restrictions_keep_the_story_and_unrelated_content_visible(): void
    {
        $comment = $this->comment('Synthetic restricted comment');
        $thread = $this->comment('Synthetic public thread');
        $reply = $this->comment('Synthetic restricted reply', $thread);
        $response = $thread->response()->make();
        $this->publish($response, 'Synthetic restricted author response');
        $continuation = $this->story->continuations()->make(['public_id' => (string) Str::uuid()]);
        $this->publish($continuation, 'Synthetic restricted continuation');
        $targets = [$comment, $reply, $response, $continuation];
        $texts = array_column($targets, 'body');
        $path = '/az/confession/'.$this->story->public_id;

        DB::beginTransaction();
        try {
            foreach ($targets as $target) {
                $this->decide($target, 'hide');
            }
            $this->get($path)->assertOk()->assertSee($thread->body)->assertDontSee($texts);
            $journal = $this->export();
        } finally {
            DB::rollBack();
        }
        $this->assertStringNotContainsString('Synthetic', $journal);
        $this->assertStringNotContainsString($thread->author_alias, $journal);
        $this->artisan('lavbe:visibility-journal', ['file' => $this->file])
            ->expectsOutput('4 restrictions to apply.')->assertSuccessful();
        $this->get($path)->assertOk()->assertSee($texts);

        $this->apply(4);
        $this->apply(0);
        foreach ($targets as $target) {
            $this->assertSame('hidden', $target->refresh()->status);
            $this->assertSame('', $target->body);
            $this->assertSame(2, $target->lock_version);
            $this->assertSame(2, $target->visibility_version);
        }
        $this->get($path)->assertOk()->assertSee($thread->body)->assertDontSee($texts);
        $this->get('/az')->assertOk()->assertSee($this->story->public_id)->assertDontSee($texts);
        $xml = $this->get('/az/sitemap-1.xml')->assertOk()->streamedContent();
        $this->assertStringContainsString($this->story->public_id, $xml);
        foreach ($texts as $text) {
            $this->assertStringNotContainsString($text, $xml);
        }
        $activity = Confession::query()->withPublicActivity()->sole();
        $this->assertSame(1, $activity->public_comment_count);
        $this->assertSame(0, $activity->public_continuation_count);
    }

    public function test_hiding_a_thread_cancels_pending_author_responses_before_restore(): void
    {
        $thread = $this->comment('Synthetic thread');
        $reply = $this->comment('Synthetic nested reply', $thread);
        $unrelated = $this->comment('Synthetic other comment');
        $pending = function (ConfessionComment $item) {
            $response = $item->response()->create(['body' => '', 'status' => 'unpublished']);

            return $response->revisions()->create(['revision' => 1, 'body' => 'Synthetic pending author response', 'status' => 'pending']);
        };
        $first = $pending($thread);
        $second = $pending($reply);
        $other = $pending($unrelated);

        $this->decide($thread, 'hide');
        $this->assertSame('cancelled', $first->refresh()->status);
        $this->assertSame('cancelled', $second->refresh()->status);
        $this->assertSame('pending', $other->refresh()->status);
        $this->decide($thread, 'restore');
        $this->decide($reply, 'restore');
        $this->assertSame('cancelled', $first->refresh()->status);
        $this->assertSame('cancelled', $second->refresh()->status);
        try {
            app(ModerationService::class)->decideParticipation(
                $this->moderator, 'response', $first->response_id, $first->id, $first->response->lock_version,
                $this->story->refresh()->lock_version, 'approve', 'acceptable', Str::random(32), (string) Str::uuid(),
            );
            $this->fail('A cancelled author response was approved.');
        } catch (HttpException $error) {
            $this->assertSame(409, $error->getStatusCode());
        }
        $this->get('/az/confession/'.$this->story->public_id)->assertOk()->assertDontSee($first->body);
    }

    public function test_parent_replay_preserves_newer_decisions_and_does_not_republish_replies_on_restore(): void
    {
        $thread = $this->comment('Synthetic thread');
        $reply = $this->comment('Synthetic nested reply', $thread);
        $pending = $thread->replies()->create([
            'confession_id' => $this->story->id, 'public_id' => (string) Str::uuid(),
            'body' => '', 'author_alias' => 'Lavbe #ABCDEF12',
        ]);
        $revision = $pending->revisions()->create(['revision' => 1, 'body' => 'Synthetic pending reply', 'status' => 'pending']);
        $newer = $this->comment('Synthetic reviewed comment');
        DB::beginTransaction();
        try {
            $this->decide($thread, 'hide');
            $this->decide($newer, 'hide');
            $this->export();
        } finally {
            DB::rollBack();
        }
        $this->decide($newer, 'hide');
        $this->decide($newer, 'restore');
        $this->apply(3);
        $this->assertSame('cancelled', $revision->refresh()->status);
        $this->assertSame('rejected', $pending->refresh()->status);
        $this->assertSame('hidden', $reply->refresh()->status);
        $this->decide($thread, 'restore');
        $this->apply(0);
        $this->assertSame(3, $newer->refresh()->visibility_version);
        $this->assertSame('public', $thread->refresh()->status);
        $this->get('/az/confession/'.$this->story->public_id)->assertOk()
            ->assertSee([$thread->body, $newer->body])->assertDontSee(['Synthetic nested reply', 'Synthetic pending reply']);
    }

    public function test_a_withdrawn_thread_stays_private_even_after_a_repeated_export(): void
    {
        $thread = $this->comment('Synthetic withdrawn thread');
        $reply = $this->comment('Synthetic withdrawn reply', $thread);
        DB::beginTransaction();
        try {
            $this->decide($thread, 'hide');
            $thread->update(['status' => 'withdrawn', 'visibility_version' => 3]);
            $this->export();
        } finally {
            DB::rollBack();
        }
        $this->apply(2);
        $this->export();
        $this->apply(0);
        $this->assertSame('withdrawn', $thread->refresh()->status);
        $this->assertSame('hidden', $reply->refresh()->status);
        $this->get('/az/confession/'.$this->story->public_id)->assertOk()
            ->assertDontSee(['Synthetic withdrawn thread', 'Synthetic withdrawn reply']);
    }

    public function test_malformed_rows_are_rejected_before_writes_and_legacy_story_rows_apply_first(): void
    {
        $thread = $this->comment('Synthetic thread for replay');
        DB::beginTransaction();
        try {
            $this->decide($thread, 'hide');
            $row = json_decode($this->export(), true, flags: JSON_THROW_ON_ERROR);
        } finally {
            DB::rollBack();
        }
        foreach (['type' => 'other', 'status' => 'public', 'target_public_id' => 123, 'version' => 0] as $field => $value) {
            file_put_contents($this->file, json_encode($row)."\n".json_encode([$field => $value] + $row));
            $this->artisan('lavbe:visibility-journal', ['file' => $this->file, '--apply' => true])->assertFailed();
            $this->assertSame('public', $thread->refresh()->status);
        }

        $other = Confession::factory()->create();
        file_put_contents($this->file, json_encode(['public_id' => $other->public_id] + $row));
        $this->apply(0);
        $this->assertSame('public', $thread->refresh()->status);

        $legacy = [
            'public_id' => $this->story->public_id, 'locale' => 'az', 'status' => 'withdrawn',
            'version' => $row['story_version'], 'ever_public' => true, 'deleted_at' => null,
        ];
        file_put_contents($this->file, json_encode($row)."\n".json_encode($legacy));
        $this->apply(2);
        $this->apply(0);
        $this->assertSame('withdrawn', $this->story->refresh()->status);
        $this->assertSame('hidden', $thread->refresh()->status);
        $this->get('/az/confession/'.$this->story->public_id)->assertNotFound();
    }

    private function comment(string $body, ?ConfessionComment $parent = null): ConfessionComment
    {
        $comment = $this->story->comments()->make([
            'parent_comment_id' => $parent?->id, 'public_id' => (string) Str::uuid(), 'author_alias' => 'Lavbe #ABCDEF12',
        ]);
        $this->publish($comment, $body);

        return $comment;
    }

    private function publish(ConfessionComment|CommentResponse|ConfessionContinuation $target, string $body): void
    {
        $target->forceFill(['status' => 'public', 'published_at' => now(), 'body' => $body])->save();
        $revision = $target->revisions()->create(['revision' => 1, 'body' => $body, 'status' => 'approved']);
        $target->update(['public_revision_id' => $revision->id]);
        $target->refresh();
    }

    private function decide(ConfessionComment|CommentResponse|ConfessionContinuation $target, string $decision): void
    {
        $type = match (true) {
            $target instanceof CommentResponse => 'response',
            $target instanceof ConfessionContinuation => 'continuation',
            default => 'comment',
        };
        app(ModerationService::class)->decideParticipation(
            $this->moderator, $type, $target->id, $target->public_revision_id, $target->refresh()->lock_version,
            $this->story->refresh()->lock_version, $decision, 'privacy', Str::random(32), (string) Str::uuid(),
        );
    }

    private function export(): string
    {
        $this->assertSame(0, Artisan::call('lavbe:visibility-journal'));
        $journal = Artisan::output();
        file_put_contents($this->file, $journal);

        return $journal;
    }

    private function apply(int $count): void
    {
        $this->artisan('lavbe:visibility-journal', ['file' => $this->file, '--apply' => true])
            ->expectsOutput($count.' restrictions applied.')->assertSuccessful();
    }
}
