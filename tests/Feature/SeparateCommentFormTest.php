<?php

namespace Tests\Feature;

use App\Models\Confession;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\TestWith;
use Tests\TestCase;

class SeparateCommentFormTest extends TestCase
{
    use RefreshDatabase;

    public function test_story_has_inline_comment_composer_and_keeps_private_form_fallback(): void
    {
        $story = Confession::factory()->create(['public_id' => (string) Str::uuid()]);
        $detail = '/az/confession/'.$story->public_id;
        $form = $detail.'/comment';
        config(['lavbe.limits.comment_body' => 853]);
        $this->get($detail)->assertOk()
            ->assertSee('id="comment-body-new" name="body" data-codepoint-limit="853"', false)
            ->assertDontSee('id="comment-body"', false);
        $response = $this->get($form)->assertOk()->assertSee('id="comment-body" name="body" data-codepoint-limit="853"', false)
            ->assertSee('name="idempotency_key"', false);
        $this->assertStringContainsString('no-store', $response->headers->get('Cache-Control'));
        $this->assertSame('noindex, nofollow, noarchive', $response->headers->get('X-Robots-Tag'));
        $story->update(['reviews_open' => false]);
        $this->get($detail)->assertOk()->assertDontSee('class="comment-age-notice"', false);
        $this->get($form)->assertOk()->assertDontSee('id="comment-body"', false)
            ->assertDontSee('class="comment-age-notice"', false);
        $story->update(['status' => 'hidden']);
        $this->get($form)->assertNotFound();
    }

    #[TestWith(['inline', 'comment-body-new'])]
    #[TestWith(['standalone', 'comment-body'])]
    public function test_invalid_text_has_both_error_and_age_descriptions(string $scope, string $id): void
    {
        $story = Confession::factory()->create();
        $path = '/az/confession/'.$story->public_id;
        $page = $scope === 'inline' ? $path : $path.'/comment';
        $this->from($page)->post($path.'/comments', [
            'comment_scope' => $scope,
            'body' => '',
            'idempotency_key' => str_repeat('f', 32),
        ])->assertRedirect($page)->assertSessionHasErrors('body');
        $this->get($page)->assertOk()->assertSee('aria-describedby="'.$id.'-description '.$id.'-age"', false)
            ->assertSee('id="'.$id.'-description"', false)
            ->assertSee('id="'.$id.'-age"', false)
            ->assertSee(trans('participation.comment_age_notice', [], 'az'));
    }
}
