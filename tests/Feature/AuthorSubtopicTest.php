<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\User;
use App\Support\Lavbe\SubtopicIndex;
use App\Support\Lavbe\Subtopics;
use App\Support\Moderation\ModerationRetention;
use App\Support\Moderation\ModerationService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use LogicException;
use Tests\TestCase;

final class AuthorSubtopicTest extends TestCase
{
    use RefreshDatabase;

    public function test_guest_can_omit_a_parent_and_the_choice_stays_private_until_approval(): void
    {
        Http::preventStrayRequests();
        $payload = ['category_key' => '', 'status' => 'public', 'method' => 'manual', 'origin' => 'staff'] + $this->payload();
        $this->post('/az/write', $payload)->assertCreated();
        $this->post('/az/write', ['category_key' => 'family'] + $payload)->assertOk()->assertViewIs('confessions.duplicate');
        $this->post('/az/write', ['subtopic_key' => 'mother'] + $payload)->assertConflict();
        $this->post('/az/write', ['category_key' => 'family', 'subtopic_key' => ''] + $payload)->assertConflict();
        $story = Confession::query()->sole();
        $this->assertSame('guest', $story->origin);
        $this->assertSame('unpublished', $story->status);
        $this->assertNull($story->public_revision_id);
        $this->assertDatabaseHas('confession_revisions', [
            'confession_id' => $story->id, 'status' => 'pending', 'category_key' => 'family', 'subtopic_key' => 'siblings',
        ]);
        $this->artisan('lavbe:subtopics --apply')->assertSuccessful();
        $this->assertDatabaseCount('confession_subtopics', 0);
        $this->assertDatabaseCount('moderation_outbox', 0);
        $this->decide($this->staff(), $story);
        $this->assertSame('public', $story->status);
        $this->assertChoice($story);
        $this->assertFalse(app(SubtopicIndex::class)->suggest($story->id, $story->public_revision_id, 'father'));
        DB::table('confession_subtopics')->where('confession_id', $story->id)->delete();
        $this->assertFalse(app(SubtopicIndex::class)->suggest($story->id, $story->public_revision_id, 'father'));
        $this->artisan('lavbe:subtopics --apply')->assertSuccessful();
        $this->assertChoice($story);
        Http::assertNothingSent();
    }

    public function test_only_valid_pairs_are_prefilled_and_validation_preserves_a_valid_selection(): void
    {
        $this->get('/az/write?category=family&subtopic=siblings')->assertOk()
            ->assertViewHas('initialCategory', 'family')->assertViewHas('initialSubtopic', 'siblings');
        $this->get('/az/write?subtopic=siblings')->assertOk()
            ->assertViewHas('initialCategory', 'family')->assertViewHas('initialSubtopic', 'siblings');
        foreach (['salary', 'missing', ['siblings']] as $key) {
            $url = '/az/write?'.http_build_query(['category' => 'family', 'subtopic' => $key]);
            $this->get($url)->assertOk()->assertViewHas('initialCategory', 'family')->assertViewHas('initialSubtopic', fn ($value) => $value === null);
            $this->post('/az/write', ['subtopic_key' => $key] + $this->payload())->assertRedirect('/az/write')
                ->assertSessionHasErrors(['subtopic_key' => trans('topics.invalid', [], 'az')])
                ->assertSessionHasInput('_focus_field', 'subtopic_key');
        }
        $this->post('/az/write', ['title' => '', 'category_key' => ''] + $this->payload())
            ->assertRedirect('/az/write')->assertSessionHasErrors('title')
            ->assertSessionHasInput('category_key', 'family')->assertSessionHasInput('subtopic_key', 'siblings');
        $this->post('/az/write', ['category_key' => ['family']] + $this->payload())->assertSessionHasErrors('category_key');
        $this->post('/az/write', ['category_key' => '', 'subtopic_key' => 'unknown'] + $this->payload())->assertSessionHasErrors('subtopic_key');
        $this->assertDatabaseCount('confessions', 0);
    }

    public function test_empty_choice_is_identical_to_legacy_payload_and_falls_back_to_local_classification(): void
    {
        $payload = $this->payload();
        unset($payload['subtopic_key']);
        $this->post('/az/write', $payload)->assertCreated();
        $this->post('/az/write', ['subtopic_key' => ''] + $payload)->assertOk()->assertViewIs('confessions.duplicate');
        $story = Confession::query()->sole();
        $this->decide($this->staff(), $story);
        $this->assertNull($story->publicRevision->subtopic_key);
        $this->assertChoice($story, 'local', 'mother');
    }

