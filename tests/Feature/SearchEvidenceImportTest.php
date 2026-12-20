<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\User;
use App\Support\Search\EvidenceImport;
use App\Support\Search\EvidenceStore;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

final class SearchEvidenceImportTest extends TestCase
{
    use RefreshDatabase;

    private const GROWTH = '/en/moderation/growth';

    private const PREVIEW = self::GROWTH.'/evidence/preview';

    private const CONFIRM = self::GROWTH.'/evidence/confirm';

    private const SITE = 'https://reader.example.test';

    private const AT = '2026-11-10T09:30:00Z';

    private Confession $story;

    private string $url;

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
        Http::fake();
        $this->travelTo(now()->setDate(2026, 11, 10)->setTime(10, 0));
        config(['app.url' => self::SITE, 'moderation.local_skip_mfa' => false]);
        $this->story = Confession::factory()->create([
            'locale' => 'pt-BR', 'title' => 'Synthetic private preview marker',
            'body' => 'Synthetic body must not occur in reports',
            'published_at' => now()->subHours(2), 'public_updated_at' => now()->subHour(),
        ]);
        $this->story->refresh();
        $this->url = self::SITE.'/pt-br/confession/'.$this->story->public_id;
    }

    private function staff(string $role = 'admin'): User
    {
        $user = User::factory()->create();
        ModeratorGrant::query()->create(['user_id' => $user->id, 'role' => $role,
            'locale' => $role === 'admin' ? '*' : 'en', 'reason' => 'Synthetic evidence test']);
        ModeratorMfa::query()->create(['user_id' => $user->id, 'confirmed_at' => now()]);
        $this->actingAs($user)->withSession($this->verifiedStaffSession($user));
        session()->save();
        $this->withCookie(config('session.cookie'), session()->getId());

        return $user;
    }

    private function row(array $change = []): string
    {
        return implode(',', array_replace(['engine' => 'naver', 'locale' => 'pt-BR', 'url' => $this->url,
            'signal' => 'indexed', 'observed_at' => self::AT, 'value' => ''], $change));
    }

    private function csv(array $rows): string
    {
        return implode(',', EvidenceImport::COLUMNS)."\n".implode("\n", $rows)."\n";
    }

    private function upload(string $csv, string $name = 'synthetic.csv'): TestResponse
    {
        return $this->post(self::PREVIEW, ['evidence_file' => UploadedFile::fake()->createWithContent($name, $csv)]);
    }

    private function preview(array $rows): string
    {
        $this->upload($this->csv($rows))->assertStatus(303)->assertSessionMissing('evidence_error')
            ->assertSessionHas('evidence_preview');

        return session('evidence_preview');
    }

    private function confirm(string $token): TestResponse
    {
        return $this->post(self::CONFIRM, ['evidence_preview' => $token, 'evidence_verified' => '1']);
    }

    public function test_preview_attestation_normalization_replay_and_private_audit(): void
    {
        $user = $this->staff();
        $rows = [
            $this->row(['engine' => '"naver"', 'observed_at' => '2026-11-10T13:30:00+04:00']),
            $this->row(),
            $this->row(['engine' => 'yahoo_japan', 'signal' => 'clicks', 'value' => '7']),
            $this->row(['engine' => 'duckduckgo', 'signal' => 'observed']),
        ];
        $this->upload("\xef\xbb\xbf".str_replace("\n", "\r\n", $this->csv($rows)))
            ->assertStatus(303)->assertSessionHas('evidence_preview');
        $token = session('evidence_preview');
        $this->assertStringNotContainsString($this->url, json_encode(session()->all(), JSON_THROW_ON_ERROR));
        $this->assertDatabaseCount('search_evidence', 0);
        $this->get(self::GROWTH)->assertOk()->assertSee($this->url)
            ->assertSee('name="evidence_verified"', false)->assertSee('2026-11-10T09:30:00+00:00')
            ->assertDontSee($this->story->title)->assertDontSee($this->story->body);
        $this->post(self::CONFIRM, ['evidence_preview' => $token])->assertSessionHas('evidence_error')
            ->assertSessionHas('evidence_preview');
        $this->assertDatabaseCount('search_evidence', 0);
        $this->post(self::CONFIRM, [
            'evidence_preview' => $token, 'evidence_verified' => '1', 'source' => 'api', 'engine' => 'google', 'value' => '900',
        ])->assertStatus(303)->assertSessionHas('evidence_success', __('evidence.import_saved', ['saved' => 3, 'duplicates' => 1]));
        $this->assertDatabaseCount('search_evidence', 3);
        $this->assertDatabaseHas('search_evidence', ['confession_id' => $this->story->id, 'engine' => 'naver',
            'source' => 'operator', 'signal' => 'indexed', 'site_key' => EvidenceStore::siteKey(),
            'observed_at' => '2026-11-10 09:30:00', 'public_revision_id' => $this->story->public_revision_id]);
        $this->assertDatabaseHas('search_evidence', ['engine' => 'yahoo_japan', 'signal' => 'clicks', 'value' => 7]);
        $this->assertDatabaseMissing('search_evidence', ['engine' => 'google']);
        $this->confirm($token)->assertSessionHas('evidence_error');
        $this->confirm($this->preview($rows))->assertSessionHas('evidence_success',
            __('evidence.import_saved', ['saved' => 0, 'duplicates' => 4]));
        $this->assertDatabaseCount('search_evidence', 3);
        $audit = DB::table('moderation_audits')->where('actor_user_id', $user->id)->where('target_key', 'growth_search')->get();
        $this->assertCount(1, $audit);
        $this->assertStringNotContainsString($this->story->public_id, $audit->toJson());
        $this->assertStringNotContainsString($this->story->body, $audit->toJson());
        Http::assertNothingSent();
    }

    public function test_rejects_untrusted_or_private_urls_formulae_bad_dates_and_malformed_files_as_one_unit(): void
    {
        $this->staff();
        $hidden = Confession::factory()->create(['locale' => 'pt-BR', 'status' => 'hidden']);
        $private = self::SITE.'/pt-br/my/device';
        $changes = [
            ['url' => $private], ['url' => self::SITE.'/az/confession/'.$this->story->public_id],
            ['url' => str_replace('https:', 'http:', $this->url)],
            ['url' => str_replace('reader.', 'reader.example.test@other.', $this->url)],
            ['url' => str_replace('reader.', 'attacker.', $this->url)],
            ['url' => str_replace($this->story->public_id, $hidden->public_id, $this->url)],
            ['url' => $this->url.'?q=test'], ['url' => $this->url.'#fragment'],
            ['locale' => 'pt-br'], ['locale' => 'az'], ['engine' => 'not-a-provider'],
            ['engine' => '=HYPERLINK("unsafe")'], ['locale' => '@cmd'], ['signal' => '+SUM(2)'],
            ['signal' => 'clicks', 'value' => '-1'], ['signal' => 'clicks', 'value' => '999999999999999999999'],
            ['signal' => 'clicks', 'value' => '"=2+2"'], ['value' => '1'], ['engine' => "\tformula"],
            ['observed_at' => '2026-11-10T09:00:00'], ['observed_at' => '2026-11-10T08:59:59Z'],
            ['observed_at' => '2026-11-10T10:00:01Z'], ['observed_at' => '2026-11-10T10:00:00+19:00'],
            ['observed_at' => '2026-02-30T01:00:00Z'], ['observed_at' => '2026-11-10T09:30:00-00:00'],
            ['signal' => 'excluded'],
        ];
        foreach ($changes as $i => $bad) {
            $res = $this->upload($this->csv([$this->row(), $this->row($bad)]));
            $this->assertTrue(session()->has('evidence_error'), 'Invalid case '.$i);
            $res->assertStatus(303)->assertSessionHas('evidence_error', __('evidence.import_row', ['row' => 3]))
                ->assertSessionMissing('evidence_preview')->assertSessionMissing('_old_input');
        }
        foreach (["\xff".$this->csv([$this->row()]), $this->csv([]), 'engine,secret'."\n".$this->row(),
            $this->csv([$this->row().',extra']), $this->csv(['"'.$this->row()])] as $bad) {
            $this->upload($bad)->assertSessionHas('evidence_error')->assertSessionMissing('evidence_preview');
        }
        $this->upload($this->csv([$this->row()]), 'input.txt')->assertSessionHas('evidence_error');
        $this->assertStringNotContainsString($private, json_encode(session()->all(), JSON_THROW_ON_ERROR));
        $this->assertDatabaseCount('search_evidence', 0);
        Http::assertNothingSent();
    }

    public function test_byte_and_row_limits_include_duplicates(): void
    {
        $this->staff();
        $csv = $this->csv([$this->row()]);
        config(['seo.evidence.import_rows' => 1, 'seo.evidence.import_bytes' => strlen($csv)]);
        $this->preview([$this->row()]);
        config(['seo.evidence.import_bytes' => strlen($csv) - 1]);
        $this->upload($csv)->assertSessionHas('evidence_error');
        config(['seo.evidence.import_bytes' => strlen($csv) * 3]);
        $this->upload($this->csv([$this->row(), $this->row()]))->assertSessionHas('evidence_error');
        $this->assertDatabaseCount('search_evidence', 0);
    }

    public function test_preview_is_bound_to_the_site_actor_session_locale_and_expiry(): void
    {
        $user = $this->staff();
        $token = $this->preview([$this->row()]);
        $this->confirm('invalid')->assertSessionHas('evidence_error');
        config(['app.url' => 'https://elsewhere.example.test']);
        $this->confirm($token)->assertSessionHas('evidence_error');
        config(['app.url' => self::SITE]);
        $this->post('/az/moderation/growth/evidence/confirm', ['evidence_preview' => $token, 'evidence_verified' => '1'])
            ->assertSessionHas('evidence_error');
        $this->staff();
        $this->confirm($token)->assertSessionHas('evidence_error');
        $this->actingAs($user)->withSession($this->verifiedStaffSession($user));
        session()->migrate();
        session()->save();
        $this->withCookie(config('session.cookie'), session()->getId());
        $this->confirm($token)->assertSessionHas('evidence_error');
        $later = $this->preview([$this->row()]);
        $this->travel(config('seo.evidence.preview_minutes') + 1)->minutes();
        $this->withSession($this->verifiedStaffSession($user));
        session()->save();
        $this->confirm($later)->assertSessionHas('evidence_error');
        $this->assertDatabaseCount('search_evidence', 0);
    }

    public function test_visibility_version_or_revision_changed_after_preview_blocks_the_batch(): void
    {
        $this->staff();
        $second = Confession::factory()->create(['locale' => 'pt-BR', 'published_at' => now()->subHour()]);
        $rows = [$this->row(), $this->row(['url' => self::SITE.'/pt-br/confession/'.$second->public_id])];
        $token = $this->preview($rows);
        $second->increment('visibility_version');
        $this->confirm($token)->assertSessionHas('evidence_error');
        $token = $this->preview($rows);
        $revision = $second->revisions()->create(['revision' => 2, 'title' => 'New title', 'body' => 'Synthetic edit',
            'category_key' => $second->category_key, 'status' => 'approved']);
        $second->forceFill(['public_revision_id' => $revision->id])->save();
        $this->confirm($token)->assertSessionHas('evidence_error');
        $token = $this->preview($rows);
        $second->update(['status' => 'withdrawn']);
        $this->confirm($token)->assertSessionHas('evidence_error');
        $this->assertDatabaseCount('search_evidence', 0);
        $this->assertDatabaseCount('moderation_audits', 0);
    }

    public function test_preview_never_displays_a_url_withdrawn_between_validation_and_rendering(): void
    {
        $this->staff();
        $token = $this->preview([$this->row()]);
        $this->story->update(['status' => 'withdrawn']);
        $this->get(self::GROWTH)->assertOk()->assertSee(__('evidence.import_expired'))
            ->assertDontSee($this->url)->assertDontSee('name="evidence_verified"', false);
        $this->confirm($token)->assertSessionHas('evidence_error');
        $this->assertDatabaseCount('search_evidence', 0);
        Http::assertNothingSent();
    }

    public function test_conflict_at_confirmation_rolls_back_all_rows_and_audit(): void
    {
        $this->staff();
        $token = $this->preview([$this->row(['engine' => 'bing']), $this->row(['signal' => 'clicks', 'value' => '7'])]);
        app(EvidenceStore::class)->record($this->story, 'naver', 'clicks', 'operator', new \DateTimeImmutable(self::AT), 8);
        $this->confirm($token)->assertSessionHas('evidence_error');
        $this->assertDatabaseCount('search_evidence', 1);
        $this->assertDatabaseMissing('search_evidence', ['engine' => 'bing']);
        $this->assertDatabaseCount('moderation_audits', 0);
    }

    public function test_both_steps_require_admin_authorization_and_recent_mfa(): void
    {
        $this->staff('moderator');
        foreach ([self::PREVIEW, self::CONFIRM] as $path) {
            $this->post($path)->assertNotFound();
        }
        $admin = $this->staff();
        $this->withSession(array_merge($this->verifiedStaffSession($admin), [
            'moderator.mfa_verified_at' => now()->subSeconds(config('moderation.mfa_fresh_seconds') + 1)->timestamp,
        ]));
        session()->save();
        foreach ([self::PREVIEW, self::CONFIRM] as $path) {
            $this->post($path)->assertStatus(303)->assertRedirect(route('moderation.mfa.challenge', ['locale' => 'en']));
        }
        $this->assertDatabaseCount('search_evidence', 0);
    }
}
