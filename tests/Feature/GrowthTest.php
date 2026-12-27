<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\SiteIntegrationSetting;
use App\Models\User;
use App\Support\Analytics\ExternalTags;
use App\Support\Analytics\JobStatus;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\SubtopicIndex;
use App\Support\Search\SearchConsoleClient;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

final class GrowthTest extends TestCase
{
    use RefreshDatabase;

    private function staff(string $role = 'admin'): void
    {
        $user = User::factory()->create();
        ModeratorGrant::query()->create(['user_id' => $user->id, 'role' => $role,
            'locale' => $role === 'admin' ? '*' : 'en', 'reason' => 'Synthetic reporting test']);
        ModeratorMfa::query()->create(['user_id' => $user->id, 'confirmed_at' => now()]);
        $this->actingAs($user)->withSession(['moderator.mfa_user_id' => $user->id, 'moderator.mfa_verified_at' => time()]);
    }

    public function test_dashboard_is_private_aggregated_and_localized_for_admin_only(): void
    {
        $this->staff('moderator');
        $this->get('/en/moderation/growth')->assertNotFound();
        $this->post('/en/moderation/growth')->assertNotFound();
        $this->staff();
        $this->get('/en/moderation/growth?month[]=bad')->assertNotFound();
        $story = Confession::factory()->create(['locale' => 'en', 'reviews_open' => false]);
        $duplicate = Confession::factory()->create(['locale' => 'en', 'reviews_open' => true]);
        foreach ([$story, $duplicate] as $item) {
            app(SubtopicIndex::class)->override($item->id, $item->public_revision_id, null);
        }
        Confession::factory()->create(['locale' => 'en', 'status' => 'hidden']);
        Confession::factory()->create(['locale' => 'az', 'reviews_open' => false]);
        Http::fake();
        foreach (app(LocaleRegistry::class)->all() as $language) {
            $response = $this->get('/'.$language['segment'].'/moderation/growth')
                ->assertOk()->assertHeader('X-Robots-Tag', 'noindex, nofollow, noarchive')
                ->assertSee(__('growth.title', [], $language['code']))
                ->assertSee('Google Discover')->assertSee(__('growth.discover_off', [], $language['code']))
                ->assertSee(__('growth.discover_scope', [], $language['code']))
                ->assertSee(__('insights.within', ['n' => 72], $language['code']))
                ->assertSee(__('insights.unmeasured', [], $language['code']))
                ->assertDontSee('insights.')
                ->assertDontSee($story->body)->assertDontSee($story->public_id)->assertDontSee('growth.');
            $this->assertStringContainsString('no-store', $response->headers->get('Cache-Control'));
            $coverage = $response->viewData('coverage');
            $this->assertCount(17, $coverage);
            $this->assertCount(12, $response->viewData('categories'));
            $this->assertEquals(1, $coverage['en']['titles']);
            $this->assertEquals(1, $coverage['en']['bodies']);
            $this->assertEquals(2, $coverage['en']['topics']['family']);
            $this->assertSame(1, $coverage['en']['distinctTopics']['family']);
            $this->assertSame(1, $coverage['en']['ads']['pending']);
            $this->assertSame(1, $coverage['en']['ads']['form']);
            $this->assertSame(1, $coverage['az']['ads']['language']);
            $this->assertNull($coverage['az']['metrics']);
        }
        Http::assertNothingSent();
    }

