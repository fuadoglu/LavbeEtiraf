<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ConfessionCommentRevision;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Log;
use PDOException;
use Tests\TestCase;

class DatabaseErrorPrivacyTest extends TestCase
{
    use RefreshDatabase;

    public function test_failed_comment_write_reports_only_safe_metadata(): void
    {
        config(['app.debug' => false]);
        Log::shouldReceive('error')->once()->with('A database operation failed.', ['sqlstate' => '23000']);
        $story = Confession::factory()->create();
        $dispatcher = ConfessionCommentRevision::getEventDispatcher();
        ConfessionCommentRevision::setEventDispatcher(clone $dispatcher);
        ConfessionCommentRevision::creating(function (ConfessionCommentRevision $revision): void {
            $cause = new PDOException('Synthetic database failure');
            $cause->errorInfo = ['23000', 1, 'Synthetic database failure'];
            throw new QueryException('testing', 'insert into confession_comment_revisions (body) values (?)', [$revision->body], $cause);
        });

        try {
            $this->post('/az/confession/'.$story->public_id.'/comments', [
                'body' => 'Synthetic private comment',
                'idempotency_key' => bin2hex(random_bytes(16)),
            ])->assertStatus(500)->assertDontSee('Synthetic private comment');
            $this->assertDatabaseCount('confession_comments', 0);
        } finally {
            ConfessionCommentRevision::setEventDispatcher($dispatcher);
        }
    }
}
