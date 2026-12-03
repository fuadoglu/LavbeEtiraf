<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\User;
use App\Support\Lavbe\LocaleRegistry;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Tests\TestCase;

class ModerationCompletionTest extends TestCase
{
    use RefreshDatabase;

    private function staff(string $locale = '*'): User
    {
        $user = User::factory()->create();
        ModeratorGrant::query()->create(['user_id' => $user->id, 'role' => $locale === '*' ? 'admin' : 'moderator', 'locale' => $locale, 'reason' => 'Synthetic']);
        ModeratorMfa::query()->create(['user_id' => $user->id, 'confirmed_at' => now()]);
        $this->actingAs($user)->withSession(['moderator.mfa_user_id' => $user->id, 'moderator.mfa_verified_at' => time()]);

        return $user;
    }

    public function test_csv_preview_then_atomic_publication_preserves_language_owner_and_replay(): void
    {
        $admin = $this->staff();
        $csv = "locale,category,title,body,author\npt-br,family,Título,\"Linha 1\nLinha, 2\",\naz,work,Başlıq,Mətn,";
        $preview = $this->post('/az/moderation/bulk-write/preview', [
            'csv_file' => UploadedFile::fake()->createWithContent('sample.csv', "\xEF\xBB\xBF".$csv),
            'age_confirmed' => '1',
        ])->assertOk()->assertHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
        $token = $preview->viewData('token');
        $this->assertDatabaseCount('confessions', 0);
        $edited = $this->post('/az/moderation/bulk-write/publish', ['preview' => $token, 'intent' => 'edit'])
            ->assertOk()->assertSee('Linha, 2')->viewData('csv');
        $this->assertStringContainsString("\npt-br,family,", $edited);
        $this->post('/az/moderation/bulk-write/preview', ['csv' => $edited, 'age_confirmed' => 1])->assertOk();
        $this->assertDatabaseCount('confessions', 0);
        $this->post('/az/moderation/bulk-write/publish', ['preview' => $token])->assertCreated();
        $this->post('/az/moderation/bulk-write/publish', ['preview' => $token])->assertOk();
        $this->assertDatabaseCount('confessions', 2);
        $this->assertDatabaseCount('moderation_outbox', 2);
        $this->assertDatabaseHas('confession_ownerships', ['user_id' => $admin->id]);
        $this->assertDatabaseHas('moderation_audits', ['target_type' => 'staff_bulk_import']);
        $this->assertSame(2, Confession::query()->distinct()->count('author_alias'));
        $story = Confession::query()->where('locale', 'pt-BR')->sole();
        $this->assertSame("Linha 1\nLinha, 2", $story->body);
        $this->get('/pt-br/confession/'.$story->public_id)->assertOk();
    }

    public function test_bulk_guide_shows_an_importable_example_for_the_staff_members_allowed_language(): void
    {
        $this->staff('pt-BR');
        $response = $this->get('/az/moderation/bulk-write')->assertOk()
            ->assertSee(__('bulk_guide.guide'))
            ->assertSee('locale,category,title,body')
            ->assertSee('pt-br · Português', false)
            ->assertSee('dəqiq '.config('moderation.bulk.max_rows').' uydurma etiraf');

        $document = new \DOMDocument;
        @$document->loadHTML('<?xml encoding="UTF-8">'.$response->getContent());
        $xpath = new \DOMXPath($document);
        $example = $xpath->query('//pre[@data-csv-example]')->item(0)->textContent;
        $this->assertSame(1, $xpath->query('//select[@data-bulk-locale]/option')->length);
        $this->assertSame(12, $xpath->query('//select[@data-bulk-category]/option')->length);
        $this->assertStringStartsWith("locale,category,title,body\npt-br,family,", $example);

        $preview = $this->post('/az/moderation/bulk-write/preview', ['csv' => $example, 'age_confirmed' => 1])->assertOk();
        $row = $preview->viewData('rows')[0];
        $this->assertSame('pt-BR', $row['locale']);
        $this->assertSame(__('bulk_guide.sample_body', [], 'pt-BR'), $row['body']);
        $this->assertNull($row['author_display_name']);
        $this->assertDatabaseCount('confessions', 0);
    }

    public function test_bulk_guide_is_localized_and_has_a_resolved_prompt_in_all_interfaces(): void
    {
        $this->staff();
        foreach (app(LocaleRegistry::class)->all() as $locale) {
            foreach (['guide', 'prompt', 'prompt_steps', 'sample_body', 'fields.author'] as $key) {
                $this->assertTrue(app('translator')->hasForLocale('bulk_guide.'.$key, $locale['code']));
            }
            $response = $this->get('/'.$locale['segment'].'/moderation/bulk-write')->assertOk()
                ->assertSee(__('bulk_guide.guide', [], $locale['code']));
            $document = new \DOMDocument;
            @$document->loadHTML('<?xml encoding="UTF-8">'.$response->getContent());
            $xpath = new \DOMXPath($document);
            $prompt = $xpath->query('//textarea[@data-bulk-prompt]')->item(0)->textContent;
            $this->assertStringContainsString('locale,category,title,body', $prompt);
            $this->assertStringContainsString($locale['native'], $prompt);
            $this->assertStringNotContainsString('{locale}', $prompt);
        }
    }