    public function test_rejection_closes_the_current_version_and_fresh_content_returns_to_review(): void
    {
        $this->staff();
        $story = Confession::factory()->create(['locale' => 'en', 'reviews_open' => false])->refresh();
        $url = '/en/moderation/confessions/'.$story->id;
        $pending = fn () => $this->get('/en/moderation?state=ads')->assertOk()->viewData('items')->total();
        $this->assertSame(1, $pending());
        $this->get($url)->assertOk()->assertSee(__('growth.reject'))->assertSee(__('moderation.ads_mark_eligible'));
        $data = ['expected_visibility_version' => $story->visibility_version, 'expected_decision' => 'pending'];
        $this->post($url.'/ads', $data + ['eligible' => '0'])->assertRedirect($url);
        $this->assertSame(0, $pending());
        $this->post($url.'/ads', $data + ['eligible' => '1'])->assertStatus(409);
        $this->assertSame('rejected', app(ExternalTags::class)->decision($story->refresh()));
        $story->increment('visibility_version');
        $this->assertSame(1, $pending());
        $this->post($url.'/ads', $data + ['eligible' => '1'])->assertStatus(409);
        $this->post($url.'/ads', ['eligible' => '1', 'expected_visibility_version' => $story->visibility_version,
            'expected_decision' => 'pending'])->assertRedirect();
        $this->assertSame('approved', app(ExternalTags::class)->decision($story->refresh()));
        $this->assertSame(0, $pending());
        foreach ([['az', false], ['ru', false], ['en', true]] as [$code, $open]) {
            $excluded = Confession::factory()->create(['locale' => $code, 'reviews_open' => $open])->refresh();
            $excludedUrl = '/en/moderation/confessions/'.$excluded->id;
            $this->get($excludedUrl)->assertOk()->assertDontSee(__('moderation.ads_mark_eligible'));
            $this->post($excludedUrl.'/ads', ['eligible' => '1', 'expected_visibility_version' => $excluded->visibility_version])->assertStatus(409);
        }
        $this->assertSame(0, $pending());
    }

    public function test_inspection_counts_exclude_unpublished_outdated_foreign_and_old_samples(): void
    {
        $this->staff();
        $site = app(SearchConsoleClient::class)->siteKey();
        foreach (['pass', 'fail', 'old', 'replaced', 'withdrawn', 'foreign'] as $case) {
            $story = Confession::factory()->create(['locale' => 'az', 'status' => $case === 'withdrawn' ? 'withdrawn' : 'public']);
            DB::table('search_url_checks')->insert([
                'confession_id' => $story->id,
                'site_key' => $case === 'foreign' ? str_repeat('a', 64) : $site,
                'visibility_version' => $case === 'replaced' ? 0 : $story->fresh()->visibility_version,
                'indexed' => $case !== 'fail',
                'checked_at' => $case === 'old' ? now()->subDays(8) : now(),
            ]);
        }
        $this->get('/en/moderation/growth')->assertOk()->assertSee('<dd>1 / 2</dd>', false);
    }

    public function test_country_report_is_filtered_by_month_country_and_language_and_keeps_its_pagination(): void
    {
        $this->staff();
        Http::preventStrayRequests();
        config(['lavbe.pagination.moderation' => 1]);
        foreach ([
            ['2026-11', 'pt-BR', 'BRA', 120, 24], ['2026-12', 'pt-BR', 'BRA', 80, 12],
            ['2026-12', 'pt-BR', 'USA', 40, 11], ['2026-12', 'en', 'USA', 0, 0],
        ] as [$month, $locale, $country, $impressions, $clicks]) {
            DB::table('growth_search_countries')->insert(compact('month', 'locale', 'country', 'impressions', 'clicks')
                + ['fetched_at' => now()]);
        }
        $url = '/en/moderation/growth?month=2026-12';
        $this->get($url.'&language=pt-BR')->assertOk()->assertSee('15.00%')->assertDontSee('27.50%')
            ->assertSee('language=pt-BR&amp;countries_page=2#growth-countries', false);
        $this->get($url.'&language=pt-BR&countries_page=2')->assertOk()->assertSee('27.50%')->assertDontSee('15.00%');
        $this->get($url.'&language=pt-BR&country=USA')->assertOk()->assertSee('27.50%')->assertDontSee('15.00%');
        $this->get($url.'&country=USA&countries_page=2')->assertOk()->assertDontSee('27.50%');
        $this->get('/en/moderation/growth?month=2026-11')->assertOk()->assertSee('20.00%')->assertDontSee('15.00%');
        foreach (['country[]=BRA', 'country=Brazil', 'language=nope', 'countries_page=-1', 'countries_page=4'] as $invalid) {
            $this->get($url.'&'.$invalid)->assertNotFound();
        }
        $this->post('/en/language', ['locale' => 'az', 'return_to' => $url.'&language=pt-BR&country=USA&countries_page=1&extra=synthetic'])
            ->assertRedirect('/az/moderation/growth?month=2026-12&language=pt-BR&country=USA&countries_page=1');
        Http::assertNothingSent();
    }

