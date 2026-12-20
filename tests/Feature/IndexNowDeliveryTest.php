<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\IndexNowDelivery;
use App\Models\ModerationOutbox;
use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\User;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Search\IndexNowDispatcher;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\TestCase;

class IndexNowDeliveryTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
        config(['app.debug' => false]);
        $this->app->detectEnvironment(fn () => 'production');
    }

    public function test_staging_local_restore_and_debug_production_cannot_publish_keys_or_dispatch_events(): void
    {
        config(['app.url' => 'https://lavbe.example', 'services.indexnow.key' => 'test-key-1234']);
        Http::fake();
        $this->outbox(Confession::factory()->create());

        $task = collect(app(Schedule::class)->events())->sole(fn ($event) => str_contains($event->command ?? '', 'lavbe:indexnow'));
        $this->assertTrue($task->filtersPass($this->app));
        foreach (['local', 'testing', 'staging', 'restore', 'production'] as $env) {
            $this->app->detectEnvironment(fn () => $env);
            config(['app.debug' => $env === 'production']);
            $this->assertFalse($task->filtersPass($this->app));
            $this->artisan('lavbe:indexnow')->assertExitCode(2);
            if (in_array($env, ['staging', 'restore'], true)) {
                $this->get('/test-key-1234.txt')->assertForbidden();
                $this->get('/robots.txt')->assertOk()->assertSee('Disallow: /')->assertDontSee('Sitemap:');
            } else {
                $this->get('/test-key-1234.txt')->assertNotFound();
            }
        }

        Http::assertNothingSent();
        $this->assertDatabaseCount('indexnow_deliveries', 0);
    }

    public function test_current_public_url_is_submitted_once_and_delivery_is_idempotent(): void
    {
        $this->freezeSecond();
        config(['app.url' => 'https://lavbe.example', 'services.indexnow.key' => 'test-key-1234']);
        Http::fake(['https://api.indexnow.org/indexnow' => Http::response('', 200)]);
        $confession = Confession::factory()->create(['locale' => 'az']);
        $event = $this->outbox($confession);
        $secondConfession = Confession::factory()->create(['locale' => 'en']);
        $secondEvent = $this->outbox($secondConfession);

        $this->artisan('lavbe:indexnow')->assertSuccessful();
        $this->artisan('lavbe:indexnow')->assertSuccessful();

        Http::assertSentCount(1);
        Http::assertSent(fn ($request): bool => $request->url() === 'https://api.indexnow.org/indexnow'
            && $request['host'] === 'lavbe.example'
            && $request['key'] === 'test-key-1234'
            && $request['urlList'] === [
                'https://lavbe.example/az/confession/'.$confession->public_id,
                'https://lavbe.example/en/confession/'.$secondConfession->public_id,
            ]);
        $this->assertDatabaseHas('indexnow_deliveries', [
            'moderation_outbox_id' => $event->id,
            'attempts' => 1,
            'response_code' => 200,
            'delivered_at' => now()->toDateTimeString(),
            'site_key' => hash('sha256', 'https://lavbe.example'),
        ]);
        $this->assertDatabaseHas('indexnow_deliveries', [
            'moderation_outbox_id' => $secondEvent->id,
            'attempts' => 1,
            'response_code' => 200,
        ]);
    }

    public function test_legacy_and_other_origin_receipts_do_not_count_or_trigger_a_resend(): void
    {
        config(['app.url' => 'https://lavbe.example/', 'services.indexnow.key' => 'test-key-1234']);
        $dispatcher = app(IndexNowDispatcher::class);
        $legacy = $this->outbox(Confession::factory()->create());
        IndexNowDelivery::create([
            'moderation_outbox_id' => $legacy->id, 'event_key' => $legacy->event_key,
            'attempts' => 1, 'response_code' => 200, 'delivered_at' => now(),
        ]);
        $fresh = $this->outbox(Confession::factory()->create());
        Http::fake(function () {
            // Bind the receipt to the origin used for the request, even if configuration changes.
            config(['app.url' => 'https://other.example']);

            return Http::response('', 202);
        });
        $this->assertSame([$fresh->id], $dispatcher->reportingEvents()->pluck('o.id')->all());
        $this->assertSame(1, $dispatcher->dispatch()['delivered']);
        $this->assertSame(0, $dispatcher->reportingEvents()->count());
        $this->assertSame(0, $dispatcher->dispatch()['delivered']);

        config(['app.url' => 'https://lavbe.example']);
        $this->assertSame([$fresh->id], $dispatcher->reportingEvents()->pluck('o.id')->all());
        $this->assertSame(0, $dispatcher->dispatch()['delivered']);
        $this->assertDatabaseHas('indexnow_deliveries', ['moderation_outbox_id' => $legacy->id, 'site_key' => null]);
        $this->assertDatabaseHas('indexnow_deliveries', [
            'moderation_outbox_id' => $fresh->id, 'site_key' => hash('sha256', 'https://lavbe.example'), 'response_code' => 202,
        ]);
        Http::assertSentCount(1);
    }

    public function test_transient_provider_failure_is_retried_with_backoff_and_later_accepted(): void
    {
        config(['app.url' => 'https://lavbe.example', 'services.indexnow.key' => 'test-key-1234']);
        Http::fakeSequence()->push('', 503)->push('', 202);
        $confession = Confession::factory()->create();
        $event = $this->outbox($confession);

        $this->artisan('lavbe:indexnow')->assertSuccessful();
        $this->assertDatabaseHas('indexnow_deliveries', [
            'moderation_outbox_id' => $event->id,
            'attempts' => 1,
            'last_error_code' => 'http_503',
            'delivered_at' => null,
            'site_key' => null,
        ]);

        $delivery = IndexNowDelivery::query()->firstOrFail();
        $delivery->forceFill(['next_attempt_at' => now()->subSecond()])->save();
        $this->artisan('lavbe:indexnow')->assertSuccessful();

        Http::assertSentCount(2);
        $this->assertNotNull($delivery->fresh()->delivered_at);
        $this->assertSame(202, $delivery->fresh()->response_code);
    }

    public function test_missing_or_invalid_production_configuration_never_submits(): void
    {
        Http::fake();
        $confession = Confession::factory()->create();
        $this->outbox($confession);

        config(['app.url' => 'http://lavbe.example', 'services.indexnow.key' => 'short']);
        $this->artisan('lavbe:indexnow')->assertExitCode(2);
        Http::assertNothingSent();
        $this->assertDatabaseCount('indexnow_deliveries', 0);
    }

    public function test_key_verification_file_is_only_served_for_the_configured_key(): void
    {
        config(['app.url' => 'https://lavbe.example', 'services.indexnow.key' => 'test-key-1234']);

        $this->get('/test-key-1234.txt')->assertOk()->assertContent('test-key-1234')
            ->assertHeader('Content-Type', 'text/plain; charset=UTF-8');
        $this->get('/different-key.txt')->assertNotFound();
        config(['services.indexnow.key' => null]);
        $this->get('/test-key-1234.txt')->assertNotFound();
    }

    public function test_configured_batch_size_and_retry_delay_are_used_by_the_command(): void
    {
        $this->freezeTime();
        config([
            'app.url' => 'https://lavbe.example',
            'services.indexnow.key' => 'test-key-1234',
            'delivery.indexnow.batch_size' => 1,
            'delivery.indexnow.retry_initial_seconds' => 90,
        ]);
        Http::fakeSequence()->push('', 503)->push('', 200);
        $first = $this->outbox(Confession::factory()->create());
        $second = $this->outbox(Confession::factory()->create());

        $this->artisan('lavbe:indexnow')->assertSuccessful();

        $delivery = IndexNowDelivery::query()->where('moderation_outbox_id', $first->id)->firstOrFail();
        $this->assertSame(now()->addSeconds(90)->toDateTimeString(), $delivery->next_attempt_at->toDateTimeString());
        $this->assertDatabaseMissing('indexnow_deliveries', ['moderation_outbox_id' => $second->id]);

        $this->artisan('lavbe:indexnow', ['--limit' => 500])->assertSuccessful();
        $this->assertDatabaseHas('indexnow_deliveries', ['moderation_outbox_id' => $second->id, 'response_code' => 200]);
        Http::assertSentCount(2);
    }

    public function test_private_activity_is_neither_a_delivery_nor_an_operation_error_but_previous_urls_are_notified(): void
    {
        config(['app.url' => 'https://lavbe.example/', 'services.indexnow.key' => 'test-key-1234']);
        Http::fake(['https://api.indexnow.org/indexnow' => Http::response('', 202)]);

        $pending = Confession::factory()->create(['status' => 'withdrawn', 'published_at' => null]);
        $this->outbox($pending, 'withdraw');
        $this->outbox(Confession::factory()->create(['status' => 'deleted']), 'terminal_delete');
        $unapproved = Confession::factory()->create();
        $unapproved->publicRevision->update(['status' => 'pending']);
        $this->outbox($unapproved);
        $this->outbox(Confession::factory()->create(), 'comment_activity');

        $expected = [];
        foreach (['hidden' => 'hide', 'withdrawn' => 'withdraw', 'deleted' => 'terminal_delete'] as $status => $action) {
            $story = Confession::factory()->create(['status' => $status, 'ever_public' => true, 'published_at' => null, 'locale' => 'pt-BR']);
            $this->outbox($story, $action);
            $expected[] = 'https://lavbe.example/pt-br/confession/'.$story->public_id;
        }

        $this->artisan('lavbe:indexnow')->assertSuccessful();
        Http::assertSentCount(1);
        Http::assertSent(fn ($request): bool => $request['urlList'] === $expected);
        $this->assertDatabaseCount('indexnow_deliveries', 3);
        $this->assertSame(3, app(IndexNowDispatcher::class)->events()->count());
    }

    public function test_changes_are_batched_once_per_url_and_recent_updates_do_not_starve_new_stories_or_removals(): void
    {
        $this->freezeSecond();
        config(['app.url' => 'https://lavbe.example', 'services.indexnow.key' => 'test-key-1234']);
        Http::fake();
        $story = Confession::factory()->create();
        $this->outbox($story);
        $this->outbox($story, 'update_continuation');
        $this->outbox($story, 'restore');
        $this->artisan('lavbe:indexnow')->assertSuccessful();
        $this->assertSame(3, IndexNowDelivery::whereNotNull('delivered_at')->count());
        Http::assertSent(fn ($request): bool => $request['urlList'] === ['https://lavbe.example/az/confession/'.$story->public_id]);

        $this->outbox($story, 'update_continuation');
        $new = Confession::factory()->create();
        $this->outbox($new);
        $this->artisan('lavbe:indexnow --limit=1')->assertSuccessful();
        Http::assertSent(fn ($request): bool => $request['urlList'] === ['https://lavbe.example/az/confession/'.$new->public_id]);
        $this->artisan('lavbe:indexnow')->assertSuccessful();
        Http::assertSentCount(2);
        $this->travel(5)->minutes();
        $this->artisan('lavbe:indexnow')->assertSuccessful();
        Http::assertSentCount(3);
        $story->update(['status' => 'withdrawn']);
        $this->outbox($story, 'withdraw');
        $this->artisan('lavbe:indexnow')->assertSuccessful();
        Http::assertSentCount(4);
    }

    public function test_provider_retry_after_is_bounded_and_applies_to_other_batches(): void
    {
        $this->freezeSecond();
        config(['app.url' => 'https://lavbe.example', 'services.indexnow.key' => 'test-key-1234', 'delivery.indexnow.retry_max_seconds' => 600]);
        Http::fakeSequence()->push('', 429, ['Retry-After' => '300'])
            ->push('', 503, ['Retry-After' => now()->addHour()->toRfc7231String()])
            ->push('', 200);
        $this->outbox(Confession::factory()->create());
        $this->outbox(Confession::factory()->create());
        $this->artisan('lavbe:indexnow --limit=1')->assertSuccessful();
        $this->assertTrue(IndexNowDelivery::sole()->next_attempt_at->equalTo(now()->addSeconds(300)));
        $this->travel(299)->seconds();
        $this->artisan('lavbe:indexnow')->assertSuccessful();
        Http::assertSentCount(1);
        $this->travel(1)->second();
        $this->artisan('lavbe:indexnow')->assertSuccessful();
        $this->assertSame(2, IndexNowDelivery::where('next_attempt_at', now()->addSeconds(600))->count());
        $this->travel(600)->seconds();
        $this->artisan('lavbe:indexnow')->assertSuccessful();
        $this->assertSame(2, IndexNowDelivery::whereNotNull('delivered_at')->count());
    }

    public function test_only_known_https_receivers_and_canonical_origins_are_allowed_and_redirects_are_terminal(): void
    {
        config(['app.url' => 'https://lavbe.example', 'services.indexnow.key' => 'test-key-1234']);
        Http::fake(['*' => Http::response('', 307, ['Location' => 'https://untrusted.example/receiver'])]);
        $this->outbox(Confession::factory()->create());
        foreach (['https://api.indexnow.org/indexnow?query=1', 'https://untrusted.example/indexnow', 'http://api.indexnow.org/indexnow'] as $endpoint) {
            config(['services.indexnow.endpoint' => $endpoint]);
            $this->artisan('lavbe:indexnow')->assertExitCode(2);
        }
        config(['services.indexnow.endpoint' => 'https://api.indexnow.org/indexnow']);
        foreach (['https://localhost', 'https://127.0.0.1', 'https://user@lavbe.example', 'https://lavbe.example:1234', 'https://lavbe.example/app'] as $origin) {
            config(['app.url' => $origin]);
            $this->artisan('lavbe:indexnow')->assertExitCode(2);
        }
        Http::assertNothingSent();
        $this->assertDatabaseCount('indexnow_deliveries', 0);

        config(['app.url' => 'https://lavbe.example']);
        $this->artisan('lavbe:indexnow')->assertExitCode(1);
        $this->artisan('lavbe:indexnow')->assertSuccessful();
        Http::assertSentCount(1);
        $this->assertSame('http_307', IndexNowDelivery::sole()->last_error_code);
        $this->assertNull(IndexNowDelivery::sole()->site_key);
        $this->assertSame(1, app(IndexNowDispatcher::class)->reportingEvents()->whereNotNull('d.failed_at')->count());
        $this->assertNotNull(IndexNowDelivery::sole()->failed_at);
    }

    public function test_transport_failure_does_not_store_exception_or_retry_after_attempt_limit(): void
    {
        config(['app.url' => 'https://lavbe.example', 'services.indexnow.key' => 'test-key-1234', 'services.indexnow.max_attempts' => 1]);
        Http::fake(['*' => Http::failedConnection('Private transport failure')]);
        $this->outbox(Confession::factory()->create());
        $this->artisan('lavbe:indexnow')->assertExitCode(1);
        $this->artisan('lavbe:indexnow')->assertSuccessful();
        $delivery = IndexNowDelivery::sole();
        $this->assertSame('connection', $delivery->last_error_code);
        $this->assertNotNull($delivery->failed_at);
        $this->assertNull($delivery->next_attempt_at);
        $this->assertSame(1, $delivery->attempts);
    }

    public function test_all_catalog_languages_reach_one_canonical_batch_only_after_approved_bulk_publish(): void
    {
        Http::fake();
        $this->app->detectEnvironment(fn () => 'testing');
        $admin = User::factory()->create();
        ModeratorGrant::query()->create(['user_id' => $admin->id, 'role' => 'admin', 'locale' => '*', 'reason' => 'Synthetic']);
        ModeratorMfa::query()->create(['user_id' => $admin->id, 'confirmed_at' => now()]);
        $this->actingAs($admin)->withSession(['moderator.mfa_user_id' => $admin->id, 'moderator.mfa_verified_at' => time()]);
        $catalog = app(LocaleRegistry::class)->all();
        $csv = "locale,category,title,body\n";
        foreach ($catalog as $language) {
            $csv .= $language['segment'].",family,Synthetic headline,Synthetic publication\n";
        }
        $preview = $this->post('/az/moderation/bulk-write/preview', ['csv' => $csv, 'age_confirmed' => 1])
            ->assertOk()->viewData('token');
        $this->assertDatabaseCount('moderation_outbox', 0);
        $this->post('/az/moderation/bulk-write/publish', ['preview' => $preview])->assertCreated();
        $this->post('/az/moderation/bulk-write/publish', ['preview' => $preview])->assertOk();
        Http::assertNothingSent();
        $this->assertDatabaseCount('moderation_outbox', count($catalog));
        $this->app->detectEnvironment(fn () => 'production');
        $stories = Confession::public()->pluck('public_id', 'locale');
        $urls = array_map(static fn ($language) => 'https://lavbe.example/'.$language['segment'].'/confession/'.$stories[$language['code']], $catalog);

        config(['app.url' => 'https://lavbe.example', 'services.indexnow.key' => 'test-key-1234']);
        $this->artisan('lavbe:indexnow')->assertSuccessful();
        $this->artisan('lavbe:indexnow')->assertSuccessful();
        Http::assertSentCount(1);
        Http::assertSent(fn ($request): bool => $request->data() === [
            'host' => 'lavbe.example', 'key' => 'test-key-1234', 'urlList' => $urls,
        ]);
    }

    public function test_delivery_batches_use_a_bounded_number_of_queries_and_each_target_keeps_its_own_outcome(): void
    {
        config(['app.url' => 'https://lavbe.example', 'services.indexnow.key' => 'test-key-1234']);
        Http::fake();
        $dispatcher = app(IndexNowDispatcher::class);
        $queries = [];
        foreach ([1, 24] as $size) {
            for ($i = 0; $i < $size; $i++) {
                $this->outbox(Confession::factory()->create());
            }
            DB::enableQueryLog();
            $result = $dispatcher->dispatch();
            $queries[] = count(DB::getQueryLog());
            DB::disableQueryLog();
            DB::flushQueryLog();
            $this->assertSame($size, $result['delivered']);
        }
        $this->assertLessThanOrEqual($queries[0], $queries[1]);
        Http::assertSentCount(2);
        $this->assertSame(25, IndexNowDelivery::whereNotNull('delivered_at')->count());
    }

    public function test_an_active_claim_cannot_be_resent_and_a_late_acknowledgement_does_not_overwrite_the_next_attempt(): void
    {
        config(['app.url' => 'https://lavbe.example', 'services.indexnow.key' => 'test-key-1234']);
        $event = $this->outbox(Confession::factory()->create());
        $lease = IndexNowDelivery::create([
            'moderation_outbox_id' => $event->id, 'event_key' => $event->event_key,
            'attempts' => 1, 'claimed_until' => now()->addMinute(),
        ]);
        Http::fake(function () use ($lease) {
            // A worker has reclaimed the expired lease while the previous request was outstanding.
            $lease->refresh()->increment('attempts');

            return Http::response('', 200);
        });

        $this->artisan('lavbe:indexnow')->assertSuccessful();
        Http::assertNothingSent();
        $this->travel(2)->minutes();
        $this->artisan('lavbe:indexnow')->assertSuccessful();
        Http::assertSentCount(1);
        $this->assertSame(3, $lease->fresh()->attempts);
        $this->assertNull($lease->fresh()->delivered_at);
        $this->assertNull($lease->fresh()->site_key);
        $this->assertNotNull($lease->fresh()->claimed_until);
    }

    public function test_removal_preempts_a_pending_publication_and_terminal_errors_keep_a_safe_reason(): void
    {
        config(['app.url' => 'https://lavbe.example', 'services.indexnow.key' => 'test-key-1234']);
        Http::fakeSequence()->pushStatus(422)->pushStatus(403)->pushStatus(400);
        $first = Confession::factory()->create();
        $this->outbox($first);
        $removed = Confession::factory()->create();
        $this->outbox($removed);
        $removed->update(['status' => 'withdrawn']);
        $this->outbox($removed, 'withdraw');
        $this->outbox(Confession::factory()->create());
        foreach (['url_mismatch', 'key_denied', 'request_invalid'] as $reason) {
            $this->artisan('lavbe:indexnow --limit=1')->assertFailed();
            $this->assertDatabaseHas('indexnow_deliveries', ['last_error_code' => $reason]);
        }
        $this->artisan('lavbe:indexnow')->assertSuccessful();
        Http::assertSentCount(3);
        $this->assertSame(['https://lavbe.example/az/confession/'.$removed->public_id], Http::recorded()[0][0]['urlList']);
    }

    private function outbox(Confession $confession, string $action = 'publish'): ModerationOutbox
    {
        return ModerationOutbox::query()->create([
            'event_key' => hash('sha256', (string) Str::uuid()),
            'target_public_id' => $confession->public_id,
            'event_type' => $action,
            'visibility_version' => $confession->visibility_version ?: 1,
            'revision_id' => $confession->public_revision_id,
            'revision_hash' => hash('sha256', 'synthetic-test-revision'),
            'locale' => $confession->locale,
            'category_key' => $confession->category_key,
            'occurred_at' => now(),
        ]);
    }
}
