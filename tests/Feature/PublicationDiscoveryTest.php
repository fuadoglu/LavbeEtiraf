<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ConfessionContinuation;
use App\Models\ModeratorGrant;
use App\Models\User;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Moderation\ModerationService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\TestCase;

final class PublicationDiscoveryTest extends TestCase
{
    use RefreshDatabase;

    public function test_publication_visibility_is_consistent_in_every_locale(): void
    {
        Http::preventStrayRequests();
        $this->freezeSecond();
        $admin = User::factory()->create();
        ModeratorGrant::create(['user_id' => $admin->id, 'role' => 'admin', 'locale' => '*', 'is_active' => true, 'reason' => 'synthetic']);
        $moderator = app(ModerationService::class);
        foreach (app(LocaleRegistry::class)->all() as ['code' => $code,'segment' => $segment]) {
            $story = Confession::factory()->create(['locale' => $code, 'status' => 'unpublished', 'published_at' => null])->refresh();
            $revision = fn (int $number, string $body) => $story->revisions()->create([
                'revision' => $number, 'category_key' => 'family', 'status' => 'pending', 'title' => 'Synthetic <&> 例 😊', 'body' => $body,
            ]);
            $initial = $revision(1, 'Synthetic first text – İstanbul.');
            $decide = function (int $revisionId, string $decision) use ($story, $moderator, $admin): void {
                $reason = match ($decision) {
                    'terminal_delete' => 'legal','hide' => 'privacy',default => 'acceptable'
                };
                $moderator->decide($admin, $story->id, $revisionId, $story->refresh()->lock_version, $decision, $reason, null, null,
                    (string) Str::uuid(), true, (string) Str::uuid(), terminalDeleteConfirmed: true);
            };
            $path = '/'.$segment.'/confession/'.$story->public_id;
            $events = [];
            $check = function (int $status, ?string $event = null) use (&$events, $segment, $story, $path) {
                if ($event !== null) {
                    $events[] = $event;
                }
                $this->assertSame($events, DB::table('moderation_outbox')->where('target_public_id', $story->public_id)
                    ->orderBy('id')->pluck('event_type')->all());
                $index = $this->get('/sitemap.xml')->assertOk()->streamedContent();
                $xml = $this->get('/'.$segment.'/sitemap-1.xml')->assertOk()->streamedContent();
                $this->assertSame($status === 200, str_contains($index, '/sitemap-'.$segment.'-1.xml'));
                $this->assertSame($status === 200 ? 1 : 0, substr_count($xml, '<loc>http://localhost'.$path.'</loc>'));
                $feed = $this->get('/'.$segment)->assertOk()->getContent();
                $this->assertSame($status === 200, str_contains($feed, $path));
                $html = $this->get($path)->assertStatus($status);
                if ($status === 200) {
                    $this->assertStringContainsString('no-store', $html->headers->get('Cache-Control'));
                    $html->assertSee('rel="canonical" href="http://localhost'.$path.'"', false)
                        ->assertSee('application/ld+json', false)->assertDontSee('hreflang=', false);
                    $this->assertSame(1, substr_count($html->getContent(), '<h1'));
                    $this->assertStringContainsString('<lastmod>'.$story->refresh()->public_updated_at->toAtomString().'</lastmod>', $xml);
                } else {
                    $html->assertDontSee('Synthetic first text')->assertDontSee('Edited & approved')->assertDontSee('application/ld+json', false);
                }

                return $html;
            };
            $check(404);
            $decide($initial->id, 'approve');
            $check(200, 'publish')->assertSee($initial->body);
            $this->travel(1)->minute();
            $edit = $revision(2, 'Edited & approved 物語.');
            $check(200)->assertSee($initial->body)->assertDontSee($edit->body);
            $decide($edit->id, 'approve');
            $check(200, 'publish')->assertSee($edit->body)->assertDontSee($initial->body);
            $this->travel(1)->minute();
            $next = ConfessionContinuation::create(['public_id' => (string) Str::uuid(), 'confession_id' => $story->id, 'body' => ''])->refresh();
            $continuation = $next->revisions()->create(['revision' => 1, 'status' => 'pending', 'body' => 'Synthetic follow-up.']);
            $check(200)->assertDontSee($continuation->body);
            $moderator->decideParticipation($admin, 'continuation', $next->id, $continuation->id, $next->lock_version,
                $story->refresh()->lock_version, 'approve', 'acceptable', (string) Str::uuid(), (string) Str::uuid());
            $check(200, 'update_continuation')->assertSee($continuation->body);
            $decide($edit->id, 'hide');
            $check(404, 'hide');
            $decide($edit->id, 'restore');
            $check(200, 'restore');
            $token = Str::random(43);
            $story->ownership()->create(['owner_token_hash' => hash_hmac('sha256', $token, config('app.key')), 'recovery_token_hash' => hash('sha256', Str::random(32))]);
            $this->withCookie('lavbe_owner_'.$story->public_id, $token)->post('/'.$segment.'/my/'.$story->public_id.'/withdraw', [
                'idempotency_key' => bin2hex(random_bytes(config('lavbe.limits.idempotency_key') / 2)),
                'expected_lock_version' => $story->refresh()->lock_version, 'confirm_withdraw' => '1',
            ])->assertRedirect();
            $check(404, 'withdraw');
            $decide($edit->id, 'terminal_delete');
            $check(410, 'terminal_delete');
            $this->travel(1)->minute();
        }
        Http::assertNothingSent();
    }
}