    public function test_admin_gets_actionable_field_errors_and_conflict_does_not_overwrite_newer_values(): void
    {
        $this->staff();
        $url = '/en/moderation/settings';
        $this->from($url)->post($url, ['ga4_enabled' => '1', 'ads_enabled' => '1', 'expected_lock_version' => 1])
            ->assertRedirect($url)->assertSessionHasErrors(['ga4_measurement_id', 'adsense_client_id', 'story_slot_id']);
        $this->get($url)->assertSee(__('growth.invalid'));
        $this->post($url, ['ga4_measurement_id' => 'G-ABCDEF12', 'expected_lock_version' => 1])->assertRedirect();
        $this->post($url, ['expected_lock_version' => 1])->assertStatus(409)
            ->assertSee(__('growth.conflict'))->assertSee('G-ABCDEF12');
        $this->assertSame('G-ABCDEF12', SiteIntegrationSetting::current()->ga4_measurement_id);
    }

    public function test_aggregate_uploads_are_source_specific_idempotent_and_atomic(): void
    {
        $this->staff();
        $url = '/en/moderation/growth';
        $month = now()->format('Y-m');
        $upload = fn ($csv) => $this->from($url)->post($url, [
            'month' => $month, 'report' => UploadedFile::fake()->createWithContent('data.csv', $csv),
        ]);
        $search = "locale,indexed_pages,impressions,clicks\nen,9,200,19\npt-BR,,400,4";
        $ads = "locale,ad_impressions,earnings,currency\nen,53,3.152,USD";
        $upload($search)->assertSessionHasNoErrors()->assertRedirect();
        $upload($ads)->assertSessionHasNoErrors()->assertRedirect();
        $upload($ads)->assertSessionHasNoErrors()->assertRedirect();
        $this->assertDatabaseCount('growth_months', 2);
        $this->assertDatabaseHas('growth_months', ['locale' => 'pt-BR', 'indexed_pages' => null]);
        $this->assertDatabaseHas('growth_months', ['locale' => 'en', 'ad_impressions' => 53, 'clicks' => 19, 'earnings' => 3.152]);
        $this->get($url.'?month='.$month)->assertOk()->assertSee('9.50%')->assertSee('USD');
        foreach ([$ads."\nxx,2,2,USD", $ads."\nen,5,3,EUR", $search."\naz,1,2,3", $ads."\ntr,=1,0,USD", 'invalid'] as $bad) {
            $upload($bad)->assertSessionHasErrors('report');
        }
        $this->assertDatabaseCount('growth_months', 2);
        $this->get($url)->assertSee(__('moderation.bulk_invalid'));
        $this->assertDatabaseHas('moderation_audits', ['decision' => 'import_metrics', 'target_key' => 'growth_ads']);
    }

