<?php

namespace Tests\Feature;

use App\Support\Analytics\ExternalTags;
use App\Support\Analytics\PublicTraffic;
use App\Support\Analytics\UniqueReadCounter;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class FirstVisitConsentTest extends TestCase
{
    use RefreshDatabase;

    public function test_first_visit_offers_three_choices_together_without_granting_any(): void
    {
        $response = $this->get('/az')->assertOk()
            ->assertSee('data-cookie-notice="', false)
            ->assertSeeInOrder([
                __('consent.all_short'), '/az/legal/cookies#cookie-choices',
                '<details class="reader-notice-options">', '<summary>',
                'value="accept_all"', 'value="decline_all"', '</details>',
            ], false)
            ->assertSee('value="accept_all"', false)
            ->assertSee('value="decline_all"', false)
            ->assertSee('/az/legal/cookies#cookie-choices', false)
            ->assertSee(__('consent.all_body'))
            ->assertDontSee('googletagmanager.com')->assertDontSee('googlesyndication.com');

        foreach ($this->preferences() as $name) {
            $response->assertCookieMissing($name);
        }
        $response->assertCookieMissing(UniqueReadCounter::COOKIE_NAME);
        $this->get('/az/legal/cookies')->assertOk()->assertDontSee('data-cookie-notice=')
            ->assertSeeInOrder(['id="cookie-choices"', 'value="accept_all"', 'value="decline_all"', 'reader-consent-settings-title', 'data-external-consent="analytics"', 'data-external-consent="ads"'], false);
        $this->get('/az/moderation/login')->assertOk()->assertDontSee('data-cookie-notice=');
    }

    public function test_one_action_saves_three_independent_preferences_and_preserves_the_feed(): void
    {
        foreach (['accept_all' => 'accepted', 'decline_all' => 'declined'] as $choice => $stored) {
            $response = $this->post('/az/reader-consent', [
                'choice' => $choice,
                'return_to' => '/az?sort=weekly&page=2&ignore=1',
            ])->assertStatus(303)->assertRedirect('/az?sort=weekly&page=2')
                ->assertCookieMissing(PublicTraffic::COOKIE);
            foreach ($this->preferences() as $name) {
                $response->assertCookie($name, $stored);
                $cookie = $response->getCookie($name);
                $this->assertTrue($cookie->isHttpOnly());
                $this->assertSame('lax', $cookie->getSameSite());
                $this->assertSame('/', $cookie->getPath());
                $this->assertEqualsWithDelta(now()->addDays(config('analytics.reader_consent_days'))->timestamp, $cookie->getExpiresTime(), 5);
            }
            if ($stored === 'declined') {
                $response->assertCookieExpired(UniqueReadCounter::COOKIE_NAME);
            } else {
                $response->assertCookieMissing(UniqueReadCounter::COOKIE_NAME);
            }
            $this->withCookies(array_fill_keys($this->preferences(), $stored))
                ->get('/en')->assertOk()->assertDontSee('data-cookie-notice=');
        }
    }

    public function test_existing_individual_choices_are_not_overwritten_by_a_new_visit_or_reader_change(): void
    {
        $this->withCookie(ExternalTags::ADS_COOKIE, 'declined')
            ->get('/az')->assertOk()->assertDontSee('data-cookie-notice=')
            ->assertCookieMissing(ExternalTags::ADS_COOKIE);
        $this->post('/az/reader-consent', ['choice' => 'accept', 'return_to' => '/az/legal/cookies'])
            ->assertRedirect('/az/legal/cookies#cookie-choices')
            ->assertCookie(config('analytics.reader_consent_cookie_name'), 'accepted')
            ->assertCookieMissing(ExternalTags::ADS_COOKIE)->assertCookieMissing(ExternalTags::ANALYTICS_COOKIE);
        $this->post('/az/external-consent', ['purpose' => 'analytics', 'choice' => 'decline'])
            ->assertCookie(ExternalTags::ANALYTICS_COOKIE, 'declined')
            ->assertCookieMissing(ExternalTags::ADS_COOKIE)->assertCookieMissing(config('analytics.reader_consent_cookie_name'));
    }

    public function test_query_parameters_or_ambiguous_submissions_cannot_grant_permission(): void
    {
        foreach ([
            $this->post('/az/reader-consent?choice=accept_all'),
            $this->post('/az/reader-consent', ['choice' => 'anything']),
            $this->post('/az/reader-consent', ['choice' => ['accept_all']]),
            $this->post('/az/external-consent?purpose=ads&choice=accept'),
            $this->post('/az/search', ['choice' => 'anything']),
        ] as $response) {
            $response->assertStatus(422);
            foreach ($this->preferences() as $name) {
                $response->assertCookieMissing($name);
            }
        }
    }

    private function preferences(): array
    {
        return [config('analytics.reader_consent_cookie_name'), ExternalTags::ANALYTICS_COOKIE, ExternalTags::ADS_COOKIE];
    }
}
