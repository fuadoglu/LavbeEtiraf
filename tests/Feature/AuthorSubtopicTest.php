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
        $this->withCookie(config('session.cookie'), session()->getId());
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
        $this->withCookie(config('session.cookie'), session()->getId());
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
        $calendar = $this->get($url)->assertOk()->assertDontSee($payload['body'])
            ->assertSee('· '.app(Subtopics::class)->label('family', 'siblings', 'az'));
        $this->assertSame('siblings', $calendar->viewData('calendar')->first()->subtopic_key);
        $this->assertFalse(isset($calendar->viewData('calendar')->first()->ciphertext));
        $this->assertDatabaseCount('confessions', 0);
        $this->assertDatabaseCount('confession_subtopics', 0);
        $this->travel(11)->minutes();
        $this->artisan('lavbe:publish-scheduled')->assertSuccessful();
        $this->artisan('lavbe:publish-scheduled')->assertSuccessful();
        $story = Confession::query()->public()->sole();
        $this->assertChoice($story);
        $this->assertDatabaseHas('editorial_calendar', ['status' => 'published', 'confession_id' => $story->id, 'ciphertext' => null]);
    }

    public function test_staff_queue_filters_the_reviewed_revision_and_keeps_the_selection_on_return(): void
    {
        config(['lavbe.pagination.moderation' => 2]);
        foreach (['siblings', 'mother', 'siblings', 'siblings'] as $number => $key) {
            $this->post('/az/write', ['title' => "Synthetic choice $number", 'subtopic_key' => $key] + $this->payload())->assertCreated();
        }
        $this->login($this->staff());
        $queue = '/az/moderation';
        $this->get($queue.'?topic=money&subtopic=siblings')->assertNotFound();
        $this->get($queue.'?subtopic=undefined')->assertNotFound();
        $this->get($queue.'?subtopic[]=siblings')->assertNotFound();
        $filters = ['q' => 'Synthetic choice', 'subtopic' => 'siblings'];
        $page = $this->post($queue.'/search', $filters)->assertOk()->assertHeaderContains('Cache-Control', 'no-store')
            ->assertViewHas('topic', 'family')->assertViewHas('subtopic', 'siblings')
            ->assertSee('name="subtopic" value="siblings"', false)
            ->assertSee('Synthetic choice 0')->assertSee('Synthetic choice 2')->assertDontSee('Synthetic choice 1');
        $this->assertSame(3, $page->viewData('items')->total());
        $back = ['position' => '1'] + $page->viewData('context');
        $this->assertArrayNotHasKey('q', $back);
        $this->assertSame('siblings', $back['subtopic']);
        $this->withCookie(config('session.cookie'), session()->getId());
        $id = $page->viewData('items')->first()->id;
        $this->get($queue.'/confessions/'.$id.'?'.http_build_query(['back' => $back]))->assertOk()
            ->assertSee('subtopic=siblings')->assertSee('Synthetic choice 2')->assertDontSee('Synthetic choice 1');
        $this->post($queue.'/search', ['queue_page' => '2', 'topic' => 'family'] + $filters)->assertOk()
            ->assertSee('Synthetic choice 3')->assertDontSee('Synthetic choice 1');
    }

    public function test_staff_can_correct_during_approval_without_overwriting_the_author_or_replaying_a_different_choice(): void
    {
        $payload = $this->payload();
        $this->post('/az/write', $payload)->assertCreated();
        $story = Confession::query()->sole();
        $this->login($actor = $this->staff());
        $url = '/az/moderation/confessions/'.$story->id;
        $this->get($url)->assertOk()->assertSee('name="subtopic_key"', false)->assertSee('value="siblings" selected', false);
        $decision = ['revision_id' => $story->revisions()->sole()->id, 'expected_lock_version' => $story->lock_version,
            'decision' => 'approve', 'reason_code' => 'acceptable', 'category_key' => 'family', 'idempotency_key' => bin2hex(random_bytes(16))];
        $this->from($url)->post($url.'/decision', ['subtopic_key' => 'salary'] + $decision)->assertSessionHasErrors('subtopic_key');
        $this->assertDatabaseCount('moderation_audits', 0);
        $this->assertDatabaseCount('confession_subtopics', 0);
        $this->assertSame('unpublished', $story->refresh()->status);
        foreach (range(1, 2) as $attempt) {
            $this->post($url.'/decision', ['subtopic_key' => 'father'] + $decision)->assertRedirect()->assertSessionHasNoErrors();
        }
        $this->post($url.'/decision', ['subtopic_key' => 'none'] + $decision)->assertConflict();
        $this->assertChoice($story->refresh(), 'manual', 'father');
        $this->assertSame('siblings', $story->publicRevision->subtopic_key);
        $this->assertDatabaseCount('moderation_audits', 2);
        $this->assertDatabaseHas('moderation_audits', ['decision' => 'set_subtopic', 'actor_user_id' => $actor->id,
            'revision_id' => $story->public_revision_id, 'new_state' => 'father']);
        $queue = '/az/moderation?state=public&topic=family&subtopic=';
        $this->get($queue.'father')->assertOk()->assertSee($payload['title']);
        $this->get($queue.'siblings')->assertOk()->assertDontSee($payload['title']);
        $this->decide($actor, $story, 'hide');
        $this->decide($actor, $story, 'restore');
        $this->assertChoice($story, 'manual', 'father');
        $story->revisions()->create(['revision' => 2, 'category_key' => 'family', 'subtopic_key' => 'mother',
            'status' => 'pending', 'body' => 'Synthetic change', 'title' => 'Edited draft']);
        $this->get('/az/moderation?subtopic=mother')->assertOk()->assertSee('Edited draft');
        $this->get('/az/moderation?subtopic=father')->assertOk()->assertDontSee('Edited draft');
        $this->get($queue.'father')->assertOk()->assertSee($payload['title'])->assertDontSee('Edited draft');
    }

    public function test_approval_defaults_to_author_choice_and_only_an_explicit_exclusion_clears_it(): void
    {
        foreach (['siblings', 'none'] as $key) {
            $this->post('/az/write', ['title' => 'Synthetic '.$key] + $this->payload())->assertCreated();
        }
        $this->login($this->staff());
        foreach (['siblings', 'none'] as $key) {
            $story = Confession::whereHas('revisions', fn ($query) => $query->where('title', 'Synthetic '.$key))->sole();
            $this->post('/az/moderation/confessions/'.$story->id.'/decision', [
                'revision_id' => $story->revisions()->sole()->id, 'expected_lock_version' => $story->lock_version,
                'decision' => 'approve', 'reason_code' => 'acceptable', 'idempotency_key' => bin2hex(random_bytes(16)),
                'category_key' => 'family', 'subtopic_key' => $key,
            ])->assertRedirect()->assertSessionHasNoErrors();
            $this->assertChoice($story->refresh(), $key === 'none' ? 'manual' : 'author', $key === 'none' ? null : $key);
            $this->assertSame('siblings', $story->publicRevision->subtopic_key);
        }
        $this->assertSame(1, DB::table('moderation_audits')->where('decision', 'set_subtopic')->count());
    }

    public function test_correction_belongs_to_the_new_category_and_cannot_be_smuggled_into_a_rejection(): void
    {
        foreach (['approve', 'reject'] as $decision) {
            $this->post('/az/write', ['title' => 'Synthetic '.$decision] + $this->payload())->assertCreated();
        }
        $this->login($this->staff());
        foreach (['approve', 'reject'] as $decision) {
            $story = Confession::whereHas('revisions', fn ($query) => $query->where('title', 'Synthetic '.$decision))->sole();
            $this->post('/az/moderation/confessions/'.$story->id.'/decision', [
                'revision_id' => $story->revisions()->sole()->id, 'expected_lock_version' => $story->lock_version,
                'decision' => $decision, 'reason_code' => $decision === 'approve' ? 'acceptable' : 'privacy',
                'author_message' => 'Synthetic feedback', 'idempotency_key' => bin2hex(random_bytes(16)),
                'category_key' => 'money', 'subtopic_key' => 'debt',
            ])->assertRedirect()->assertSessionHasNoErrors();
            $this->assertDatabaseHas('confession_revisions', ['confession_id' => $story->id, 'revision' => 1,
                'status' => $decision === 'approve' ? 'cancelled' : 'rejected', 'category_key' => 'family', 'subtopic_key' => 'siblings']);
            if ($decision === 'approve') {
                $this->assertDatabaseHas('confession_subtopics', ['confession_id' => $story->id,
                    'revision_id' => $story->refresh()->public_revision_id, 'method' => 'manual', 'category_key' => 'money', 'subtopic_key' => 'debt']);
            } else {
                $this->assertDatabaseMissing('confession_subtopics', ['confession_id' => $story->id]);
                $this->assertDatabaseMissing('moderation_audits', ['target_key' => (string) $story->id, 'decision' => 'set_subtopic']);
            }
        }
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