    public function test_counts_only_consenting_story_html_and_keeps_provider_metrics_distinct(): void
    {
        config(['external_tags.ready' => true, 'external_tags.cookiebot_domain_group' => '40000000-0000-4000-8000-000000000001']);
        SiteIntegrationSetting::current()->forceFill([
            'ga4_enabled' => true, 'ga4_measurement_id' => 'G-ANALYTICS1',
            'ads_enabled' => true, 'ads_txt_enabled' => true, 'adsense_client_id' => 'ca-pub-1234567890123456',
            'story_slot_enabled' => true, 'story_slot_id' => '1234567890',
        ])->save();
        $story = Confession::factory()->create(['locale' => 'en', 'reviews_open' => false])->refresh();
        $url = '/en/confession/'.$story->public_id;
        $this->get($url)->assertOk()->assertDontSee('next_confession');
        $this->withCookie(ExternalTags::ANALYTICS_COOKIE, 'accepted')->get($url)
            ->assertSee('next_confession')->assertSee('locale_change');
        $this->assertDatabaseCount('growth_months', 0);
        $this->withCookie(ExternalTags::ADS_COOKIE, 'accepted')->get($url)->assertDontSee('googlesyndication.com');
        $story->forceFill(['ad_review_visibility_version' => $story->visibility_version])->save();
        $this->get($url)->assertOk()->assertSee('googlesyndication.com');
        $this->withHeader('Purpose', 'prefetch')->get($url)->assertOk();
        $this->flushHeaders()->withCookie(ExternalTags::ADS_COOKIE, 'declined')->get($url)->assertDontSee('googlesyndication.com');
        $this->withCookie(ExternalTags::ADS_COOKIE, 'accepted')->withCookie(ExternalTags::ANALYTICS_COOKIE, 'declined')
            ->get($url)->assertDontSee('next_confession');
        $this->assertDatabaseHas('growth_months', [
            'locale' => 'en', 'measured_responses' => 2, 'ad_responses' => 1, 'ad_impressions' => null, 'earnings' => null,
        ]);
    }

    public function test_admin_sees_affected_languages_and_recovery_using_shared_topic_eligibility(): void
    {
        $this->staff();
        Http::preventStrayRequests();
        Confession::factory()->create(['locale' => 'az', 'category_key' => 'family', 'origin' => 'guest']);
        Confession::factory()->create(['locale' => 'az', 'category_key' => 'family', 'origin' => 'ai']);
        DB::table('seo_check_results')->insert(['origin_hash' => hash('sha256', app(SearchConsoleClient::class)->origin()), 'locale' => 'az', 'checked_at' => now(), 'checked' => 2,
            'unavailable' => 0, 'wrong_canonical' => 1, 'not_indexable' => 0, 'missing_link' => 0, 'sitemap_errors' => 0]);
        JobStatus::record('cache', true);
        JobStatus::record('cache', false);
        $response = $this->get('/az/moderation/growth')->assertOk()->assertSee(__('panel.recovery'))
            ->assertSee(__('panel.last_success'))->assertSee('php artisan lavbe:seo-audit --locale=az')
            ->assertDontSee('php artisan lavbe:seo-audit --locale=en')
            ->assertViewHas('issues', ['az' => ['wrong_canonical']]);
        $this->assertEquals(2, $response->viewData('coverage')['az']['total']);
        $this->assertEquals(2, $response->viewData('coverage')['az']['topics']['family']);
        Http::assertNothingSent();
    }

    public function test_health_only_reports_success_when_observed_and_recovers_after_late_or_failed_runs(): void
    {
        $this->assertSame('off', JobStatus::snapshot(false)['indexnow']['state']);
        $this->assertSame('unknown', JobStatus::snapshot(true)['indexnow']['state']);
        JobStatus::record('indexnow', true);
        $this->travel(10)->minutes();
        $this->assertSame('late', JobStatus::snapshot(true)['indexnow']['state']);
        JobStatus::record('indexnow', false);
        $this->assertSame('failed', JobStatus::snapshot(true)['indexnow']['state']);
        JobStatus::record('indexnow', true);
        $this->assertSame('ok', JobStatus::snapshot(true)['indexnow']['state']);
        $this->assertNotNull(DB::table('scheduled_job_statuses')->value('succeeded_at'));
        $this->get('/ready')->assertOk()->assertExactJson(['status' => 'ready']);
    }

