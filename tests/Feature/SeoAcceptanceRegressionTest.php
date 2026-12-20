<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Search\InspectionBudget;
use App\Support\Search\InspectionWindows;
use App\Support\Search\SearchConsoleClient;
use App\Support\Search\SearchInsights;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\TestCase;

final class SeoAcceptanceRegressionTest extends TestCase
{
    use RefreshDatabase;

    private const ORIGIN = 'https://catalogue.example.test';

    private const READ_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
        $this->travelTo(Carbon::parse('2026-12-20 07:59:59 UTC'));
        config([
            'app.url' => self::ORIGIN,
            'app.debug' => false,
            'services.search_console.automation' => true,
            'services.search_console.submit_sitemap' => true,
            'services.search_console.property' => self::ORIGIN.'/',
            'services.search_console.token' => Str::random(30),
            'services.search_console.refresh_token' => null,
            'services.search_console.inspection_limit' => 8,
        ]);
    }

    public function test_only_reader_locales_using_handwriting_preload_the_correct_subset(): void
    {
        foreach (app(LocaleRegistry::class)->all() as $language) {
            $locale = $language['code'];
            $page = $this->get('/'.$language['segment'])->assertOk();
            if (in_array($locale, ['ja', 'ko'], true)) {
                $page->assertDontSee('fonts/caveat-')->assertDontSee('assets/caveat-');

                continue;
            }
            $subset = $locale === 'ru' ? 'cyrillic' : 'latin';
            $page->assertSee('caveat-'.$subset.'-')
                ->assertSee('as="font" type="font/woff2" crossorigin="anonymous"', false);
        }
        $this->get('/az/moderation/login')->assertOk()->assertDontSee('assets/caveat-');
    }

    private function authorizedClient(): SearchConsoleClient
    {
        $this->app->detectEnvironment(fn () => 'production');

        return app(SearchConsoleClient::class);
    }

    private function refreshGrant(): void
    {
        config(['services.search_console.client_id' => Str::random(30),
            'services.search_console.client_secret' => Str::random(30),
            'services.search_console.refresh_token' => Str::random(30)]);
    }

    public function test_withdrawal_between_response_creation_and_stream_removes_last_locale_and_alternates(): void
    {
        config(['seo.category_min_public_items' => 1]);
        $gone = Confession::factory()->create(['locale' => 'pt-BR']);
        $kept = Confession::factory()->create(['locale' => 'de']);
        $index = $this->get('/sitemap.xml')->assertOk();
        $withdrawnPart = $this->get('/sitemap-pt-br-1.xml')->assertOk();
        $otherPart = $this->get('/sitemap-de-1.xml')->assertOk();
        $gone->increment('visibility_version', 1, ['status' => 'withdrawn']);

        $this->assertStringNotContainsString('/sitemap-pt-br-', $index->streamedContent());
        $this->assertStringNotContainsString('<url>', $withdrawnPart->streamedContent());
        $xml = $otherPart->streamedContent();
        $this->assertStringContainsString('/de/confession/'.$kept->public_id, $xml);
        $this->assertStringNotContainsString('hreflang="pt-BR"', $xml);
        $this->get('/sitemap-pt-br-1.xml')->assertNotFound();
        $this->assertStringNotContainsString('<url>', $this->get('/pt-br/sitemap-1.xml')->assertOk()->streamedContent());
        Http::assertNothingSent();
    }

    public function test_new_publication_crossing_a_part_boundary_is_present_in_the_streamed_index(): void
    {
        config(['seo.sitemap_max_urls' => 3, 'seo.sitemap_reserved_urls' => 1, 'seo.category_min_public_items' => 2]);
        Confession::factory()->count(2)->create(['locale' => 'az']);
        $index = $this->get('/sitemap.xml')->assertOk();
        $added = Confession::factory()->create(['locale' => 'az']);
        $this->assertStringContainsString('/sitemap-az-2.xml', $index->streamedContent());
        $first = $this->get('/sitemap-az-1.xml')->assertOk()->streamedContent();
        $second = $this->get('/sitemap-az-2.xml')->assertOk()->streamedContent();
        $this->assertStringNotContainsString($added->public_id, $first);
        $this->assertStringContainsString($added->public_id, $second);
        $this->assertSame(3, substr_count($first.$second, '/az/confession/'));
        $this->assertLessThanOrEqual(3, substr_count($first, '<url>'));
        $this->assertLessThanOrEqual(3, substr_count($second, '<url>'));
        Http::assertNothingSent();
    }

    public function test_landing_only_part_honours_live_thresholds_and_the_last_valid_page(): void
    {
        config(['seo.sitemap_max_urls' => 1, 'seo.sitemap_reserved_urls' => 1, 'seo.category_min_public_items' => 1]);
        $story = Confession::factory()->create(['locale' => 'pt-BR', 'category_key' => 'family']);
        $combined = [];
        $index = $this->get('/sitemap.xml')->assertOk()->streamedContent();
        $parts = substr_count($index, '/sitemap-pt-br-');
        $this->assertGreaterThanOrEqual(3, $parts);
        for ($n = 1; $n <= $parts; $n++) {
            $part = $this->get('/sitemap-pt-br-'.$n.'.xml')->assertOk()->streamedContent();
            $this->assertSame(1, preg_match('~<loc>([^<]+)</loc>~', $part, $url));
            $this->assertSame(1, substr_count($part, '<loc>'));
            $combined[] = $url[1];
        }
        $this->assertCount($parts, array_unique($combined));
        $this->assertContains(self::ORIGIN.'/pt-br/confession/'.$story->public_id, $combined);
        $this->assertContains(self::ORIGIN.'/pt-br/topics/family', $combined);
        $this->get('/sitemap-pt-br-'.($parts + 1).'.xml')->assertNotFound();
        $last = $this->get('/sitemap-pt-br-'.$parts.'.xml')->assertOk();
        $story->increment('visibility_version', 1, ['status' => 'hidden']);
        $this->assertStringNotContainsString('<loc>', $last->streamedContent());
        $this->get('/sitemap-pt-br-'.$parts.'.xml')->assertNotFound();
        Http::assertNothingSent();
    }

    public function test_all_locales_drop_old_window_evidence_even_after_immediate_restoration(): void
    {
        $site = app(SearchConsoleClient::class)->siteKey();
        $languages = app(LocaleRegistry::class)->all();
        $this->assertCount(17, $languages);
        foreach ($languages as ['code' => $code]) {
            $story = Confession::factory()->create(['locale' => $code, 'published_at' => now()->subHours(30), 'visibility_version' => 1]);
            $old = [$story->id => [1, ['indexed' => true, 'reason' => null], now()->subHours(6)]];
            $this->assertTrue(SearchInsights::record($site, $old));
            $this->assertSame(1, InspectionWindows::report($site, $code)['hours'][24]['passed']);
            $story->increment('visibility_version', 1, ['status' => 'hidden']);
            $this->assertSame(0, InspectionWindows::report($site, $code)['hours'][24]['eligible']);
            $story->increment('visibility_version', 1, ['status' => 'public']);
            $this->assertFalse(SearchInsights::record($site, $old));
            $restored = InspectionWindows::report($site, $code)['hours'][24];
            $this->assertSame(1, $restored['unknown']);
            $this->assertNull($restored['observed_share']);
        }
        Http::assertNothingSent();
    }

    public function test_wrong_host_and_redirect_like_inspection_inputs_never_leave_the_process(): void
    {
        $client = $this->authorizedClient();
        $uuid = (string) Str::uuid();
        $path = '/pt-br/confession/'.$uuid;
        Http::fake(fn () => Http::response(['inspectionResult' => ['indexStatusResult' => ['verdict' => 'PASS']]]));
        $rejected = 0;
        foreach ([self::ORIGIN.'.other.test'.$path, self::ORIGIN.'@other.test'.$path, self::ORIGIN.'/az/my/'.$uuid,
            self::ORIGIN.'/pt-BR/confession/'.$uuid, self::ORIGIN.$path.'?next=//other.test', self::ORIGIN.$path.'#fragment',
            self::ORIGIN.'/az/confession/%2e%2e%2f'.$uuid] as $bad) {
            try {
                $client->inspect($bad, Str::random(12));
            } catch (RuntimeException) {
                $rejected++;
            }
        }
        $this->assertSame(7, $rejected);
        Http::assertNothingSent();
    }

    public function test_disabling_auto_submission_keeps_xml_public_but_prevents_even_direct_submission(): void
    {
        Confession::factory()->create();
        $client = $this->authorizedClient();
        config(['services.search_console.submit_sitemap' => false]);
        Http::fake(fn () => Http::response('', 204));
        try {
            $client->submitSitemap();
            $this->fail('Disabled sitemap submission reached transport.');
        } catch (RuntimeException) {
            Http::assertNothingSent();
        }
        $this->artisan('lavbe:search-automation sitemap')->assertExitCode(2);
        $this->assertStringContainsString(self::ORIGIN.'/sitemap-az-1.xml', $this->get(self::ORIGIN.'/sitemap.xml')->assertOk()->streamedContent());
        Http::assertNothingSent();
    }

    public static function invalidGrants(): array
    {
        return [
            'expired' => [['expires_in' => 0]],
            'negative' => [['expires_in' => -5]],
            'unusable lifetime' => [['expires_in' => 'never']],
            'wrong authorization scheme' => [['token_type' => 'Basic']],
            'read only' => [['scope' => self::READ_SCOPE]],
            'unrelated service' => [['scope' => 'openid']],
        ];
    }

    #[DataProvider('invalidGrants')]
    public function test_invalid_refresh_metadata_cannot_be_used_for_submission(array $extra): void
    {
        $this->authorizedClient();
        $this->refreshGrant();
        Http::fakeSequence()->push(['access_token' => Str::random(24)] + $extra)->pushStatus(204);
        $this->artisan('lavbe:search-automation sitemap')->assertFailed();
        $this->assertDatabaseCount('search_sync_state', 0);
        Http::assertSentCount(1);
    }

    public function test_explicit_write_grant_accepts_only_the_configured_site_and_no_redirect(): void
    {
        $this->authorizedClient();
        $this->refreshGrant();
        $meta = ['access_token' => Str::random(24), 'expires_in' => 3600, 'token_type' => 'Bearer',
            'scope' => 'https://www.googleapis.com/auth/webmasters'];
        Http::fakeSequence()->push($meta)
            ->push('', 307, ['Location' => 'https://other.example.test/elsewhere'])
            ->push($meta)->pushStatus(204);
        config(['services.search_console.property' => self::ORIGIN.'.other.test/']);
        $this->artisan('lavbe:search-automation sitemap')->assertFailed();
        Http::assertNothingSent();
        config(['services.search_console.property' => self::ORIGIN.'/']);
        $this->artisan('lavbe:search-automation sitemap')->assertFailed();
        $this->assertDatabaseCount('search_sync_state', 0);
        $this->artisan('lavbe:search-automation sitemap')->assertSuccessful();
        $this->assertDatabaseCount('search_sync_state', 1);
        Http::assertSentCount(4);
        $sitemap = config('services.search_console.analytics_url').rawurlencode(self::ORIGIN.'/').'/sitemaps/'.rawurlencode(self::ORIGIN.'/sitemap.xml');
        foreach ([1, 3] as $i) {
            $request = Http::recorded()[$i][0];
            $this->assertSame('PUT', $request->method());
            $this->assertSame($sitemap, $request->url());
        }
    }

    public function test_old_quota_response_cannot_exhaust_a_new_provider_day(): void
    {
        $client = $this->authorizedClient();
        $site = $client->siteKey();
        $story = Confession::factory()->create(['locale' => 'az']);
        $this->assertTrue(InspectionBudget::reserve($site));
        Http::fake(function () use ($site) {
            $this->travel(1)->second();
            $this->assertTrue(InspectionBudget::reserve($site));

            return Http::response([], 429);
        });
        try {
            $client->inspect(self::ORIGIN.'/az/confession/'.$story->public_id, Str::random(24));
            $this->fail('Quota response must fail the old request.');
        } catch (RuntimeException) {
            $this->assertSame(7, InspectionBudget::remaining($site));
            $this->assertDatabaseHas('search_sync_state', ['site_key' => $site, 'work_day' => '2026-12-20', 'attempts' => 1, 'last_issue' => null]);
        }
        Http::assertSentCount(1);
    }

    public function test_duplicate_cron_exits_before_refresh_and_retry_after_expiry_uses_a_new_grant(): void
    {
        $client = $this->authorizedClient();
        $this->refreshGrant();
        $story = Confession::factory()->create(['locale' => 'pt-BR', 'published_at' => now()->subHours(22)]);
        $a = Str::random(20);
        $b = Str::random(20);
        $grant = ['token_type' => 'Bearer', 'expires_in' => 3600, 'scope' => self::READ_SCOPE];
        Http::fakeSequence()->push($grant + ['access_token' => $a])->pushStatus(401)
            ->push($grant + ['access_token' => $b])->push(['inspectionResult' => ['indexStatusResult' => ['verdict' => 'PASS']]]);
        $lock = Cache::lock('search-automation:'.$client->siteKey().':search_inspect', 300);
        $this->assertTrue($lock->get());
        try {
            $this->artisan('lavbe:search-automation inspect')->assertSuccessful();
            Http::assertNothingSent();
        } finally {
            $lock->release();
        }
        $this->artisan('lavbe:search-automation inspect')->assertFailed();
        $this->assertDatabaseCount('search_url_checks', 0);
        $this->travel(61)->minutes();
        $this->artisan('lavbe:search-automation inspect')->assertSuccessful();
        $this->assertDatabaseHas('search_url_checks', ['confession_id' => $story->id, 'indexed' => true]);
        Http::assertSentCount(4);
        $sent = Http::recorded();
        $this->assertTrue($sent[1][0]->hasHeader('Authorization', 'Bearer '.$a));
        $this->assertTrue($sent[3][0]->hasHeader('Authorization', 'Bearer '.$b));
    }
}
