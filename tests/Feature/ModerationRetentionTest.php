<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Models\ConfessionRevision;
use App\Models\ModerationAppeal;
use App\Models\ModerationAudit;
use App\Models\ReportGroup;
use App\Support\Moderation\ConfessionErasure;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class ModerationRetentionTest extends TestCase
{
    use RefreshDatabase;

    public function test_retention_has_a_dry_run_and_preserves_live_revisions_and_open_cases(): void
    {
        $this->freezeSecond();
        $story = Confession::factory()->create(['locale' => 'az']);
        $held = Confession::factory()->create(['locale' => 'az']);
        $this->report($held, 'pending');
        $expired = $this->rejectedRevision($story, 2, 30);
        $recent = $this->rejectedRevision($story, 3, 29);
        $heldRevision = $this->rejectedRevision($held, 2, 31);
        $closed = $this->report($story, 'resolved');
        $submission = $closed->submissions()->create([
            'reporter_hash' => hash('sha256', 'synthetic reporter'),
            'idempotency_hash' => hash('sha256', 'synthetic report'),
            'payload_fingerprint' => hash('sha256', 'synthetic fingerprint'),
            'reason_code' => 'privacy',
            'details' => 'Synthetic closed report',
        ]);
        $audit = ModerationAudit::query()->create([
            'target_type' => 'confession', 'target_key' => (string) $story->id, 'decision' => 'hide',
        ]);
        $appeal = ModerationAppeal::query()->create([
            'target_type' => 'confession', 'target_id' => $story->id, 'confession_id' => $story->id,
            'hide_audit_id' => $audit->id, 'owner_hash' => hash('sha256', 'synthetic owner'),
            'idempotency_hash' => hash('sha256', 'synthetic appeal'), 'payload_fingerprint' => hash('sha256', 'synthetic fingerprint'),
            'details' => 'Synthetic closed appeal', 'status' => 'resolved', 'reviewed_at' => now()->subDays(31),
        ]);
        config(['retention.rejected_days' => 0, 'retention.resolved_days' => 0]);
        $this->artisan('lavbe:prune-moderation-data --apply')->assertSuccessful();
        $this->assertSame('Synthetic rejected body', $expired->fresh()->body);
        config(['retention.rejected_days' => 30, 'retention.resolved_days' => 30]);
        $this->artisan('lavbe:prune-moderation-data')->expectsOutput('confession_revisions: 1 eligible in this batch')->assertSuccessful();
        $this->assertSame('Synthetic rejected body', $expired->fresh()->body);
        $this->assertNotNull($appeal->fresh()->details);

        $this->artisan('lavbe:prune-moderation-data --apply')->expectsOutput('confession_revisions: 1 processed')->assertSuccessful();
        $this->assertSame('', $expired->fresh()->body);
        $this->assertNull($expired->fresh()->moderator_message);
        $this->assertSame('Synthetic rejected body', $recent->fresh()->body);
        $this->assertSame('Synthetic rejected body', $heldRevision->fresh()->body);
        $this->assertNull($submission->fresh()->details);
        $this->assertNull($appeal->fresh()->details);
        $this->assertSame('resolved', $appeal->fresh()->status);
        $this->assertSame('approved', $story->fresh()->publicRevision->status);
        $this->get('/az/confession/'.$story->public_id)->assertOk();
        $this->artisan('lavbe:prune-moderation-data --apply')->expectsOutput('confession_revisions: 0 processed')->assertSuccessful();
    }

    public function test_deleted_story_participation_is_pruned_only_after_its_open_case_resolves(): void
    {
        config(['retention.deleted_participation_days' => 30]);
        $story = Confession::factory()->create();
        $comment = ConfessionComment::query()->create([
            'confession_id' => $story->id, 'public_id' => (string) Str::uuid(), 'author_alias' => 'Lavbe #ABCD1234',
            'body' => 'Synthetic comment', 'status' => 'public', 'published_at' => now()->subDays(35),
        ]);
        $revision = $comment->revisions()->create(['revision' => 1, 'body' => $comment->body, 'status' => 'approved']);
        $comment->update(['public_revision_id' => $revision->id]);
        $group = $this->report($story, 'pending');
        ConfessionErasure::scrub($story, now()->subDays(31));
        $story->save();

        $this->artisan('lavbe:prune-moderation-data --apply')->expectsOutput('deleted_confession_participation: 0 processed')->assertSuccessful();
        $this->assertSame('Synthetic comment', $comment->fresh()->body);
        $group->update(['status' => 'resolved', 'resolved_at' => now()]);
        $this->artisan('lavbe:prune-moderation-data --apply')->expectsOutput('deleted_confession_participation: 1 processed')->assertSuccessful();
        $this->assertDatabaseMissing('confession_comment_revisions', ['id' => $revision->id]);
        $this->assertSame('', $comment->fresh()->body);
        $this->assertDatabaseHas('report_groups', ['id' => $group->id]);
    }

    public function test_backup_visibility_replay_keeps_hidden_and_deleted_stories_out_of_public_read_paths(): void
    {
        $hidden = Confession::factory()->create(['locale' => 'az', 'title' => 'Synthetic hidden story']);
        $deleted = Confession::factory()->create(['locale' => 'az', 'title' => 'Synthetic erased story']);
        $missingId = (string) Str::uuid();
        DB::beginTransaction();
        try {
            $hidden->update(['status' => 'hidden', 'visibility_version' => 2]);
            $missing = Confession::factory()->create(['public_id' => $missingId, 'locale' => 'az']);
            foreach ([$deleted, $missing] as $story) {
                ConfessionErasure::scrub($story, now());
                $story->forceFill(['visibility_version' => 2, 'ever_public' => true])->save();
            }
            $this->assertSame(0, Artisan::call('lavbe:visibility-journal'));
            $journal = Artisan::output();
            $this->assertStringNotContainsString('Synthetic', $journal);
        } finally {
            DB::rollBack();
        }

        $file = tempnam(sys_get_temp_dir(), 'lavbe-visibility-test-');
        try {
            $deletedPath = '/az/confession/'.$deleted->public_id;
            $hiddenPath = '/az/confession/'.$hidden->public_id;
            file_put_contents($file, $journal."invalid-tail\n");
            $this->artisan('lavbe:visibility-journal', ['file' => $file, '--apply' => true])->assertFailed();
            $this->get($hiddenPath)->assertOk();
            file_put_contents($file, $journal);
            $this->artisan('lavbe:visibility-journal', ['file' => $file])->expectsOutput('3 restrictions to apply.')->assertSuccessful();
            $this->get($deletedPath)->assertOk();
            $this->artisan('lavbe:visibility-journal', ['file' => $file, '--apply' => true])->expectsOutput('3 restrictions applied.')->assertSuccessful();
            $this->get($hiddenPath)->assertNotFound();
            $this->get($deletedPath)->assertGone();
            $this->get('/az/confession/'.$missingId)->assertGone();
            $this->get('/az')->assertOk()->assertDontSee('Synthetic hidden story')->assertDontSee('Synthetic erased story');
            $this->get('/az/sitemap.xml')->assertOk()->assertDontSee($hidden->public_id)->assertDontSee($deleted->public_id);
            $this->artisan('lavbe:visibility-journal', ['file' => $file, '--apply' => true])->expectsOutput('0 restrictions applied.')->assertSuccessful();
        } finally {
            unlink($file);
        }
    }

    private function report(Confession $story, string $status): ReportGroup
    {
        return ReportGroup::query()->create([
            'target_type' => 'confession', 'target_id' => $story->id, 'confession_id' => $story->id,
            'channel' => 'community', 'status' => $status, 'last_reason_code' => 'privacy',
            'resolved_at' => $status === 'resolved' ? now()->subDays(31) : null,
        ]);
    }

    private function rejectedRevision(Confession $story, int $number, int $age): ConfessionRevision
    {
        $revision = $story->revisions()->make([
            'revision' => $number, 'title' => 'Synthetic rejected title', 'body' => 'Synthetic rejected body',
            'status' => 'rejected',
        ]);
        $revision->forceFill(['moderator_message' => 'Synthetic private explanation', 'reviewed_at' => now()->subDays($age)])->save();

        return $revision;
    }
}