    public function test_seo_sweep_compares_real_rendered_html_and_xml_without_external_requests(): void
    {
        config(['app.url' => 'http://localhost', 'growth.seo_delay_ms' => 0]);
        $story = Confession::factory()->create(['locale' => 'en']);
        $path = '/en/confession/'.$story->public_id;
        $feed = $this->get('/en')->assertOk()->getContent();
        $detail = $this->get($path)->assertOk()->getContent();
        $index = $this->get('/sitemap.xml')->streamedContent();
        $map = $this->get('/sitemap-en-1.xml')->streamedContent();
        Http::preventStrayRequests();
        Http::fake([
            'http://localhost/sitemap.xml' => Http::sequence()->push($index)->push($index),
            'http://localhost/sitemap-en-1.xml' => Http::sequence()->push($map)->push('<urlset/>'),
            'http://localhost/en' => Http::sequence()->push($feed)->push('<html></html>'),
            'http://localhost'.$path => Http::sequence()->push($detail)->push(str_replace('rel="canonical"', 'rel="alternate"', $detail), 200, ['X-Robots-Tag' => 'noindex']),
        ]);
        $this->artisan('lavbe:seo-audit --locale=en')->assertSuccessful();
        $this->assertDatabaseHas('seo_check_results', ['locale' => 'en', 'checked' => 1, 'sitemap_errors' => 0]);
        $this->artisan('lavbe:seo-audit --locale=en')->assertFailed();
        $this->assertDatabaseHas('seo_check_results', ['locale' => 'en', 'checked' => 1, 'missing_link' => 1,
            'wrong_canonical' => 1, 'not_indexable' => 1, 'sitemap_errors' => 2]);
        Http::assertSentCount(8);
    }

    public function test_publisher_declaration_requires_explicit_admin_opt_in_and_does_not_activate_tags(): void
    {
        config(['external_tags.ready' => false]);
        $this->staff();
        $url = '/en/moderation/settings';
        $this->get('/ads.txt')->assertNotFound();
        $data = ['expected_lock_version' => '1', 'ads_txt_enabled' => '1'];
        $this->post($url, $data + ['mobile_story_slot_id' => '<script>'])->assertSessionHasErrors(['adsense_client_id', 'mobile_story_slot_id']);
        $this->post($url, $data + ['adsense_client_id' => 'ca-pub-1234567890123456', 'mobile_story_slot_id' => '1234567890'])
            ->assertRedirect($url)->assertSessionHasNoErrors();
        $this->get('/ads.txt')->assertOk()->assertHeader('Content-Type', 'text/plain; charset=UTF-8')
            ->assertContent("google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0\n");
        $this->get($url)->assertSee(__('growth.environment'))->assertSee('/ads.txt')->assertSee('1234567890');
        $this->post($url, $data + ['adsense_client_id' => 'ca-pub-1234567890123456'])->assertStatus(409)->assertSee(__('monetization.mobile'));
        $this->assertFalse(SiteIntegrationSetting::current()->ads_enabled);
        $this->post($url, ['expected_lock_version' => 2, 'adsense_client_id' => 'ca-pub-1234567890123456'])->assertRedirect();
        $this->get('/ads.txt')->assertNotFound();
    }