    public function test_bulk_rejects_invalid_or_disallowed_rows_and_rechecks_revoked_grants(): void
    {
        $moderator = $this->staff('az');
        $grant = ModeratorGrant::query()->where('user_id', $moderator->id)->sole();
        $extra = ModeratorGrant::query()->create(['user_id' => $moderator->id, 'role' => 'moderator', 'locale' => 'en', 'reason' => 'Synthetic']);
        $header = "locale,category,title,body\n";
        $this->post('/az/moderation/bulk-write/preview', ['csv' => $header.'tr,family,Title,Body', 'age_confirmed' => 1])->assertUnprocessable();
        $this->post('/az/moderation/bulk-write/preview', ['csv' => $header.'az,family,Title,"unclosed', 'age_confirmed' => 1])->assertUnprocessable();
        $preview = $this->post('/az/moderation/bulk-write/preview', [
            'csv' => $header."az,family,Başlıq,Mətn\nen,family,Title,Body", 'age_confirmed' => 1,
        ])->assertOk();
        $token = $preview->viewData('token');
        $extra->update(['is_active' => false]);
        $this->post('/az/moderation/bulk-write/publish', ['preview' => $token])->assertNotFound();
        $this->assertDatabaseCount('confessions', 0);
        $this->assertTrue($grant->fresh()->is_active);
    }

    public function test_bulk_rolls_back_a_prior_row_when_later_storage_fails(): void
    {
        $this->staff();
        $preview = $this->post('/az/moderation/bulk-write/preview', [
            'csv' => "locale,category,title,body\naz,family,First,Text\naz,family,Second,Failure",
            'age_confirmed' => 1,
        ])->assertOk();

        $dispatcher = clone Confession::getEventDispatcher();
        $writes = 0;
        Confession::creating(function () use (&$writes): void {
            if (++$writes === 2) {
                throw new QueryException('synthetic', 'second write', [], new \RuntimeException('Synthetic failure'));
            }
        });
        try {
            $this->post('/az/moderation/bulk-write/publish', ['preview' => $preview->viewData('token')])
                ->assertServiceUnavailable();
        } finally {
            Confession::setEventDispatcher($dispatcher);
        }

        $this->assertSame(2, $writes);
        $this->assertDatabaseCount('confessions', 0);
        $this->assertDatabaseCount('moderation_audits', 0);
        $this->assertDatabaseCount('moderation_outbox', 0);
    }

    public function test_owner_can_see_review_and_submit_a_new_revision_then_publish_with_category(): void
    {
        $data = [
            'title' => 'Synthetic revision test', 'body' => 'First version',
            'age_confirmed' => 1, 'remember_device' => 1, 'idempotency_key' => str_repeat('x', 43),
        ];
        $submitted = $this->post('/az/write', $data)->assertCreated();
        $story = Confession::query()->sole();
        $device = $submitted->getCookie('lavbe_device');
        $staff = $this->staff();
        $post = '/az/moderation/confessions/'.$story->id.'/decision';
        $this->post($post, [
            'decision' => 'request_changes', 'reason_code' => 'privacy', 'author_message' => 'Private revision request',
            'expected_lock_version' => 1, 'revision_id' => $story->revisions()->sole()->id, 'idempotency_key' => str_repeat('a', 32),
        ])->assertRedirect();
        auth()->logout();
        $this->withCookie('lavbe_device', $device->getValue());
        $owner = '/az/my/'.$story->public_id;
        $this->get($owner)->assertOk()->assertSee('Private revision request');
        $this->post($owner.'/revision', ['expected_lock_version' => 2, 'title' => $data['title'], 'body' => 'Second version'])->assertRedirect();
        $this->post($owner.'/revision', ['expected_lock_version' => 2, 'title' => $data['title'], 'body' => 'Stale'])->assertConflict();
        $this->assertSame('First version', $story->revisions()->where('revision', 1)->sole()->body);
        $this->actingAs($staff)->withSession(['moderator.mfa_user_id' => $staff->id, 'moderator.mfa_verified_at' => time()]);
        $this->post($post, [
            'decision' => 'approve', 'reason_code' => 'acceptable', 'category_key' => 'family',
            'expected_lock_version' => 3, 'revision_id' => $story->revisions()->where('revision', 2)->sole()->id,
            'idempotency_key' => str_repeat('b', 32),
        ])->assertRedirect();
        $this->assertDatabaseHas('confessions', ['id' => $story->id, 'status' => 'public', 'category_key' => 'family', 'body' => 'Second version']);
        $this->assertSame(3, $story->revisions()->count());
    }

    public function test_grant_uses_canonical_locale_and_republish_is_in_review_queue(): void
    {
        $admin = $this->staff();
        $target = User::factory()->create();
        $this->post('/az/moderation/grants', [
            'user_id' => $target->id, 'role' => 'moderator', 'locale' => 'pt-br', 'reason' => 'Synthetic grant verification',
            'idempotency_key' => str_repeat('d', 32),
        ])->assertRedirect();
        $this->assertDatabaseHas('moderator_grants', ['user_id' => $target->id, 'locale' => 'pt-BR']);
        $story = Confession::factory()->create(['locale' => 'az', 'title' => 'Published fixture']);
        $story->update(['status' => 'withdrawn', 'republish_requested_at' => now()]);
        $story->revisions()->create(['revision' => 2, 'title' => 'Synthetic republication', 'body' => 'Previous owner text', 'status' => 'pending']);
        $this->post('/az/moderation/search', ['q' => 'republication'])->assertOk()->assertSee('Synthetic republication');
        $this->get('/az/moderation?state=withdrawn')->assertOk()->assertSee('Synthetic republication');
        $this->get('/az/moderation/audit?type=moderator_grant')->assertOk()->assertSee((string) $admin->id);
    }
}