    public function test_staff_choice_is_published_in_scope_and_moderator_override_wins_even_when_excluded(): void
    {
        $actor = $this->staff();
        $this->login($actor);
        $payload = $this->payload();
        $this->post('/az/moderation/write', ['content_locale' => 'tr'] + $payload)->assertNotFound();
        $this->post('/az/moderation/write', ['subtopic_key' => 'salary'] + $payload)->assertSessionHasErrors('subtopic_key');
        $this->post('/az/moderation/write', ['category_key' => '', 'subtopic_key' => ''] + $payload)->assertSessionHasErrors('category_key');
        $this->post('/az/moderation/write', $payload)->assertCreated();
        $story = Confession::query()->public()->sole();
        $this->assertSame('staff', $story->origin);
        $this->assertChoice($story);
        foreach (['father' => 'father', 'none' => null, 'auto' => 'siblings'] as $selection => $expected) {
            $this->post('/az/moderation/confessions/'.$story->id.'/subtopic', [
                'revision_id' => $story->public_revision_id, 'selection' => $selection,
                'previous' => app(Subtopics::class)->assignment($story)['token'],
            ])->assertRedirect()->assertSessionHasNoErrors();
            $this->artisan('lavbe:subtopics --apply')->assertSuccessful();
            $this->assertChoice($story, $selection === 'auto' ? 'author' : 'manual', $expected);
            $this->assertSame('siblings', $story->publicRevision->fresh()->subtopic_key);
            $this->decide($actor, $story, 'hide');
            $this->assertDatabaseCount('confession_subtopics', 0);
            $this->decide($actor, $story, 'restore');
            $this->assertChoice($story, $selection === 'auto' ? 'author' : 'manual', $expected);
        }
    }

    public function test_scheduled_choice_remains_encrypted_and_is_applied_once_at_publication(): void
    {
        $this->login($this->staff(true));
        $url = '/az/moderation/calendar';
        $payload = ['publish_at' => now()->addMinutes(10)->format('Y-m-d\TH:i'), 'category_key' => ''] + $this->payload();
        $this->post($url, ['category_key' => 'money'] + $payload)->assertSessionHasErrors('subtopic_key');
        $this->post($url, $payload)->assertRedirect($url)->assertSessionHasNoErrors();
        $this->post($url, $payload)->assertRedirect($url);
        $this->post($url, ['subtopic_key' => 'mother'] + $payload)->assertConflict();
        $entry = DB::table('editorial_calendar')->sole();
        $this->assertSame('family', $entry->category_key);
        $this->assertStringNotContainsString('siblings', $entry->ciphertext);
        $this->assertDatabaseCount('confessions', 0);
        $this->assertDatabaseCount('confession_subtopics', 0);
        $this->travel(11)->minutes();
        $this->artisan('lavbe:publish-scheduled')->assertSuccessful();
        $this->artisan('lavbe:publish-scheduled')->assertSuccessful();
        $story = Confession::query()->public()->sole();
        $this->assertChoice($story);
        $this->assertDatabaseHas('editorial_calendar', ['status' => 'published', 'confession_id' => $story->id, 'ciphertext' => null]);
    }

    public function test_edits_and_republication_retain_the_choice_but_never_skip_approval_or_visibility_rules(): void
    {
        $response = $this->post('/az/write', $this->payload() + ['remember_device' => 1])->assertCreated();
        $this->withCookie('lavbe_device', $response->getCookie('lavbe_device')->getValue());
        $actor = $this->staff(true);
        $story = Confession::query()->sole();
        $url = '/az/my/'.$story->public_id;
        $this->decide($actor, $story);
        $this->post($url.'/revision', ['title' => 'Yeni başlıq', 'body' => 'Yeni sınaq mətni.', 'expected_lock_version' => $story->lock_version,
            'subtopic_key' => 'salary', 'category_key' => 'money', 'status' => 'approved'])->assertRedirect()->assertSessionHasNoErrors();
        $this->assertChoice($story);
        $this->assertDatabaseHas('confession_revisions', ['revision' => 2, 'category_key' => 'family', 'subtopic_key' => 'siblings', 'status' => 'pending']);
        $this->decide($actor, $story);
        $this->assertChoice($story);
        $this->decide($actor, $story, 'hide');
        $this->assertDatabaseCount('confession_subtopics', 0);
        $this->decide($actor, $story, 'restore');
        $this->assertChoice($story);
        foreach (['withdraw', 'republish'] as $action) {
            $this->post($url.'/'.$action, ['confirm_'.$action => 1, 'expected_lock_version' => $story->lock_version,
                'idempotency_key' => bin2hex(random_bytes(16))])->assertRedirect()->assertSessionHasNoErrors();
            $this->assertSame('withdrawn', $story->refresh()->status);
            $this->assertDatabaseCount('confession_subtopics', 0);
        }
        $this->assertDatabaseHas('confession_revisions', ['revision' => 3, 'subtopic_key' => 'siblings', 'status' => 'pending']);
        $this->decide($actor, $story);
        $this->assertChoice($story);
        $this->decide($actor, $story, 'terminal_delete');
        $this->assertDatabaseCount('confession_subtopics', 0);
        $this->assertDatabaseCount('confession_revisions', 0);
    }

