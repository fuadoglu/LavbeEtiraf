<?php

namespace Tests\Feature;

use App\Http\Middleware\IsolateEnvironment;
use App\Models\Confession;
use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\SiteIntegrationSetting;
use App\Models\User;
use App\Support\Analytics\ExternalTags;
use App\Support\Analytics\PublicTraffic;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Moderation\ModeratorMfaService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class AdminSiteWorkflowTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config(['moderation.mfa_key' => base64_encode(str_repeat('k', 32))]);
    }

    public function test_admin_can_publish_in_any_language_and_moderator_is_limited_to_their_grant(): void
    {
        $moderator = $this->staff('moderator', 'az');
        $this->actingAs($moderator)->withSession($this->freshMfaSession($moderator));
        $this->get('/en/moderation/write')->assertOk()->assertViewHas('defaultContentLocale', 'az');
        $this->post('/en/moderation/write', $this->story())->assertNotFound();
        $this->post('/en/moderation/write', [
            ...$this->story(), 'content_locale' => 'az', 'idempotency_key' => str_repeat('a', 43),
        ])->assertCreated();
        $this->assertSame($moderator->id, Confession::query()->where('locale', 'az')->sole()->ownership->user_id);
        $this->get('/az/moderation/settings')->assertNotFound();

        $admin = $this->staff('admin', '*');
        $this->actingAs($admin)->withSession($this->freshMfaSession($admin));
        foreach (app(LocaleRegistry::class)->all() as $language) {
            $this->get('/'.$language['segment'].'/moderation/write')->assertOk();
        }
        $this->post('/en/moderation/write', $this->story())->assertCreated();
        $confession = Confession::query()->where('locale', 'en')->sole();
        $this->assertSame('public', $confession->status);
        $this->assertSame('en', $confession->locale);
        $this->assertSame($admin->id, $confession->ownership->user_id);
        $this->assertDatabaseHas('moderation_audits', ['target_type' => 'confession', 'target_key' => (string) $confession->id, 'decision' => 'approve']);
        $this->assertDatabaseHas('moderation_outbox', ['target_public_id' => $confession->public_id, 'event_type' => 'publish']);
        $this->get('/en/confession/'.$confession->public_id)->assertOk()->assertSee('Synthetic staff story');
    }

    public function test_admin_settings_are_validated_versioned_and_audited(): void
    {
        $admin = $this->staff('admin', '*');
        $this->actingAs($admin)->withSession($this->freshMfaSession($admin));
        $this->get('/az/moderation/settings')->assertOk()->assertSee(__('moderation.settings_title'))
            ->assertHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
        $this->post('/az/moderation/settings', ['ga4_measurement_id' => '<script>alert(1)</script>', 'expected_lock_version' => 1])
            ->assertSessionHasErrors('ga4_measurement_id');
        $this->assertDatabaseHas('site_integration_settings', ['id' => 1, 'ga4_enabled' => 0]);

        $this->post('/az/moderation/settings', $this->settings())->assertRedirect('/az/moderation/settings');
        $this->assertDatabaseHas('site_integration_settings', ['id' => 1, 'ga4_enabled' => 1, 'ads_enabled' => 1, 'lock_version' => 2]);
        $this->assertDatabaseHas('moderation_audits', ['target_type' => 'site_setting', 'decision' => 'update_settings']);
        $this->post('/az/moderation/settings', $this->settings())->assertStatus(409);
        $this->assertSame(2, SiteIntegrationSetting::current()->lock_version);
    }

    public function test_external_tags_require_separate_consent_and_current_ad_review(): void
    {
        config(['external_tags.ready' => true, 'external_tags.cookiebot_domain_group' => '40000000-0000-4000-8000-000000000001']);
        $admin = $this->staff('admin', '*');
        $this->actingAs($admin)->withSession($this->freshMfaSession($admin));
        $this->post('/az/moderation/settings', $this->settings())->assertRedirect();
        $english = Confession::factory()->create(['locale' => 'en', 'public_id' => (string) Str::uuid(), 'reviews_open' => false])->fresh();
        $azerbaijani = Confession::factory()->create(['locale' => 'az', 'public_id' => (string) Str::uuid()])->fresh();
        $this->get('/en')->assertDontSee('googletagmanager.com');
        $this->get('/en/confession/'.$english->public_id)->assertOk()->assertDontSee('googlesyndication.com');

        $this->post('/az/moderation/confessions/'.$english->id.'/ads', [
            'eligible' => '1', 'expected_visibility_version' => $english->visibility_version,
        ])->assertRedirect();
        $this->assertDatabaseHas('moderation_audits', ['target_type' => 'confession', 'decision' => 'ads_eligible']);
        $this->get('/en/confession/'.$english->public_id)->assertDontSee('googlesyndication.com');

        $analyticsResponse = $this->withCookie(ExternalTags::ANALYTICS_COOKIE, 'accepted')->get('/en')->assertSee('googletagmanager.com');
        $this->assertStringContainsString('no-store', (string) $analyticsResponse->headers->get('Cache-Control'));
        $this->withCookie(ExternalTags::ANALYTICS_COOKIE, 'accepted')->get('/en/write')->assertDontSee('googletagmanager.com');
        $this->withCookie(ExternalTags::ANALYTICS_COOKIE, 'accepted')->get('/en/confession/'.$english->public_id)->assertSee('googletagmanager.com');
        $this->withCookie(ExternalTags::ADS_COOKIE, 'accepted')->get('/en/confession/'.$english->public_id)->assertSee('googlesyndication.com');
        $this->withCookie(ExternalTags::ADS_COOKIE, 'accepted')->get('/az/confession/'.$azerbaijani->public_id)->assertDontSee('googlesyndication.com');

        $english->forceFill(['reviews_open' => true])->save();
        $this->withCookie(ExternalTags::ADS_COOKIE, 'accepted')->get('/en/confession/'.$english->public_id)->assertDontSee('googlesyndication.com');
        $this->withCookie(ExternalTags::ANALYTICS_COOKIE, 'accepted')->get('/en/confession/'.$english->public_id)->assertDontSee('googletagmanager.com');
        $english->forceFill(['reviews_open' => false])->save();

        $this->post('/en/external-consent', ['purpose' => 'ads', 'choice' => 'decline'])->assertRedirect('/en/legal/cookies#cookie-choices');
        $this->withCookie(ExternalTags::ADS_COOKIE, 'declined')->get('/en/confession/'.$english->public_id)->assertDontSee('googlesyndication.com');

        $english->forceFill(['visibility_version' => $english->visibility_version + 1])->save();
        $this->withCookie(ExternalTags::ADS_COOKIE, 'accepted')->get('/en/confession/'.$english->public_id)->assertDontSee('googlesyndication.com');

        config(['external_tags.ready' => false]);
        $this->withCookie(ExternalTags::ANALYTICS_COOKIE, 'accepted')->get('/en')->assertDontSee('googletagmanager.com');
    }

    public function test_consent_recheck_is_private_and_staging_cannot_publish_tags_or_ads_txt(): void
    {
        config(['external_tags.ready' => true, 'external_tags.cookiebot_domain_group' => '40000000-0000-4000-8000-000000000001']);
        SiteIntegrationSetting::current()->update([
            'ga4_measurement_id' => 'G-EXAMPLE', 'ga4_enabled' => true,
            'ads_txt_enabled' => true, 'adsense_client_id' => 'ca-pub-1234567890123456',
        ]);
        $url = '/en/external-consent/check';
        $denied = ['analytics' => false, 'ads' => false];
        $response = $this->get($url)->assertOk()->assertExactJson($denied)
            ->assertHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
        $this->assertStringContainsString('no-store', $response->headers->get('Cache-Control'));
        $this->withCookie(ExternalTags::ANALYTICS_COOKIE, 'accepted')
            ->withCookie(ExternalTags::ADS_COOKIE, 'accepted')
            ->get($url)->assertExactJson(['analytics' => true, 'ads' => true]);
        $this->withCookie(ExternalTags::ADS_COOKIE, 'declined')
            ->get($url)->assertExactJson(['analytics' => true, 'ads' => false]);
        // Exercise the service guard independently of the staging perimeter.
        $this->withoutMiddleware(IsolateEnvironment::class);
        foreach ([['staging', false], ['local', false], ['production', true]] as [$env, $debug]) {
            $this->app->instance('env', $env);
            config(['app.debug' => $debug]);
            $this->get('/ads.txt')->assertNotFound();
            $this->get('/en')->assertDontSee('googletagmanager.com');
            $this->withCookie(ExternalTags::ADS_COOKIE, 'accepted')->get($url)->assertExactJson($denied);
        }
    }

    public function test_feed_slots_require_every_card_reviewed_and_recheck_identity_order_version_and_consent(): void
    {
        $admin = $this->staff('admin', '*');
        $this->actingAs($admin)->withSession($this->freshMfaSession($admin));
        $settings = '/en/moderation/settings';
        $data = [
            'ads_enabled' => '1', 'ads_txt_enabled' => '1', 'adsense_client_id' => 'ca-pub-1234567890123456',
            'home_slot_enabled' => '1', 'home_slot_id' => '11111111', 'mobile_home_slot_id' => '33333333',
            'topic_slot_enabled' => '1', 'topic_slot_id' => '22222222', 'expected_lock_version' => 1,
        ];
        $this->post($settings, ['home_slot_id' => 'bad', 'mobile_topic_slot_id' => '<script>'] + $data)
            ->assertSessionHasErrors(['home_slot_id', 'mobile_topic_slot_id']);
        $this->post($settings, $data)->assertRedirect($settings);
        $this->post($settings, ['topic_slot_id' => '44444444'] + $data)->assertStatus(409);
        $this->get($settings)->assertOk()->assertSee('33333333')->assertSee('22222222');
        $stories = Confession::factory()->count(6)->create(['locale' => 'en', 'reviews_open' => true]);
        $story = $stories->first()->refresh();
        Confession::query()->where('id', '!=', $story->id)->update(['ad_review_visibility_version' => $story->visibility_version]);
        config(['external_tags.ready' => true, 'external_tags.cookiebot_domain_group' => '40000000-0000-4000-8000-000000000001']);
        $this->withCookie(ExternalTags::ADS_COOKIE, 'accepted')->get('/en')->assertDontSee('adsbygoogle');
        $this->get('/en/moderation/confessions/'.$story->id)->assertSee(__('placements.feed_only'));
        $this->post('/en/moderation/confessions/'.$story->id.'/ads', [
            'eligible' => '1', 'expected_visibility_version' => $story->visibility_version,
        ])->assertRedirect();
        $this->get('/en/confession/'.$story->public_id)->assertDontSee('adsbygoogle')->assertDontSee('consent.cookiebot.com');
        $response = $this->get('/en')->assertOk()->assertSee('33333333')
            ->assertSee('data-ad-slot="11111111"', false)->assertSee('consent.cookiebot.com')->assertDontSee('<textarea', false);
        $this->assertStringContainsString('no-store', $response->headers->get('Cache-Control'));
        $this->assertSame(1, substr_count($response->getContent(), '<ins class="adsbygoogle"'));
        $this->assertSame(5, substr_count(explode('<ins class="adsbygoogle"', $response->getContent())[0], 'class="story-card"'));
        $this->get('/en/topics/family?sort=popular')->assertSee('data-ad-slot="22222222"', false);
        $slot = $response->viewData('adSlot');
        $this->withHeader('X-Ad-Version', $slot['version'])->get($slot['check'])->assertNoContent();
        $this->get($slot['check'].'&extra=1')->assertForbidden();
        $this->withCookie(ExternalTags::ADS_COOKIE, 'declined')->get($slot['check'])->assertNotFound();
        $this->withCookie(ExternalTags::ADS_COOKIE, 'accepted');
        $story->increment('visibility_version');
        $this->get($slot['check'])->assertNotFound();
        $story->forceFill(['ad_review_visibility_version' => $story->visibility_version])->save();
        $this->get($slot['check'])->assertNotFound();
        $this->get('/en')->assertSee('adsbygoogle');
        $story->forceFill(['status' => 'hidden'])->save();
        $this->get('/en')->assertDontSee('adsbygoogle');
    }

    public function test_first_party_public_traffic_is_separate_from_tags_and_does_not_capture_identity(): void
    {
        $story = Confession::factory()->create(['locale' => 'en', 'reviews_open' => true]);
        $url = '/en/confession/'.$story->public_id;
        $this->post('/en/external-consent', ['purpose' => 'traffic', 'choice' => 'accept'])->assertNotFound();
        config(['external_tags.aggregate_traffic' => true, 'external_tags.ready' => false]);
        $this->get('/en/legal/cookies')->assertSee(__('placements.notice'));
        $this->post('/en/external-consent', ['purpose' => 'traffic', 'choice' => 'accept'])
            ->assertCookie(PublicTraffic::COOKIE, 'accepted');
        $this->get($url)->assertOk();
        $this->assertDatabaseCount('public_traffic_months', 0);
        $this->withCookie(PublicTraffic::COOKIE, 'accepted');
        $this->get($url.'?content=private')->assertDontSee('googletagmanager.com')->assertDontSee('consent.cookiebot.com');
        $this->get($url);
        $this->withHeader('Purpose', 'prefetch')->get($url);
        $this->flushHeaders()->get('/en');
        $this->get('/en/topics/family');
        $this->get('/en/search');
        $this->withCookie(PublicTraffic::COOKIE, 'declined')->get($url);
        $this->assertDatabaseCount('public_traffic_months', 3);
        $rows = PublicTraffic::summary(now()->format('Y-m'), 'en');
        $this->assertSame(2, (int) $rows['story']->views);
        $this->assertSame(4, (int) $rows->sum('views'));
        $this->assertSame(0, (int) $rows->sum('slots'));
        $this->assertEmpty(PublicTraffic::summary(now()->format('Y-m'), 'az'));
        $this->assertDatabaseCount('confession_readers', 0);
    }

    public function test_consent_cannot_activate_external_tags_on_an_insecure_or_different_origin(): void
    {
        $this->app->instance('env', 'production');
        config(['app.debug' => false, 'app.url' => 'https://lavbe.example/',
            'external_tags.ready' => true, 'external_tags.cookiebot_domain_group' => '40000000-0000-4000-8000-000000000001']);
        SiteIntegrationSetting::current()->update([
            'ga4_measurement_id' => 'G-EXAMPLE', 'ga4_enabled' => true,
            'ads_txt_enabled' => true, 'adsense_client_id' => 'ca-pub-1234567890123456',
        ]);
        $this->withCookie(ExternalTags::ANALYTICS_COOKIE, 'accepted')->withCookie(ExternalTags::ADS_COOKIE, 'accepted');
        $denied = ['analytics' => false, 'ads' => false];
        foreach (['http://lavbe.example', 'https://other.example', 'https://lavbe.example:8443'] as $origin) {
            $this->get($origin.'/en/external-consent/check')->assertExactJson($denied);
            $this->get($origin.'/ads.txt')->assertNotFound();
        }
        $this->get('https://lavbe.example/en/external-consent/check')->assertExactJson(['analytics' => true, 'ads' => true]);
        $this->get('https://lavbe.example/ads.txt')->assertOk();
        foreach (['https://app.localhost', 'https://app.local', 'https://127.0.0.1', 'https://lavbe.example//'] as $origin) {
            config(['app.url' => $origin]);
            $this->get(rtrim($origin, '/').'/en/external-consent/check')->assertExactJson($denied);
        }
    }

    public function test_a_missing_cmp_identifier_fails_closed_even_with_analytics_consent(): void
    {
        SiteIntegrationSetting::current()->update(['ga4_measurement_id' => 'G-EXAMPLE', 'ga4_enabled' => true]);
        foreach ([null, '<script>', 'unknown'] as $cmp) {
            config(['external_tags.ready' => true, 'external_tags.cookiebot_domain_group' => $cmp]);
            $this->withCookie(ExternalTags::ANALYTICS_COOKIE, 'accepted')->get('/en')
                ->assertDontSee('consent.cookiebot.com')->assertDontSee('googletagmanager.com');
        }
    }

    private function staff(string $role, string $locale): User
    {
        $user = User::factory()->create();
        ModeratorGrant::query()->create(['user_id' => $user->id, 'role' => $role, 'locale' => $locale, 'reason' => 'synthetic test access']);
        ModeratorMfa::query()->create([
            'user_id' => $user->id,
            'secret_ciphertext' => app(ModeratorMfaService::class)->encryptSecret(app(ModeratorMfaService::class)->newSecret()),
            'confirmed_at' => now(),
        ]);

        return $user;
    }

    private function freshMfaSession(User $user): array
    {
        return ['moderator.mfa_verified_at' => time(), 'moderator.mfa_user_id' => $user->id];
    }

    private function story(): array
    {
        return [
            'title' => 'Synthetic staff story', 'body' => 'Synthetic public story for tests.',
            'category_key' => 'family', 'age_confirmed' => '1',
            'idempotency_key' => str_repeat('z', 43),
        ];
    }

    private function settings(): array
    {
        return [
            'ga4_enabled' => '1', 'ga4_measurement_id' => 'G-ABCDEF12',
            'ads_enabled' => '1', 'ads_txt_enabled' => '1', 'adsense_client_id' => 'ca-pub-1234567890123456',
            'story_slot_enabled' => '1', 'story_slot_id' => '1234567890',
            'expected_lock_version' => 1,
        ];
    }
}
