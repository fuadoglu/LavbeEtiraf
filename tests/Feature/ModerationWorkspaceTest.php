<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ModerationAppeal;
use App\Models\ModerationAudit;
use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\ReportGroup;
use App\Models\User;
use App\Support\Automation\Engine;
use Dom\HTMLDocument;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class ModerationWorkspaceTest extends TestCase
{
    use RefreshDatabase;

    public function test_published_list_matches_live_revisions_in_granted_languages_in_feed_order(): void
    {
        $published = now()->subDay()->startOfMinute();
        $story = Confession::factory()->create(['title' => 'Synthetic public version', 'published_at' => $published]);
        $story->revisions()->create(['revision' => 2, 'status' => 'pending', 'title' => 'Synthetic pending edit', 'body' => 'Synthetic draft']);
        $older = Confession::factory()->create(['title' => 'Synthetic older publication', 'published_at' => $published->copy()->subDay()]);
        $tie = Confession::factory()->create(['title' => 'Synthetic simultaneous publication', 'published_at' => $published]);
        $other = Confession::factory()->create(['locale' => 'pt-BR', 'title' => 'Synthetic other language']);
        Confession::factory()->create(['published_at' => now()->addDay()]);
        Confession::factory()->create(['deleted_at' => now()]);
        Confession::factory()->create()->update(['status' => 'hidden']);
        Confession::factory()->create()->update(['status' => 'withdrawn']);
        Confession::factory()->create()->publicRevision()->update(['status' => 'pending']);
        Confession::factory()->create()->update(['public_revision_id' => $other->public_revision_id]);

        $this->accessAs($this->staff('az'));
        $path = '/az/moderation?state=public';
        $page = $this->get($path)->assertOk()->assertDontSee('Synthetic pending edit')->assertDontSee('Synthetic other language')
            ->assertSee('datetime="'.$published->toAtomString().'"', false)->assertSee('/az/confession/'.$story->public_id, false)
            ->assertSee('revision_id='.$story->public_revision_id.'&amp;', false);
        $this->assertSame([$tie->id, $story->id, $older->id], $page->viewData('items')->pluck('id')->all());
        $this->get($path.'&language=pt-BR')->assertNotFound();
        $this->get($path.'&q=private')->assertNotFound();
        $this->get('/az/moderation')->assertOk()->assertSee('Synthetic pending edit')->assertDontSee('Synthetic public version');

        $this->accessAs($this->staff('*'));
        $this->get($path.'&language=pt-BR')->assertOk()->assertSee('/pt-br/confession/'.$other->public_id, false)
            ->assertSee('Synthetic other language')->assertDontSee('Synthetic public version');
    }

    public function test_published_private_search_preserves_page_filters_and_active_menu_on_return(): void
    {
        config(['lavbe.pagination.moderation' => 1]);
        $actor = $this->staff('az');
        $this->accessAs($actor);
        $selected = Confession::factory()->create(['title' => 'Synthetic matched older', 'published_at' => now()->subDay()]);
        Confession::factory()->create(['title' => 'Synthetic matched recent']);
        Confession::factory()->create(['title' => 'Synthetic unrelated']);
        Confession::factory()->create(['title' => 'Synthetic matched other topic', 'category_key' => 'work']);
        Confession::factory()->create(['title' => 'Synthetic matched assigned'])->forceFill(['staff_assignee_id' => $actor->id])->save();

        $filters = ['state' => 'public', 'language' => 'az', 'topic' => 'family', 'assignment' => 'unassigned', 'queue_page' => '2'];
        $result = $this->post('/az/moderation/search', $filters + ['q' => 'matched'])->assertOk()
            ->assertSee($selected->title)->assertDontSee('Synthetic matched recent');
        $this->assertSame(2, $result->viewData('items')->total());
        $this->withCookie(config('session.cookie'), session()->getId());
        $document = HTMLDocument::createFromString($result->getContent(), LIBXML_NOERROR, 'UTF-8');
        $menu = '.moderation-navigation a[aria-current="page"]';
        $publishedUrl = route('moderation.queue', ['locale' => 'az', 'state' => 'public']);
        $this->assertSame($publishedUrl, $document->querySelector($menu)->getAttribute('href'));
        $form = $document->querySelector('.pagination form[method="post"]');
        foreach (['queue_page' => '1', 'q' => 'matched'] + $filters as $name => $value) {
            $this->assertSame($value, $form->querySelector('input[name="'.$name.'"]')->getAttribute('value'));
        }
        $detailUrl = $document->querySelector('.moderation-open')->getAttribute('href');
        $this->assertStringNotContainsString('matched', $detailUrl);
        $detail = $this->get($detailUrl)->assertOk();
        $document = HTMLDocument::createFromString($detail->getContent(), LIBXML_NOERROR, 'UTF-8');
        $this->assertSame($publishedUrl, $document->querySelector($menu)->getAttribute('href'));
        $back = $document->querySelector('.moderation-back')->getAttribute('href');
        $this->assertStringContainsString('lookup=', $back);
        $this->assertStringNotContainsString('matched', $back);
        $this->assertStringEndsWith('#row-1', $back);
        $returned = $this->get($back)->assertOk()->assertSee($selected->title)->assertSee('data-queue-focus', false);
        $this->assertEquals($filters, array_intersect_key($returned->viewData('context'), $filters));
    }

    public function test_workspace_counts_only_permitted_work_and_keeps_search_private(): void
    {
        $actor = $this->staff('az');
        $pending = $this->pending('az', 'Synthetic local review');
        $this->pending('en', 'Synthetic other review');
        $this->report($pending);
        $this->report(Confession::factory()->create(['locale' => 'en']));
        $this->accessAs($actor);
        $page = $this->get('/az/moderation')->assertOk()
            ->assertHeader('X-Robots-Tag', 'noindex, nofollow, noarchive')
            ->assertHeaderContains('Cache-Control', 'no-store')
            ->assertSee('Synthetic local review')->assertDontSee('Synthetic other review')
            ->assertDontSee('class="primary-nav"', false)
            ->assertDontSee('class="site-footer"', false);
        $this->assertSame(1, substr_count($page->getContent(), 'class="moderation-navigation"'));
        $this->assertSame(['review' => 1, 'reports' => 1, 'urgent' => 1, 'appeals' => 0, 'comments' => 0, 'author_responses' => 0, 'continuations' => 0], $page->viewData('counts'));
        $this->get('/az/moderation?q=Synthetic')->assertNotFound();
        $this->post('/az/moderation/search', ['q' => 'Synthetic local', 'assignment' => 'unassigned'])->assertOk()
            ->assertSee('Synthetic local review');
    }

    public function test_claim_conflict_admin_release_and_moderation_decision_are_audited(): void
    {
        $first = $this->staff('az');
        $second = $this->staff('az');
        $otherLanguage = $this->staff('en');
        $admin = $this->staff('*');
        $story = $this->pending('az', 'Synthetic unassigned review');
        $path = '/az/moderation/assignment/confession/'.$story->id;
        $this->accessAs($otherLanguage);
        $this->post($path, ['assignment' => 'claim'])->assertNotFound();
        $this->accessAs($first);
        $this->post($path, ['assignment' => 'claim'])->assertRedirect();
        $this->post($path, ['assignment' => 'claim'])->assertRedirect();
        $this->get('/az/moderation?assignment=mine')->assertOk()->assertSee('Synthetic unassigned review');
        $this->accessAs($second);
        $this->post($path, ['assignment' => 'claim'])->assertSessionHasErrors('assignment');
        $this->post($path, ['assignment' => 'release'])->assertSessionHasErrors('assignment');
        $this->assertSame($first->id, (int) $story->fresh()->staff_assignee_id);
        $this->get('/az/moderation?assignment=mine')->assertOk()->assertDontSee('Synthetic unassigned review');
        $this->accessAs($admin);
        $this->post($path, ['assignment' => 'release'])->assertRedirect();
        $this->accessAs($second);
        $this->post($path, ['assignment' => 'claim'])->assertRedirect();
        $this->post('/az/moderation/confessions/'.$story->id.'/decision', [
            'revision_id' => $story->revisions()->sole()->id, 'decision' => 'approve', 'reason_code' => 'acceptable',
            'expected_lock_version' => $story->fresh()->lock_version, 'idempotency_key' => str_repeat('a', 32),
        ])->assertRedirect();
        $this->assertSame('public', $story->fresh()->status);
        $this->assertNull($story->fresh()->staff_assignee_id);
        $this->assertSame(2, ModerationAudit::query()->where('decision', 'assignment_claim')->count());
        $this->assertSame(1, ModerationAudit::query()->where('decision', 'assignment_release')->count());
    }

    public function test_report_and_appeal_assignment_filters_use_active_cases(): void
    {
        $actor = $this->staff('az');
        $story = Confession::factory()->create(['locale' => 'az', 'title' => 'Synthetic claimed case'])->refresh();
        $report = $this->report($story);
        $audit = ModerationAudit::query()->create(['target_type' => 'confession', 'target_key' => (string) $story->id,
            'decision' => 'hide', 'new_state' => 'hidden', 'created_at' => now()]);
        $appeal = ModerationAppeal::query()->create([
            'target_type' => 'confession', 'target_id' => $story->id, 'confession_id' => $story->id,
            'hide_audit_id' => $audit->id, 'owner_hash' => str_repeat('a', 64), 'idempotency_hash' => str_repeat('b', 64),
            'payload_fingerprint' => str_repeat('c', 64), 'details' => 'Synthetic test appeal', 'status' => 'pending',
        ]);
        $this->accessAs($actor);
        $this->post('/az/moderation/assignment/report_group/'.$report->id, ['assignment' => 'claim'])->assertRedirect();
        $this->post('/az/moderation/assignment/appeal/'.$appeal->id, ['assignment' => 'claim'])->assertRedirect();
        $this->get('/az/moderation/reports?assignment=mine&priority=urgent')->assertOk()->assertSee('Synthetic claimed case');
        $this->get('/az/moderation/appeals?assignment=mine')->assertOk()->assertSee('Synthetic claimed case');
        $this->get('/az/moderation/reports?assignment=unassigned')->assertOk()->assertDontSee('Synthetic claimed case');
        $this->post('/az/moderation/reports/'.$report->id.'/decision', [
            'expected_group_lock_version' => 1, 'expected_parent_lock_version' => $story->lock_version,
            'expected_target_lock_version' => $story->lock_version, 'revision_id' => $story->public_revision_id,
            'decision' => 'dismiss', 'reason_code' => 'no_violation', 'idempotency_key' => str_repeat('d', 32),
        ])->assertRedirect('/az/moderation/reports')->assertSessionHasNoErrors();
        $this->assertNull($report->fresh()->staff_assignee_id);
        $this->post('/az/moderation/assignment/report_group/'.$report->id, ['assignment' => 'claim'])->assertSessionHasErrors('assignment');
        $this->post('/az/moderation/assignment/appeal/'.$appeal->id, ['assignment' => 'release'])->assertRedirect();
        $this->assertNull($appeal->fresh()->staff_assignee_id);
    }

    public function test_staff_can_see_the_public_byline_and_a_missing_topic_must_be_set_before_publication(): void
    {
        $this->post('/az/write', [
            'title' => 'Sample title', 'body' => 'Synthetic review text', 'author_display_name' => 'Synthetic name',
            'age_confirmed' => '1', 'idempotency_key' => str_repeat('x', 43),
        ])->assertCreated();
        $story = Confession::sole();
        $this->accessAs($this->staff('az'));
        $review = '/az/moderation/confessions/'.$story->id;
        $this->get($review)->assertOk()->assertSee('Synthetic name');
        $payload = [
            'decision' => 'approve', 'reason_code' => 'acceptable', 'expected_lock_version' => $story->lock_version,
            'revision_id' => $story->revisions()->sole()->id, 'idempotency_key' => str_repeat('e', 32),
        ];
        $error = $this->from($review)->post($review.'/decision', $payload)->assertSessionHasErrors('category_key');
        $this->assertSame(__('staffflow.category'), session('errors')->first('category_key'));
        $sessionCookie = config('session.cookie');
        $this->withCookie($sessionCookie, $error->getCookie($sessionCookie)->getValue())->get($review)
            ->assertOk()->assertSee(__('staffflow.category'));
        $this->assertSame('unpublished', $story->fresh()->status);
        $this->assertDatabaseCount('moderation_outbox', 0);
        $this->post($review.'/decision', $payload + ['category_key' => 'family'])->assertRedirect()->assertSessionHasNoErrors();
        $this->assertSame('family', $story->refresh()->category_key);
        $this->assertSame('Synthetic name', $story->publicRevision->author_display_name);
    }

    public function test_participation_metrics_and_destinations_share_scope_and_review_visibility(): void
    {
        foreach (['az', 'pt-BR'] as $language) {
            $story = Confession::factory()->create(['locale' => $language, 'title' => 'Batch '.$language]);
            $comment = $story->comments()->create(['body' => '', 'status' => 'unpublished', 'author_alias' => 'Reader', 'public_id' => (string) Str::uuid()]);
            $comment->revisions()->create(['revision' => 1, 'body' => 'Synthetic comment', 'status' => 'pending']);
            $continuation = $story->continuations()->create(['body' => '', 'status' => 'unpublished', 'public_id' => (string) Str::uuid()]);
            $continuation->revisions()->create(['revision' => 1, 'body' => 'Synthetic continuation', 'status' => 'pending']);
            $approved = $story->comments()->create(['body' => 'Approved fixture', 'status' => 'public', 'author_alias' => 'Reader', 'public_id' => (string) Str::uuid()]);
            $response = $approved->response()->create(['body' => '', 'status' => 'unpublished']);
            $response->revisions()->create(['revision' => 1, 'body' => 'Synthetic response', 'status' => 'pending']);
            $this->report($story);
        }
        $this->accessAs($this->staff('*'));
        $this->assertSame(2, $this->get('/az/moderation')->assertOk()->viewData('counts')['comments']);
        $overview = $this->get('/az/moderation?language=pt-BR')->assertOk()->assertSee(__('staffflow.oldest'))
            ->assertSee('/az/moderation/participation?language=pt-BR#pending_comments', false);
        foreach (['comments', 'continuations', 'author_responses', 'reports'] as $kind) {
            $this->assertSame(1, $overview->viewData('counts')[$kind]);
            $this->assertNotNull($overview->viewData('metrics')[$kind]->oldest);
        }
        $this->get('/az/moderation/participation?language=pt-BR')->assertOk()->assertSee('Batch pt-BR')->assertDontSee('Batch az')->assertSee('/pt-br/confession/', false);
        $this->get('/az/moderation/reports?language=pt-BR')->assertOk()->assertSee('Batch pt-BR')->assertDontSee('Batch az');
        $this->get('/az/moderation?language=pt-BR&state=public&topic=work')->assertOk()->assertDontSee('Batch pt-BR');
        $this->accessAs($this->staff('az'));
        foreach (['reports', 'appeals', 'participation'] as $queue) {
            $this->get('/az/moderation/'.$queue.'?language=pt-BR')->assertNotFound();
        }
    }

    public function test_admin_can_scope_pending_counts_and_destinations_to_a_colleague(): void
    {
        $admin = $this->staff('*');
        $moderator = $this->staff('az');
        $story = $this->pending('az', 'Assigned story');
        $this->pending('az', 'Unassigned story');
        $report = $this->report(Confession::factory()->create(['locale' => 'az', 'title' => 'Assigned report']));
        $this->report(Confession::factory()->create(['locale' => 'az', 'title' => 'Unassigned report']));
        $this->accessAs($moderator);
        $this->post('/az/moderation/assignment/confession/'.$story->id, ['assignment' => 'claim'])->assertRedirect();
        $this->post('/az/moderation/assignment/report_group/'.$report->id, ['assignment' => 'claim'])->assertRedirect();
        $params = '?language=az&assignment=staff-'.$moderator->id;
        $this->get('/az/moderation'.$params)->assertNotFound();
        $this->get('/az/moderation/reports'.$params)->assertNotFound();
        $this->get('/az/moderation/appeals'.$params)->assertNotFound();
        $this->accessAs($admin);
        $page = $this->get('/az/moderation'.$params)->assertOk()
            ->assertSee('/az/moderation/reports'.str_replace('&', '&amp;', $params), false)
            ->assertSee('Assigned story')->assertDontSee('Unassigned story');
        $this->assertSame(1, $page->viewData('counts')['reports']);
        $this->assertSame(1, $page->viewData('counts')['review']);
        $this->get('/az/moderation/reports'.$params)->assertOk()->assertSee('Assigned report')->assertDontSee('Unassigned report');
        $this->get('/az/moderation/appeals'.$params)->assertOk();
    }

    public function test_audit_filters_intersect_and_bound_the_last_day(): void
    {
        $viewer = $this->staff('*');
        $other = $this->staff('az');
        foreach ([[$viewer, 'hide', 21, '2026-05-02 23:59:59'], [$viewer, 'hide', 21, '2026-05-03 00:00:00'],
            [$viewer, 'hide', 22, '2026-05-02 17:00:00'], [$other, 'hide', 21, '2026-05-02 18:00:00'],
            [$viewer, 'restore', 21, '2026-05-02 12:00:00']] as [$actor, $decision, $id, $time]) {
            ModerationAudit::create(['actor_user_id' => $actor->id, 'target_type' => 'confession', 'target_key' => $id, 'created_at' => $time, 'decision' => $decision]);
        }
        $url = '/az/moderation/audit?type=confession&decision=hide&actor='.$viewer->id.'&target=21&from=2026-05-02&until=2026-05-02';
        $this->accessAs($viewer);
        $entries = $this->get($url)->assertOk()->assertSee('name="from"', false)->viewData('entries');
        $this->assertSame(1, $entries->total());
        $this->assertSame('2026-05-02 23:59:59', $entries->first()->created_at->toDateTimeString());
        $this->get('/az/moderation/audit?type=&actor=&target=&from=&until=&decision=')->assertOk();
        $this->get('/az/moderation/audit?from=2026-05-03&until=2026-05-02')->assertNotFound();
        $this->assertDatabaseCount('moderation_audits', 5);
        $this->accessAs($other);
        $this->get($url)->assertNotFound();
    }

    public function test_mismatched_decisions_are_rejected_without_audit_or_publication(): void
    {
        $this->accessAs($this->staff('az'));
        $story = $this->pending('az', 'Synthetic review')->refresh();
        $decision = ['expected_lock_version' => $story->lock_version, 'idempotency_key' => bin2hex(random_bytes(16)),
            'revision_id' => $story->revisions()->sole()->id];
        $path = '/az/moderation/confessions/'.$story->id.'/decision';
        $this->post($path, $decision + ['decision' => 'approve', 'reason_code' => 'spam'])->assertUnprocessable();
        $this->post($path, $decision + ['decision' => 'reject', 'reason_code' => 'acceptable', 'author_message' => 'Test'])->assertUnprocessable();
        $parent = Confession::factory()->create(['locale' => 'az'])->refresh();
        $comment = $parent->comments()->create(['body' => '', 'status' => 'unpublished', 'author_alias' => 'Reader', 'public_id' => (string) Str::uuid()])->refresh();
        $revision = $comment->revisions()->create(['revision' => 1, 'body' => 'Synthetic comment', 'status' => 'pending']);
        $this->post('/az/moderation/participation/comment/'.$comment->id.'/decision', [
            'expected_parent_lock_version' => $parent->lock_version, 'expected_lock_version' => $comment->lock_version,
            'decision' => 'reject', 'reason_code' => 'acceptable', 'revision_id' => $revision->id, 'idempotency_key' => bin2hex(random_bytes(16)),
        ])->assertUnprocessable();
        $this->assertSame('pending', $revision->refresh()->status);
        $this->assertSame('pending', $story->revisions()->sole()->status);
        $this->assertDatabaseCount('moderation_audits', 0);
        $this->assertDatabaseCount('moderation_outbox', 0);
    }

    public function test_participation_filters_one_queue_and_blocks_restoration_before_parent(): void
    {
        $this->accessAs($this->staff('az'));
        $story = Confession::factory()->create(['locale' => 'az'])->refresh();
        $parent = $story->comments()->create(['status' => 'hidden', 'body' => '', 'author_alias' => 'Reader', 'public_id' => (string) Str::uuid()]);
        $reply = $story->comments()->create(['status' => 'hidden', 'body' => '', 'author_alias' => 'Reply', 'parent_comment_id' => $parent->id, 'public_id' => (string) Str::uuid()]);
        foreach ([$parent, $reply] as $entry) {
            $revision = $entry->revisions()->create(['revision' => 1, 'body' => 'Context '.$entry->id, 'status' => 'approved']);
            $entry->update(['public_revision_id' => $revision->id]);
        }
        $story->continuations()->create(['body' => '', 'status' => 'unpublished', 'public_id' => (string) Str::uuid()])
            ->revisions()->create(['revision' => 1, 'body' => 'Synthetic continuation', 'status' => 'pending']);
        $path = '/az/moderation/participation';
        $this->get($path.'?type=comment&state=hidden&target='.$reply->id)->assertOk()
            ->assertSee('Context '.$parent->id)->assertSee('Context '.$reply->id)->assertSee(__('panel.parent_hidden'))
            ->assertDontSee('Synthetic continuation')->assertDontSee('value="restore"', false);
        $this->get($path.'?type=continuation&state=pending')->assertOk()->assertSee('Synthetic continuation')->assertDontSee('Context '.$reply->id);
        $this->get($path.'?type=comment&state=pending')->assertOk()->assertDontSee('Synthetic continuation');
        $this->get($path.'?type=comment&state=hidden&target[]='.$parent->id)->assertNotFound();
    }

    public function test_private_search_and_filters_survive_next_and_shortened_pages(): void
    {
        config(['lavbe.pagination.moderation' => 1]);
        $actor = $this->staff('*');
        $this->accessAs($actor);
        $first = $this->pending('az', 'Synthetic matching first');
        $second = $this->pending('az', 'Synthetic matching second')->refresh();
        $this->pending('en', 'Synthetic matching in another language');
        $this->pending('az', 'Unrelated title');
        $result = $this->post('/az/moderation/search', ['language' => 'az', 'topic' => 'family', 'q' => 'matching', 'queue_page' => '2'])->assertOk();
        $this->withCookie(config('session.cookie'), session()->getId());
        $context = $result->viewData('context');
        $this->assertArrayHasKey('lookup', $context);
        $this->assertArrayNotHasKey('q', $context);
        $this->assertSame($second->id, $result->viewData('items')->first()->id);
        $url = '/az/moderation/confessions/'.$second->id.'/decision?'.http_build_query(['back' => $context + ['position' => 1, 'q' => 'private']]);
        $response = $this->post($url, ['expected_lock_version' => $second->lock_version, 'revision_id' => $second->revisions()->sole()->id,
            'decision' => 'approve', 'reason_code' => 'acceptable', 'idempotency_key' => bin2hex(random_bytes(16)), 'next' => 1])->assertRedirect();
        $this->assertStringNotContainsString('private', $response->headers->get('Location'));
        $page = $this->get($response->headers->get('Location'))->assertRedirect();
        $next = $this->get($page->headers->get('Location'))->assertRedirect();
        $this->assertStringContainsString('/confessions/'.$first->id.'?', $next->headers->get('Location'));
        $this->get($next->headers->get('Location'))->assertOk()->assertSee('Synthetic matching first')->assertSee(__('panel.next'));
        $this->travel(config('moderation.lookup_minutes') + 1)->minutes();
        $this->get('/az/moderation?lookup='.$context['lookup'])->assertGone();
    }

    public function test_neighbours_follow_the_private_queue_and_return_focus_to_the_correct_row(): void
    {
        $this->accessAs($this->staff('az'));
        $stories = collect(range(1, 7))->map(fn ($i) => $this->pending('az', "Synthetic cluster $i"));
        $this->pending('en', 'Synthetic cluster forbidden');
        $this->pending('az', 'Other title');
        $result = $this->post('/az/moderation/search', ['q' => 'cluster', 'language' => 'az', 'topic' => 'family'])->assertOk();
        $this->withCookie(config('session.cookie'), session()->getId());
        $context = ['position' => '6'] + $result->viewData('context');
        $case = '/az/moderation/confessions/'.$stories[5]->id.'?';
        $page = $this->get($case.http_build_query(['back' => $context]))->assertOk()
            ->assertSee('class="review-neighbours"', false)->assertSee('Synthetic cluster 7')
            ->assertDontSee('Synthetic cluster 1')->assertDontSee('forbidden')->assertDontSee('Other title');
        $this->assertCount(5, $page->viewData('relatedCases'));
        $this->assertSame($stories[5]->id, $page->viewData('relatedCases')[5]->id);
        $this->assertDoesNotMatchRegularExpression('/href="[^"]*cluster/i', $page->getContent());
        $returned = $this->get('/az/moderation?'.http_build_query($context))->assertOk();
        $this->assertMatchesRegularExpression('/id="row-6"\s+data-queue-focus autofocus/', $returned->getContent());
        $this->get('/az/moderation?position=10')->assertOk()->assertViewHas('focusRow', 8);
        $this->get($case.http_build_query(['back' => ['language' => 'en'] + $context]))->assertNotFound();
        $this->get($case.http_build_query(['back' => ['state' => 'ads'] + $context]))->assertNotFound();
        $this->travel(config('moderation.lookup_minutes') + 1)->minutes();
        $this->get($case.http_build_query(['back' => $context]))->assertGone();
    }

    public function test_compact_summary_uses_active_review_cases_by_language_and_restricts_stalled_requests_to_admin(): void
    {
        foreach (['az', 'en'] as $language) {
            foreach ([false, true] as $sample) {
                $story = $sample ? Confession::factory()->create(['locale' => $language])->refresh() : $this->pending($language, 'Sample risk');
                DB::table('ai_reviews')->insert([
                    'scope' => hash('sha256', $language), 'state' => $sample ? 'approved' : 'local',
                    'verdict' => $sample ? 'safe' : 'urgent', 'sample' => $sample, 'kind' => 'confession',
                    'model' => 'test', 'policy' => 'test', 'locale' => $language, 'target_id' => $story->id,
                    'confession_id' => $story->id, 'parent_version' => 1, 'target_version' => 1,
                    'revision_id' => $story->revisions()->sole()->id, 'created_at' => now(),
                ]);
            }
        }
        DB::table('automation_usage')->insert(['day' => Engine::today(), 'purpose' => 'review', 'kind' => 'confession',
            'locale' => 'az', 'model' => 'synthetic', 'status' => 'reserved', 'reserved_cents' => 1, 'created_at' => now()->subMinutes(10)]);
        $this->accessAs($this->staff('az'));
        $page = $this->get('/az/moderation')->assertOk()->assertViewHas('stalled', 0)
            ->assertSee('state=urgent')->assertSee('state=sample');
        $this->assertSame(['az', 'az'], $page->viewData('aiCases')->pluck('language')->all());
        $this->accessAs($this->staff('*'));
        $admin = $this->get('/az/moderation?language=en')->assertOk()->assertViewHas('stalled', 1)->assertSee(__('panel.stalled'));
        $this->assertSame(['en', 'en'], $admin->viewData('aiCases')->pluck('language')->all());
    }

    public function test_plan_example_matches_selected_pairs_and_rows_can_be_corrected_and_rechecked(): void
    {
        $this->accessAs($this->staff('az'));
        $url = '/az/moderation/bulk-write/preview';
        $plan = ['import_mode' => 'planned', 'languages' => ['az'], 'topics' => ['work', 'friends'], 'total' => 5, 'age_confirmed' => 1];
        $result = $this->post($url, $plan + ['intent' => 'plan'])->assertOk();
        $dom = new \DOMDocument;
        @$dom->loadHTML('<?xml encoding="UTF-8">'.$result->getContent());
        $csv = (new \DOMXPath($dom))->query('//pre[@data-csv-example]')->item(0)->textContent;
        $batch = $this->post($url, $plan + ['csv' => $csv])->assertOk()->assertViewHas('exampleBatch', true);
        $this->assertCount(5, array_unique(array_column($batch->viewData('rows'), 'body')));
        $this->post('/az/moderation/bulk-write/publish', ['preview' => $batch->viewData('token')])->assertUnprocessable();
        $header = 'locale,category,title,body';
        $rows = $this->post($url, ['csv' => $header."\naz,work,,Example\naz,friends,Title,Text\naz,friends,Skipped,Skip", 'age_confirmed' => 1])
            ->assertUnprocessable()->assertSee('records[0]')->viewData('records');
        $rows[0] = 'az,work,Corrected,Example';
        $rechecked = $this->post($url, $plan + ['header' => $header, 'records' => $rows, 'skip' => ['2']])->assertOk();
        $this->assertSame(['Corrected', 'Title'], array_column($rechecked->viewData('rows'), 'title'));
        $this->assertDatabaseCount('confessions', 0);
    }

    public function test_combined_staff_role_selection_applies_only_valid_grants(): void
    {
        $target = $this->staff('az');
        $this->accessAs($this->staff('*'));
        $url = '/az/moderation/grants';
        $this->get($url)->assertOk()->assertSee('name="access"', false)->assertDontSee('name="role"', false);
        $data = ['user_id' => $target->id, 'reason' => 'Synthetic staff access'];
        $this->post($url, $data + ['access' => 'fr', 'idempotency_key' => bin2hex(random_bytes(16))])->assertRedirect();
        $this->assertDatabaseHas('moderator_grants', ['role' => 'moderator', 'locale' => 'fr', 'user_id' => $target->id]);
        $this->post($url, $data + ['access' => '*', 'role' => 'moderator', 'idempotency_key' => bin2hex(random_bytes(16))])->assertUnprocessable();
        $this->post($url, $data + ['access' => '*', 'idempotency_key' => bin2hex(random_bytes(16))])->assertRedirect();
        $this->assertDatabaseHas('moderator_grants', ['role' => 'admin', 'locale' => '*', 'user_id' => $target->id]);
    }

    private function staff(string $locale): User
    {
        $user = User::factory()->create();
        ModeratorGrant::query()->create(['user_id' => $user->id, 'role' => $locale === '*' ? 'admin' : 'moderator',
            'locale' => $locale, 'reason' => 'Synthetic workspace test']);
        ModeratorMfa::query()->create(['user_id' => $user->id, 'confirmed_at' => now()]);

        return $user;
    }

    private function accessAs(User $user): void
    {
        $this->actingAs($user)->withSession(['moderator.mfa_user_id' => $user->id, 'moderator.mfa_verified_at' => time()]);
    }

    private function pending(string $locale, string $title): Confession
    {
        $story = Confession::factory()->create(['locale' => $locale, 'status' => 'unpublished']);
        $story->revisions()->create(['revision' => 1, 'title' => $title, 'body' => 'Synthetic text', 'category_key' => 'family', 'status' => 'pending']);

        return $story;
    }

    private function report(Confession $story): ReportGroup
    {
        return ReportGroup::query()->create([
            'target_type' => 'confession', 'target_id' => $story->id, 'confession_id' => $story->id,
            'channel' => 'community', 'status' => 'pending', 'priority' => 'urgent', 'report_count' => 1,
            'last_reason_code' => 'threat', 'first_reported_at' => now(), 'last_reported_at' => now(),
        ]);
    }
}
