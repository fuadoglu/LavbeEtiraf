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
        $this->get('/pt-br/confession/'.$story->public_id)->assertOk()->assertDontSee('Exemplo editorial');
    }

    public function test_csv_deduplicates_same_language_bodies_across_previews_and_rechecks_on_publish(): void
    {
        $this->staff();
        $preview = '/az/moderation/bulk-write/preview';
        $publish = '/az/moderation/bulk-write/publish';
        $header = "locale,category,title,body\n";
        $first = ['age_confirmed' => '1', 'csv' => $header."az,work,First,Example text\naz,family,Other title,Example  text\nen,work,English,Example text"];
        $mixed = ['age_confirmed' => '1', 'csv' => $header."az,family,Replacement,Example text\naz,money,Distinct,New text"];
        $older = $this->post($preview, $mixed)->assertOk()->viewData('token');
        $token = $this->post($preview, $first)->assertOk()->assertSee(__('staffflow.duplicate'))->assertViewHas('duplicates', [1 => false])->viewData('token');
        $this->post($publish, ['preview' => $token])->assertCreated()->assertViewHas('count', 2)->assertViewHas('skipped', 1);
        $this->post($publish, ['preview' => $older])->assertCreated()->assertViewHas('count', 1)->assertViewHas('skipped', 1);
        $this->post($publish, ['preview' => $older])->assertOk()->assertViewHas('count', 1)->assertViewHas('skipped', 1);
        $new = $this->post($preview, $mixed)->assertOk()->assertViewHas('duplicates', [0 => true, 1 => true])->viewData('token');
        $this->post($publish, ['preview' => $new])->assertOk()->assertViewHas('count', 0)->assertViewHas('skipped', 2);
        $this->assertDatabaseCount('bulk_import_rows', 3);
        $this->assertDatabaseCount('confessions', 3);
        $this->assertDatabaseCount('moderation_outbox', 3);
        $this->assertDatabaseHas('moderation_audits', ['target_type' => 'staff_bulk_import', 'new_state' => 'skipped']);
    }

    public function test_only_admin_can_confirm_duplicate_exception_and_never_for_hidden_content(): void
    {
        $this->staff('az');
        $preview = '/az/moderation/bulk-write/preview';
        $publish = '/az/moderation/bulk-write/publish';
        $payload = ['age_confirmed' => '1', 'csv' => "locale,category,title,body\naz,work,Title,Example text"];
        $override = ['confirm_reprint' => '1', 'reprint_reason' => 'authorized_reissue'];
        $original = $this->post($preview, $payload)->assertOk()->viewData('token');
        $this->post($publish, ['preview' => $original])->assertCreated();
        $story = Confession::sole();
        $second = $this->post($preview, $payload)->assertOk()->assertDontSee('name="confirm_reprint"', false)->viewData('token');
        $this->post($publish, ['preview' => $second] + $override)->assertNotFound();
        $this->staff();
        $token = $this->post($preview, $payload)->assertOk()->assertSee('name="confirm_reprint"', false)->viewData('token');
        $this->post($publish, ['preview' => $token, 'confirm_reprint' => '1'])->assertUnprocessable()->assertSee(__('staffflow.reprint_reason'));
        $this->post($publish, ['preview' => $token] + $override)->assertCreated()->assertViewHas('count', 1);
        $this->assertDatabaseHas('moderation_audits', ['target_type' => 'staff_bulk_import', 'reason_code' => 'authorized_reissue']);
        $third = $this->post($preview, $payload)->assertOk()->viewData('token');
        $story->update(['status' => 'hidden']);
        $this->post($publish, ['preview' => $third] + $override)->assertOk()->assertViewHas('count', 0);
        $this->assertDatabaseCount('confessions', 2);
        $this->assertDatabaseCount('bulk_import_rows', 2);
        $story->revisions()->delete();
        $this->assertDatabaseCount('bulk_import_rows', 1);
        $this->post($preview, $payload)->assertOk()->assertViewHas('duplicates', [0 => true]);
    }

    public function test_bulk_guide_shows_an_importable_example_for_the_staff_members_allowed_language(): void
    {
        $this->staff('pt-BR');
        $response = $this->get('/az/moderation/bulk-write')->assertOk()
            ->assertSee(__('bulk_guide.guide'))
            ->assertSee('locale,category,title,body')
            ->assertSee('Português', false)
            ->assertSee('dəqiq '.config('moderation.bulk.max_rows').' uydurma etiraf');

        $document = new \DOMDocument;
        @$document->loadHTML('<?xml encoding="UTF-8">'.$response->getContent());
        $xpath = new \DOMXPath($document);
        $example = $xpath->query('//pre[@data-csv-example]')->item(0)->textContent;
        $this->assertSame(1, $xpath->query('//input[@name="languages[]"]')->length);
        $this->assertSame('pt-br', $xpath->query('//input[@name="languages[]"]')->item(0)->getAttribute('value'));
        $this->assertSame(12, $xpath->query('//input[@name="topics[]"]')->length);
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
            foreach (['bulk_guide.guide', 'bulk_guide.prompt', 'bulk_plan.count_min', 'bulk_plan.duplicate', 'bulk_plan.refresh'] as $key) {
                $this->assertTrue(app('translator')->hasForLocale($key, $locale['code']));
            }
            $response = $this->get('/'.$locale['segment'].'/moderation/bulk-write')->assertOk()
                ->assertSee(__('bulk_guide.guide', [], $locale['code']));
            $document = new \DOMDocument;
            @$document->loadHTML('<?xml encoding="UTF-8">'.$response->getContent());
            $xpath = new \DOMXPath($document);
            $prompt = $xpath->query('//textarea[@data-bulk-prompt]')->item(0)->textContent;
            $this->assertStringContainsString('locale,category,title,body', $prompt);
            $this->assertStringContainsString($locale['native'], $prompt);
            $this->assertStringNotContainsString('{pairs}', $prompt);
        }
    }

    public function test_bulk_plan_can_be_refreshed_without_javascript_or_a_csv_upload(): void
    {
        $this->staff();
        $this->get('/az/moderation/bulk-write')->assertOk()
            ->assertSee('name="intent" value="plan" formnovalidate', false);
        $response = $this->post('/az/moderation/bulk-write/preview', [
            'intent' => 'plan', 'import_mode' => 'planned',
            'languages' => ['az', 'en'], 'topics' => ['family', 'work'], 'total' => '6',
        ])->assertOk()->assertSee('dəqiq 6 uydurma etiraf')
            ->assertSee('en,family,')->assertSee('az,work,')->assertViewMissing('token');
        $this->assertSame(['en', 'az'], $response->viewData('selection')['languages']);
        $this->assertDatabaseCount('confessions', 0);
    }

    public function test_planned_bulk_preview_verifies_the_pairs_and_preserves_the_plan_through_edit_and_publish(): void
    {
        $this->staff();
        $csv = "locale,category,title,body\n";
        $pairs = [];
        foreach (['pt-br', 'az'] as $locale) {
            foreach (['family', 'work', 'everyday'] as $category) {
                $expected = $locale === 'pt-br' && $category === 'family' ? 5 : 4;
                $pairs[] = [$locale, $category, $expected];
                for ($i = 0; $i < $expected; $i++) {
                    $csv .= "$locale,$category,Test $i,\"$locale, $category, \"\"$i\"\"\"\n";
                }
            }
        }
        $data = [
            'import_mode' => 'planned', 'languages' => ['az', 'pt-br'], 'topics' => ['everyday', 'work', 'family'],
            'total' => 25, 'age_confirmed' => 1, 'csv' => $csv,
        ];
        $preview = $this->post('/az/moderation/bulk-write/preview', $data)->assertOk()->assertSee('Gözlənilən')->assertSee('Faktiki');
        $this->assertSame($pairs, $preview->viewData('pairs'));
        $this->assertCount(25, $preview->viewData('rows'));
        $this->assertSame('pt-br, family, "0"', $preview->viewData('rows')[0]['body']);
        $token = $preview->viewData('token');
        $this->assertDatabaseCount('confessions', 0);
        $edited = $this->post('/az/moderation/bulk-write/publish', ['preview' => $token, 'intent' => 'edit'])->assertOk();
        $this->assertSame('planned', $edited->viewData('importMode'));
        $this->assertSame(['pt-br', 'az'], $edited->viewData('selection')['languages']);
        $this->assertStringStartsWith("locale,category,title,body\n", $edited->viewData('csv'));
        $this->post('/az/moderation/bulk-write/preview', array_replace($data, ['csv' => $edited->viewData('csv')]))->assertOk();
        $this->post('/az/moderation/bulk-write/publish', ['preview' => $token])->assertCreated();
        $this->post('/az/moderation/bulk-write/publish', ['preview' => $token])->assertOk();
        $this->assertDatabaseCount('confessions', 25);
        $story = Confession::query()->where('locale', 'az')->firstOrFail();
        $this->get('/az/confession/'.$story->public_id)->assertOk()->assertDontSee('Redaksiya nümunəsi');
        $this->get('/az')->assertOk()->assertDontSee('Redaksiya nümunəsi');
    }

    public function test_planned_bulk_explains_bad_fields_duplicate_bodies_and_distribution_before_any_publication(): void
    {
        $this->staff('az');
        $url = '/az/moderation/bulk-write/preview';
        $header = "locale,category,title,body\n";
        $input = ['import_mode' => 'planned', 'languages' => ['az'], 'topics' => ['family', 'work'], 'total' => 2, 'age_confirmed' => 1];

        $this->post($url, array_replace($input, ['total' => 1, 'csv' => $header."az,family,A,One\n"]))
            ->assertUnprocessable()->assertSee('Bu seçimlər üçün ən azı 2 etiraf lazımdır.');
        $this->post($url, $input + ['csv' => $header."az,family,A,One\naz,family,B,Two\n"])
            ->assertUnprocessable()->assertSee('az · work üçün 1 sətir gözlənilir, 0 sətir var.');
        $this->post($url, $input + ['csv' => $header."az,family,A,One\n"])
            ->assertUnprocessable()->assertSee('Paket üçün 2 sətir gözlənilir, 1 sətir var.');
        $this->post($url, $input + ['csv' => $header."az,family,A,Same body\naz,work,B,Same  body\n"])
            ->assertUnprocessable()->assertSee('Sətir 2 — Mətn 1 nömrəli sətirdə təkrarlanır.');
        $this->post($url, $input + ['csv' => $header.'az,family,'.str_repeat('a', 121).",One\ntr,work,B,Two\n"])
            ->assertUnprocessable()->assertSee('Sətir 1 — title ən çox 120 simvol ola bilər.')
            ->assertSee('Sətir 2 — locale üçün kod yanlışdır və ya icazə verilmir.');
        $this->post($url, $input + ['csv' => $header."az,family,,One\naz,work,B,\n"])
            ->assertUnprocessable()->assertSee('Sətir 1 — title boş ola bilməz.')->assertSee('Sətir 2 — body boş ola bilməz.');
        $this->post($url, $input + ['csv' => "locale,category,title,body,author\naz,family,A,One,\naz,work,B,Two,\n"])
            ->assertUnprocessable()->assertSee('CSV-nin ilk sətri belə olmalıdır — locale,category,title,body');
        $this->post($url, array_replace($input, ['languages' => ['tr'], 'csv' => $header."tr,family,A,One\ntr,work,B,Two\n"]))
            ->assertUnprocessable()->assertSee('Ən azı bir icazəli dil və bir kateqoriya seç.')->assertViewMissing('token');
        $this->assertDatabaseCount('confessions', 0);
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
        $target = User::factory()->create(['staff_enrolled_at' => now()]);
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