    public function test_story_tags_are_separate_from_report_fields_and_lazy_ads_recheck_permission(): void
    {
        config(['external_tags.ready' => true, 'external_tags.cookiebot_domain_group' => '40000000-0000-4000-8000-000000000001']);
        $settings = SiteIntegrationSetting::current();
        $settings->update([
            'ga4_enabled' => true, 'ga4_measurement_id' => 'G-ANALYTICS1',
            'ads_enabled' => true, 'ads_txt_enabled' => true, 'adsense_client_id' => 'ca-pub-1234567890123456',
            'story_slot_enabled' => true, 'story_slot_id' => '1234567890', 'mobile_story_slot_id' => '9876543210',
        ]);
        $story = Confession::factory()->create(['locale' => 'en', 'reviews_open' => false])->refresh();
        $story->forceFill(['ad_review_visibility_version' => $story->visibility_version])->save();
        $url = '/en/confession/'.$story->public_id;
        $check = $url.'/ad-check';
        $this->get($url)->assertSee('confession-report-dialog')->assertSee('<textarea', false);
        $this->get($check)->assertNotFound();
        $this->withCookie(ExternalTags::ANALYTICS_COOKIE, 'accepted')->get($url)
            ->assertDontSee('googlesyndication.com')->assertDontSee('<textarea', false)
            ->assertSeeInOrder(["gtag('consent', 'default'", "gtag('consent', 'update'", 'story_end_visible', 'googletagmanager.com'], false);
        $this->withCookie(ExternalTags::ADS_COOKIE, 'accepted');
        $result = $this->get($url.'?utm_content=private-string')->assertOk()->assertSee('googlesyndication.com')
            ->assertSee('9876543210')->assertSee('data-ad-slot="1234567890"', false)->assertSee('IntersectionObserver')
            ->assertDontSee('<textarea', false)->assertDontSee('confession-report-dialog')->assertSee('confession-report-options-dialog');
        $this->assertSame(1, substr_count($result->getContent(), '<ins class="adsbygoogle"'));
        preg_match('/<script>\s*window\.dataLayer.*?<\/script>/s', $result->getContent(), $ga);
        $this->assertNotEmpty($ga);
        $this->assertStringNotContainsString($story->public_id, $ga[0]);
        $this->assertStringNotContainsString('private-string', $ga[0]);
        $this->assertStringNotContainsString($story->publicRevision->title, $ga[0]);
        $this->assertStringNotContainsString($story->publicRevision->body, $ga[0]);
        $this->withHeader('X-Ad-Version', $settings->lock_version.'-'.$story->visibility_version);
        $this->get($check)->assertNoContent()->assertHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
        $this->withHeader('Purpose', 'prefetch')->get($url)->assertDontSee('googletagmanager.com')->assertDontSee('googlesyndication.com');
        $this->flushHeaders()->withHeader('X-Ad-Version', $settings->lock_version.'-'.$story->visibility_version);
        $this->withCookie(ExternalTags::ADS_COOKIE, 'declined')->get($check)->assertNotFound();
        $this->withCookie(ExternalTags::ADS_COOKIE, 'accepted');
        $settings->update(['lock_version' => 2]);
        $this->get($check)->assertNotFound();
        $this->withHeader('X-Ad-Version', '2-'.$story->visibility_version)->get($check)->assertNoContent();
        $story->forceFill(['visibility_version' => $story->visibility_version + 1])->save();
        $this->get($check)->assertNotFound();
        $settings->update(['ga4_measurement_id' => 'invalid', 'adsense_client_id' => 'invalid', 'ads_txt_enabled' => true]);
        $this->get('/ads.txt')->assertNotFound();
        $this->get($url)->assertDontSee('googletagmanager.com')->assertDontSee('googlesyndication.com');
    }

    public function test_page_rpm_uses_provider_page_views_and_legacy_replacement_clears_stale_metrics(): void
    {
        $this->staff();
        $url = '/en/moderation/growth';
        $upload = fn ($csv) => $this->from($url)->post($url, [
            'month' => now()->format('Y-m'), 'report' => UploadedFile::fake()->createWithContent('ads.csv', $csv),
        ]);
        $header = "locale,ad_impressions,earnings,currency,ad_page_views,active_view_pct\n";
        $upload($header."en,150,1.725,EUR,250,76.19\nde,0,0,EUR,0,")->assertSessionHasNoErrors();
        $this->get($url)->assertOk()->assertSee('6.90 EUR')->assertSee('76.19%');
        foreach (['-1,0', '20,100.01', '20,=1', '10,2.456'] as $invalid) {
            $upload($header.'en,100,2.15,EUR,'.$invalid)->assertSessionHasErrors('report');
        }
        $this->assertDatabaseHas('growth_months', ['locale' => 'en', 'ad_page_views' => 250]);
        $upload("locale,ad_impressions,earnings,currency\nen,80,0.5,EUR")->assertSessionHasNoErrors();
        $this->assertDatabaseHas('growth_months', ['locale' => 'en', 'ad_page_views' => null, 'active_view_pct' => null]);
    }
}
