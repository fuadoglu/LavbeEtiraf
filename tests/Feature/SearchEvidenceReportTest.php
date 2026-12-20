<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\User;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Moderation\StaffDestination;
use App\Support\Search\EvidenceReport;
use App\Support\Search\EvidenceStore;
use App\Support\Search\SearchConsoleClient;
use App\Support\Search\SearchInsights;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class SearchEvidenceReportTest extends TestCase
{
    use RefreshDatabase;

    private const PAGE = '/en/moderation/growth';

    private const EXPORT = self::PAGE.'/evidence/export';

    private function staff(string $role = 'admin'): User
    {
        $user = User::factory()->create();
        ModeratorGrant::create(['user_id' => $user->id, 'role' => $role, 'locale' => $role === 'admin' ? '*' : 'en', 'reason' => 'Synthetic reporting test']);
        ModeratorMfa::create(['user_id' => $user->id, 'confirmed_at' => now()]);
        $this->actingAs($user)->withSession($this->verifiedStaffSession($user));

        return $user;
    }

    private function story(string $language = 'pt-BR'): Confession
    {
        return Confession::factory()->create(['locale' => $language, 'published_at' => now()->subDays(10)])->refresh();
    }

    public function test_report_and_csv_only_expose_verified_current_public_versions(): void
    {
        $this->staff();
        Http::fake();
        $one = $this->story();
        $two = $this->story('tr');
        $store = app(EvidenceStore::class);
        $store->record($one, 'naver', 'indexed', 'operator', now()->subDays(5));
        $store->record($one, 'naver', 'excluded', 'operator', now()->subDays(3));
        $store->record($one, 'naver', 'clicks', 'operator', now()->subDays(2), 11);
        $store->record($one, 'bing', 'crawled', 'api', now()->subDays(4));
        $store->record($two, 'yandex', 'indexed', 'api', now()->subDay());
        $this->get(self::PAGE)->assertOk()->assertDontSee($one->public_id)->assertDontSee($one->body);
        $query = '?language=pt-BR&category=family&engine=naver&details=1&version='.$one->visibility_version;
        $page = $this->get(self::PAGE.$query)->assertOk()->assertSee('/pt-br/confession/'.$one->public_id)->assertDontSee($two->public_id);
        $this->assertSame(['clicks', 'excluded'], $page->viewData('observations')['groups']->pluck('signal')->all());
        $response = $this->post(self::EXPORT.$query)->assertOk()->assertDownload('search-observations.csv');
        $this->assertStringContainsString('no-store', $response->headers->get('Cache-Control'));
        $csv = $response->streamedContent();
        $this->assertStringContainsString('naver,operator,attested,pt-BR,family,', $csv);
        $this->assertStringContainsString(',excluded,', $csv);
        foreach ([$two->public_id, $one->title, $one->author_alias, $one->body, ',indexed,', 'bing,', 'yandex,'] as $forbidden) {
            $this->assertStringNotContainsString($forbidden, $csv);
        }
        $this->assertStringNotContainsString($one->public_id, $this->post(self::EXPORT.$query.'&signal=indexed')->streamedContent());
        $historical = $this->post(self::EXPORT.$query.'&to='.now()->subDays(4)->toDateString())->streamedContent();
        $this->assertStringContainsString(',indexed,', $historical);
        $this->assertStringNotContainsString(',excluded,', $historical);
        $two->update(['status' => 'hidden']);
        $one->increment('visibility_version');
        $this->assertSame(1, substr_count($this->post(self::EXPORT)->streamedContent(), "\r\n"));
        Http::assertNothingSent();
    }

    public function test_google_history_uses_only_real_measurements_of_the_correct_property(): void
    {
        $story = $this->story();
        $site = app(SearchConsoleClient::class)->siteKey();
        $check = fn ($pass, $age, $crawl) => SearchInsights::record($site, [$story->id => [$story->visibility_version,
            ['indexed' => $pass, 'reason' => $pass ? null : 'excluded', 'last_crawled_at' => now()->subDays($crawl)->toDateTimeString()], now()->subDays($age)]]);
        $this->assertTrue($check(true, 6, 11));
        $this->assertTrue($check(false, 4, 5));
        $this->assertTrue($check(true, 1, 2));
        $report = app(EvidenceReport::class);
        $current = collect($report->export(['engine' => 'google']));
        $this->assertEqualsCanonicalizing(['indexed', 'crawled'], $current->pluck('signal')->all());
        $prior = collect($report->export(['engine' => 'google', 'to' => now()->subDays(4)->toDateString()]));
        $this->assertEqualsCanonicalizing(['excluded', 'crawled'], $prior->pluck('signal')->all());
        $first = collect($report->export(['engine' => 'google', 'to' => now()->subDays(6)->toDateString()]));
        $this->assertSame(['indexed'], $first->pluck('signal')->all());
        config(['services.search_console.property' => 'sc-domain:unrelated.invalid']);
        $this->assertCount(0, $report->export([]));
    }

    public function test_admin_fresh_mfa_and_explicit_export_limit_are_required(): void
    {
        $this->staff('moderator');
        $this->post(self::EXPORT)->assertNotFound();
        $admin = $this->staff();
        $this->withSession(['moderator.mfa_verified_at' => now()->subSeconds(config('moderation.mfa_fresh_seconds') + 1)->timestamp]);
        $this->get(self::PAGE)->assertRedirect('/en/moderation/mfa/challenge');
        $this->post(self::EXPORT.'?engine=bing&unsafe=bad')->assertStatus(303)->assertRedirect('/en/moderation/mfa/challenge');
        $this->assertSame(self::PAGE.'?engine=bing', session(StaffDestination::SESSION_KEY)['url']);
        $this->withSession($this->verifiedStaffSession($admin));
        foreach (['engine[]=bing', 'category=bogus', 'version=1e2', 'to=2025-02-31', 'from=2026-01-01&to=2025-12-31', 'signal[]=bad', 'details=2', 'observations_page=-1', 'problem=other'] as $bad) {
            $this->post(self::EXPORT.'?'.$bad)->assertNotFound();
        }
        $story = $this->story();
        $store = app(EvidenceStore::class);
        $store->record($story, 'bing', 'crawled', 'api', now()->subDays(2));
        $store->record($story, 'naver', 'observed', 'operator', now()->subDay());
        config(['seo.evidence.export_rows' => 1]);
        $this->post(self::EXPORT)->assertStatus(422);
        $this->post(self::EXPORT.'?engine=bing')->assertOk();
        $admin->moderatorGrants()->update(['is_active' => false]);
        $this->post(self::EXPORT)->assertNotFound();
    }

    public function test_locale_keys_day_flags_pagination_and_issue_filters(): void
    {
        $this->staff();
        $reference = trans('evidence', [], 'en');
        foreach (app(LocaleRegistry::class)->all() as $lang) {
            $text = app('translator')->get('evidence', [], $lang['code'], false);
            $this->assertSame(array_keys($reference), array_keys($text));
            foreach ($reference as $key => $english) {
                preg_match_all('/:[a-z]+/', $english, $from);
                preg_match_all('/:[a-z]+/', $text[$key], $to);
                $this->assertEqualsCanonicalizing($from[0], $to[0], $key.' '.$lang['code']);
            }
        }
        $day = now('America/Los_Angeles')->subDays(10);
        DB::table('growth_search_performance')->insert(['site_key' => app(SearchConsoleClient::class)->siteKey(), 'locale' => 'pt-BR', 'period' => $day->toDateString(),
            'clicks' => 2, 'impressions' => 8, 'position' => 1.5, 'fetched_at' => now(), 'incomplete' => true]);
        $store = app(EvidenceStore::class);
        foreach (['indexed', 'crawled'] as $signal) {
            $store->record($this->story(), 'yandex', $signal, 'api', now()->subDay());
        }
        config(['seo.evidence.per_page' => 1]);
        $query = '?language=pt-BR&month='.$day->format('Y-m').'&problem=subtopic_gap&details=1';
        $page = $this->get(self::PAGE.$query)->assertOk()->assertSee('observations_page=2')
            ->assertSee($day->toDateString())->assertSee('25%')->assertSee(__('evidence.incomplete'))->assertSee(__('evidence.delayed'));
        $this->assertSame(['subtopic_gap'], array_column($page->viewData('health')['issues'], 'type'));
        $this->get(self::PAGE.$query.'&observations_page=2')->assertOk();
        $this->get(self::PAGE.$query.'&observations_page=3')->assertNotFound();
    }
}
