<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\User;
use App\Support\Lavbe\LocaleRegistry;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class EditorialCalendarTest extends TestCase
{
    use RefreshDatabase;

    private const URL = '/az/moderation/calendar';

    private function login(string $role = 'admin'): void
    {
        $user = User::factory()->create();
        ModeratorGrant::query()->create(['user_id' => $user->id, 'role' => $role,
            'locale' => $role === 'admin' ? '*' : 'az', 'reason' => 'Synthetic calendar']);
        ModeratorMfa::query()->create(['user_id' => $user->id, 'confirmed_at' => now()]);
        $this->actingAs($user)->withSession($this->verifiedStaffSession($user));
    }

    private function payload(): array
    {
        return [
            'title' => 'Calendar test only', 'category_key' => 'friends', 'body' => 'Synthetic scheduled entry',
            'content_locale' => 'en', 'age_confirmed' => '1', 'reviews_open' => '0',
            'publish_at' => now()->addMinutes(10)->format('Y-m-d\TH:i'), 'idempotency_key' => bin2hex(random_bytes(24)),
        ];
    }

    public function test_admin_only_localized_private_schedule_and_invalid_times_never_publish_immediately(): void
    {
        $this->get(self::URL)->assertRedirect();
        $this->login('moderator');
        $this->get(self::URL)->assertNotFound();
        $this->post(self::URL, $this->payload())->assertNotFound();
        $this->login();
        foreach (app(LocaleRegistry::class)->all() as $lang) {
            $this->get('/'.$lang['segment'].'/moderation/calendar')->assertOk()->assertDontSee('calendar.title')->assertSee('type="datetime-local"', false);
        }
        $this->get(self::URL.'?page=2')->assertNotFound();
        $this->get(self::URL.'?page[]=bad')->assertNotFound();
        $this->get('/az/moderation/write')->assertOk()->assertSee('Yayım təqvimi')->assertDontSee('datetime-local');
        $this->get('/az/write')->assertOk()->assertDontSee('Yayım təqvimi');
        foreach (['', 'invalid', now()->subMinute()->format('Y-m-d\TH:i'), now()->addDays(91)->format('Y-m-d\TH:i')] as $bad) {
            $this->post(self::URL, ['publish_at' => $bad] + $this->payload())->assertSessionHasErrors('publish_at');
        }
        $this->post('/az/moderation/write', $this->payload())->assertSessionHasErrors('publish_at');
        $this->assertDatabaseCount('editorial_calendar', 0);
        $this->assertDatabaseCount('confessions', 0);
    }

    public function test_calendar_receipt_matches_only_the_successful_submission_and_is_not_replayed(): void
    {
        $this->login();
        $first = $this->get(self::URL)->assertOk()->getContent();
        $this->assertSame(1, preg_match('/name="idempotency_key" value="([^"]+)"/', $first, $key));
        $this->assertSame(1, preg_match('/data-draft-marker="([a-f0-9]{64})"/', $first, $marker));
        $this->assertSame(1, preg_match('/data-confession-draft="([a-f0-9]{64})"/', $first, $scope));
        $this->get(self::URL)->assertOk()->assertDontSee($marker[1]);
        $this->post(self::URL, ['idempotency_key' => $key[1]] + $this->payload())
            ->assertSessionHasNoErrors()->assertRedirect(self::URL);
        $this->get(self::URL)->assertOk()
            ->assertSee('data-clear-confession-draft="'.$scope[1].'"', false)
            ->assertSee('data-submission="'.$marker[1].'"', false)
            ->assertDontSee($key[1]);
        $this->get(self::URL)->assertOk()->assertDontSee('data-clear-confession-draft');
        $this->post(self::URL, ['publish_at' => 'invalid'] + $this->payload())
            ->assertSessionHasErrors('publish_at');
        $this->get(self::URL)->assertOk()->assertDontSee('data-clear-confession-draft');
        $this->assertDatabaseCount('editorial_calendar', 1);
        $id = DB::table('editorial_calendar')->value('id');
        $this->post(self::URL.'/'.$id.'/cancel')->assertRedirect(self::URL);
        $this->get(self::URL)->assertOk()->assertDontSee('data-clear-confession-draft');
    }

    public function test_due_publication_is_transactional_and_idempotent(): void
    {
        $this->login();
        $data = $this->payload();
        $this->post(self::URL, $data)->assertRedirect(self::URL)->assertSessionHasNoErrors();
        $this->post(self::URL, $data)->assertRedirect(self::URL);
        $this->post(self::URL, ['title' => 'Changed'] + $data)->assertStatus(409);
        $this->assertDatabaseCount('editorial_calendar', 1);
        $this->assertStringNotContainsString($data['body'], DB::table('editorial_calendar')->value('ciphertext'));
        $this->get(self::URL)->assertOk()->assertSee($data['title'])->assertDontSee($data['body']);
        $this->artisan('lavbe:publish-scheduled')->assertSuccessful();
        $this->assertDatabaseCount('confessions', 0);
        $this->travel(11)->minutes();
        $this->artisan('lavbe:publish-scheduled')->assertSuccessful();
        $this->artisan('lavbe:publish-scheduled')->assertSuccessful();
        $story = Confession::query()->public()->sole();
        $this->assertSame('staff', $story->origin);
        $this->assertSame('en', $story->locale);
        $this->assertFalse((bool) $story->reviews_open);
        $this->assertSame($data['body'], $story->body);
        $this->assertDatabaseHas('editorial_calendar', ['status' => 'published', 'confession_id' => $story->id, 'ciphertext' => null]);
        $this->assertDatabaseHas('moderation_audits', ['target_type' => 'calendar', 'decision' => 'published']);
    }

    public function test_returning_admin_power_never_restores_a_cancelled_queue(): void
    {
        $this->login();
        $this->post(self::URL, $this->payload())->assertRedirect(self::URL);
        $grant = ModeratorGrant::query()->sole();
        $this->login();
        $this->post('/az/moderation/grants/'.$grant->id.'/revoke', [
            'reason' => 'Synthetic removal for calendar test', 'idempotency_key' => bin2hex(random_bytes(16)),
        ])->assertSessionHasNoErrors()->assertRedirect();
        $this->assertDatabaseHas('editorial_calendar', ['grant_id' => $grant->id, 'status' => 'blocked', 'ciphertext' => null]);
        $this->post('/az/moderation/grants', ['access' => '*', 'user_id' => $grant->user_id,
            'reason' => 'Synthetic reactivation for calendar test', 'idempotency_key' => bin2hex(random_bytes(16)),
        ])->assertSessionHasNoErrors()->assertRedirect();
        $this->assertTrue($grant->fresh()->is_active);
        $this->travel(11)->minutes();
        $this->artisan('lavbe:publish-scheduled')->assertSuccessful();
        $this->assertDatabaseCount('confessions', 0);
    }

    public function test_cancel_revocation_expiry_and_decryption_failure_are_closed(): void
    {
        $this->login();
        for ($i = 0; $i < 3; $i++) {
            $this->post(self::URL, $this->payload())->assertRedirect(self::URL);
        }
        $entries = DB::table('editorial_calendar')->orderBy('id')->pluck('id');
        $this->post(self::URL.'/'.$entries[0].'/cancel')->assertRedirect(self::URL);
        $this->assertDatabaseHas('editorial_calendar', ['status' => 'cancelled', 'ciphertext' => null]);
        DB::table('editorial_calendar')->where('id', $entries[1])->update(['ciphertext' => 'bad']);
        $this->travel(11)->minutes();
        foreach (range(1, 3) as $attempt) {
            $this->artisan('lavbe:publish-scheduled')->assertFailed();
        }
        $this->assertDatabaseCount('confessions', 1);
        $this->assertDatabaseHas('editorial_calendar', ['status' => 'blocked', 'attempts' => 3, 'ciphertext' => null]);
        $this->post(self::URL, $this->payload())->assertRedirect(self::URL);
        DB::table('moderator_grants')->update(['is_active' => false]);
        $this->travel(11)->minutes();
        $this->artisan('lavbe:publish-scheduled')->assertSuccessful();
        $this->login();
        $this->post(self::URL, $this->payload())->assertRedirect(self::URL);
        $this->travel(80)->minutes();
        $this->artisan('lavbe:publish-scheduled')->assertSuccessful();
        $this->assertDatabaseCount('confessions', 1);
        $this->assertSame(3, DB::table('editorial_calendar')->where('status', 'blocked')->whereNull('ciphertext')->count());
    }
}
