<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ConfessionComment;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class CommentPaginationTest extends TestCase
{
    use RefreshDatabase;

    public function test_comments_use_bounded_html_pages_and_recheck_visibility(): void
    {
        config(['lavbe.pagination.comments' => 2]);
        $story = Confession::factory()->create(['public_id' => (string) Str::uuid()]);
        $comments = [];
        for ($i = 0; $i < 5; $i++) {
            $comments[] = $this->approvedComment($story, null, 'Synthetic comment '.$i);
        }
        $path = '/az/confession/'.$story->public_id;
        $first = $this->get($path)->assertOk()->assertSee('Synthetic comment 0')->assertSee('Synthetic comment 1')->assertDontSee('Synthetic comment 2');
        $first->assertSee('comments_page=2#comments-heading', false);
        $this->get($path.'?utm_source=sample&thread=invalid')->assertOk()
            ->assertSee('href="http://localhost'.$path.'?comments_page=2#comments-heading"', false);
        $this->assertStringContainsString('no-store', $first->headers->get('Cache-Control'));
        $this->get($path.'?comments_page=2')->assertOk()->assertSee('Synthetic comment 2')->assertSee('Synthetic comment 3')->assertDontSee('Synthetic comment 4');
        $target = $comments[2];
        $action = $path.'/comments/'.$target->public_id.'/reaction?comments_page=2';
        $this->get($path.'?comments_page=2')->assertSee('action="http://localhost'.$action.'"', false);
        $this->post($action.'&unrelated=ignored', ['action' => 'react', 'idempotency_key' => str_repeat('c', 32)])
            ->assertRedirect($path.'?comments_page=2#comment-'.$target->public_id);
        $this->assertSame(1, $target->fresh()->reaction_count);
        $comments[2]->update(['status' => 'hidden']);
        $this->get($path.'?comments_page=2')->assertOk()->assertDontSee('Synthetic comment 2')->assertSee('Synthetic comment 4');
        $story->update(['status' => 'hidden']);
        $this->get($path.'?comments_page=2')->assertNotFound();
    }

    public function test_reply_reaction_keeps_the_open_thread_and_reply_page(): void
    {
        config(['lavbe.pagination.comment_replies' => 1]);
        $story = Confession::factory()->create();
        $thread = $this->approvedComment($story, null, 'Synthetic thread');
        $this->approvedComment($story, $thread->id, 'Synthetic earlier reply');
        $target = $this->approvedComment($story, $thread->id, 'Synthetic second reply');
        $path = '/az/confession/'.$story->public_id;
        $context = '?reply_page=2&thread='.$thread->public_id;
        $action = $path.'/comments/'.$target->public_id.'/reaction'.$context;

        $this->get($path.$context)->assertOk()->assertSee('Synthetic second reply')
            ->assertSee('action="http://localhost'.str_replace('&', '&amp;', $action).'"', false);
        $this->post($action, ['action' => 'react', 'idempotency_key' => str_repeat('a', 32)])
            ->assertRedirect($path.$context.'#comment-'.$target->public_id);
        $this->assertSame(1, $target->fresh()->reaction_count);
    }

    private function approvedComment(Confession $story, ?int $parent, string $body): ConfessionComment
    {
        $comment = $story->comments()->create([
            'public_id' => (string) Str::uuid(), 'status' => 'public', 'author_alias' => 'Lavbe #AABBCCDD',
            'body' => $body, 'published_at' => now(), 'parent_comment_id' => $parent,
        ]);
        $revision = $comment->revisions()->create(['revision' => 1, 'body' => $body, 'status' => 'approved']);
        $comment->update(['public_revision_id' => $revision->id]);

        return $comment;
    }
}