    public function test_moderator_category_correction_does_not_copy_the_old_choice_and_rejected_choices_are_pruned(): void
    {
        $actor = $this->staff();
        $this->post('/az/write', $this->payload())->assertCreated();
        $story = Confession::query()->sole();
        $this->decide($actor, $story, category: 'work');
        $this->assertDatabaseHas('confession_revisions', ['revision' => 1, 'status' => 'cancelled', 'subtopic_key' => 'siblings']);
        $this->assertDatabaseHas('confession_revisions', ['revision' => 2, 'status' => 'approved', 'category_key' => 'work', 'subtopic_key' => null]);
        $this->assertDatabaseHas('confession_subtopics', ['confession_id' => $story->id, 'category_key' => 'work', 'method' => 'local', 'subtopic_key' => null]);

        $this->post('/az/write', $this->payload())->assertCreated();
        $rejected = Confession::where('status', 'unpublished')->sole();
        $this->decide($actor, $rejected, 'reject');
        config(['retention.rejected_days' => 1]);
        $this->travel(2)->days();
        app(ModerationRetention::class)->run(true);
        $this->assertNull($rejected->revisions()->sole()->subtopic_key);
    }

    public function test_author_selection_is_immutable_within_a_revision(): void
    {
        $this->post('/az/write', $this->payload())->assertCreated();
        $this->expectException(LogicException::class);
        Confession::query()->sole()->revisions()->sole()->update(['subtopic_key' => 'father']);
    }

    private function payload(): array
    {
        return [
            'idempotency_key' => Str::random(43), 'title' => 'Sınaq mətni', 'body' => 'Anamın ad gününü qeyd etdik.',
            'category_key' => 'family', 'subtopic_key' => 'siblings', 'age_confirmed' => '1',
        ];
    }

    private function staff(bool $admin = false): User
    {
        $user = User::factory()->create();
        ModeratorGrant::query()->create(['user_id' => $user->id, 'role' => $admin ? 'admin' : 'moderator',
            'locale' => $admin ? '*' : 'az', 'reason' => 'Synthetic topic check']);

        return $user;
    }

    private function login(User $user): void
    {
        ModeratorMfa::query()->create(['user_id' => $user->id, 'confirmed_at' => now()]);
        $this->actingAs($user)->withSession(['moderator.mfa_user_id' => $user->id, 'moderator.mfa_verified_at' => time()]);
    }

    private function decide(User $actor, Confession $story, string $decision = 'approve', ?string $category = null): void
    {
        $story->refresh();
        $reason = match ($decision) {
            'approve', 'restore' => 'acceptable', 'terminal_delete' => 'legal', default => 'privacy',
        };
        app(ModerationService::class)->decide(
            $actor, $story->id, $story->revisions()->orderByDesc('revision')->firstOrFail()->id,
            $story->lock_version, $decision, $reason, null, null, bin2hex(random_bytes(16)), $decision === 'restore',
            (string) Str::uuid(), categoryKey: $category, terminalDeleteConfirmed: $decision === 'terminal_delete'
        );
        $story->refresh();
    }

    private function assertChoice(Confession $story, string $method = 'author', ?string $key = 'siblings'): void
    {
        $this->assertDatabaseHas('confession_subtopics', [
            'confession_id' => $story->id, 'revision_id' => $story->public_revision_id,
            'method' => $method, 'category_key' => 'family', 'subtopic_key' => $key,
        ]);
    }
}
