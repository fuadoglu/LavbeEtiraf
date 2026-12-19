<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\SiteIntegrationSetting;
use App\Support\Analytics\ExternalTags;
use App\Support\Operations\ReleaseChecks;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class GoogleConsentTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config([
            'external_tags.ready' => true,
            'external_tags.provider' => 'google',
            'external_tags.cookiebot_domain_group' => null,
            'external_tags.google_cmp_ready' => false,
        ]);
        SiteIntegrationSetting::current()->update([
            'ga4_enabled' => true, 'ga4_measurement_id' => 'G-EXAMPLE',
            'ads_txt_enabled' => true, 'adsense_client_id' => 'ca-pub-1234567890123456',
            'story_slot_enabled' => true, 'story_slot_id' => '1234567890',
        ]);
    }

    public function test_analytics_and_publisher_verification_can_launch_before_ad_approval(): void
    {
        $this->get('/ads.txt')->assertOk()->assertContent("google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0\n");
        $this->get('/en/legal/cookies')->assertOk()->assertSee(__('placements.google_cmp'))->assertDontSee('Cookiebot');
        $this->get('/en')->assertOk()->assertDontSee('googletagmanager.com')->assertDontSee('googlesyndication.com');
        $this->withCookie(ExternalTags::ANALYTICS_COOKIE, 'accepted')->get('/en')->assertOk()
            ->assertSee('googletagmanager.com')->assertDontSee('consent.cookiebot.com')->assertDontSee('googlesyndication.com');
        $this->get('/en/external-consent/check')->assertExactJson(['analytics' => true, 'ads' => false]);
        $this->withCookie(ExternalTags::ANALYTICS_COOKIE, 'declined')->get('/en')->assertDontSee('googletagmanager.com');
    }

    public function test_release_checks_require_google_cmp_readiness_only_when_ads_are_enabled(): void
    {
        $checks = ReleaseChecks::checks();
        $this->assertTrue($checks['consent']);
        $this->assertTrue($checks['ga4']);
        $this->assertTrue($checks['adsense']);
        SiteIntegrationSetting::current()->update(['ads_enabled' => true]);
        $this->assertFalse(ReleaseChecks::checks()['adsense']);
        config(['external_tags.google_cmp_ready' => true]);
        $this->assertTrue(ReleaseChecks::checks()['adsense']);
    }

    public function test_google_ad_slot_requires_consent_and_cmp_readiness_even_on_recheck(): void
    {
        $settings = SiteIntegrationSetting::current();
        $settings->update(['ads_enabled' => true]);
        $story = Confession::factory()->create(['locale' => 'en', 'reviews_open' => false])->refresh();
        $story->forceFill(['ad_review_visibility_version' => $story->visibility_version])->save();
        $url = '/en/confession/'.$story->public_id;
        $this->withCookie(ExternalTags::ADS_COOKIE, 'accepted')->get($url)->assertOk()
            ->assertDontSee('googlesyndication.com')->assertDontSee('googletagmanager.com');
        $this->get('/en/external-consent/check')->assertExactJson(['analytics' => false, 'ads' => false]);

        config(['external_tags.google_cmp_ready' => true]);
        $this->get('/en/external-consent/check')->assertExactJson(['analytics' => false, 'ads' => true]);
        $this->get($url)->assertOk()->assertSee('googlesyndication.com')->assertSee('data-ad-slot="1234567890"', false)
            ->assertDontSee('consent.cookiebot.com')->assertDontSee('googletagmanager.com');
        $this->withHeader('X-Ad-Version', $settings->lock_version.'-'.$story->visibility_version);
        $this->get($url.'/ad-check')->assertNoContent();
        $this->withCookie(ExternalTags::ANALYTICS_COOKIE, 'accepted')->withCookie(ExternalTags::ADS_COOKIE, 'declined');
        $this->get($url)->assertSee('googletagmanager.com')->assertDontSee('googlesyndication.com');
        $this->get($url.'/ad-check')->assertNotFound();

        $this->withCookie(ExternalTags::ADS_COOKIE, 'accepted');
        $this->get($url)->assertSee('googlesyndication.com')->assertSee('googletagmanager.com');
        config(['external_tags.google_cmp_ready' => false]);
        $this->get($url.'/ad-check')->assertNotFound();
        $this->get('/en/external-consent/check')->assertExactJson(['analytics' => true, 'ads' => false]);
        $this->get($url)->assertSee('googletagmanager.com')->assertDontSee('googlesyndication.com');
    }

    public function test_google_mode_never_embeds_tags_on_sensitive_pages(): void
    {
        config(['external_tags.google_cmp_ready' => true]);
        SiteIntegrationSetting::current()->update(['ads_enabled' => true]);
        $this->withCookie(ExternalTags::ANALYTICS_COOKIE, 'accepted')->withCookie(ExternalTags::ADS_COOKIE, 'accepted');
        $story = Confession::factory()->create(['locale' => 'en', 'reviews_open' => true]);
        foreach (['/en/my', '/en/write', '/en/search', '/en/moderation/login', '/en/legal/cookies', '/en/confession/'.$story->public_id] as $path) {
            $this->get($path)->assertOk()->assertDontSee('googletagmanager.com')
                ->assertDontSee('googlesyndication.com')->assertDontSee('consent.cookiebot.com');
        }
    }

    public function test_google_feed_ads_recheck_cmp_readiness_on_home_and_topic_pages(): void
    {
        SiteIntegrationSetting::current()->update([
            'ads_enabled' => true,
            'home_slot_enabled' => true, 'home_slot_id' => '11111111',
            'topic_slot_enabled' => true, 'topic_slot_id' => '22222222',
        ]);
        $stories = Confession::factory()->count(config('external_tags.feed_after') + 1)->create(['locale' => 'en']);
        Confession::query()->whereKey($stories->modelKeys())
            ->update(['ad_review_visibility_version' => $stories->first()->refresh()->visibility_version]);
        $this->withCookie(ExternalTags::ANALYTICS_COOKIE, 'accepted')->withCookie(ExternalTags::ADS_COOKIE, 'accepted');
        foreach (['/en' => '11111111', '/en/topics/family' => '22222222'] as $path => $id) {
            config(['external_tags.google_cmp_ready' => true]);
            $page = $this->get($path)->assertOk()->assertSee('googletagmanager.com')->assertDontSee('consent.cookiebot.com')
                ->assertSee('data-ad-slot="'.$id.'"', false)->assertSee('googlesyndication.com');
            $slot = $page->viewData('adSlot');
            $this->withHeader('X-Ad-Version', $slot['version'])->get($slot['check'])->assertNoContent();
            config(['external_tags.google_cmp_ready' => false]);
            $this->get($slot['check'])->assertNotFound();
            $this->get($path)->assertSee('googletagmanager.com')->assertDontSee('googlesyndication.com');
        }
    }

    public function test_disabled_tags_and_unknown_providers_fail_closed_even_with_valid_credentials(): void
    {
        SiteIntegrationSetting::current()->update(['ads_enabled' => true]);
        $this->withCookie(ExternalTags::ANALYTICS_COOKIE, 'accepted')->withCookie(ExternalTags::ADS_COOKIE, 'accepted');
        config(['external_tags.ready' => false, 'external_tags.google_cmp_ready' => true]);
        $this->get('/en/external-consent/check')->assertExactJson(['analytics' => false, 'ads' => false]);
        $this->get('/en')->assertOk()->assertDontSee('googletagmanager.com');

        config(['external_tags.ready' => true, 'external_tags.provider' => 'unknown',
            'external_tags.cookiebot_domain_group' => '40000000-0000-4000-8000-000000000001']);
        $this->get('/en/external-consent/check')->assertExactJson(['analytics' => false, 'ads' => false]);
        $this->get('/en')->assertOk()->assertDontSee('googletagmanager.com')->assertDontSee('consent.cookiebot.com');
        $checks = ReleaseChecks::checks();
        foreach (['consent', 'ga4', 'adsense'] as $name) {
            $this->assertFalse($checks[$name], $name);
        }
    }
}
