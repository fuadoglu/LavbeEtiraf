<?php

namespace Tests\Feature;

use App\Support\Lavbe\LocaleRegistry;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PublisherPageTest extends TestCase
{
    use RefreshDatabase;

    public function test_all_locales_render_complete_publisher_pages_and_preserve_navigation(): void
    {
        config(['lavbe.operator_name' => null, 'lavbe.privacy_email' => null]);
        $slugs = ['about' => 'about', 'contact' => 'contact', 'editorial-policy' => 'editorial'];
        foreach (app(LocaleRegistry::class)->all() as $locale) {
            $base = '/'.$locale['segment'].'/';
            $footer = array_map(fn ($slug) => $base.$slug, array_keys($slugs));
            $this->get($base)->assertOk()->assertSeeInOrder($footer);
            foreach ($slugs as $slug => $key) {
                $copy = trans('publisher.'.$key, [], $locale['code']);
                $this->assertCount($key === 'editorial' ? 3 : 2, $copy['sections']);
                $response = $this->get($base.$slug)->assertOk()
                    ->assertHeader('X-Robots-Tag', 'noindex, nofollow, noarchive')
                    ->assertSee('<meta name="robots" content="noindex,nofollow">', false)
                    ->assertSee('<h1 id="legal-title">'.e($copy['title']).'</h1>', false)
                    ->assertSee($copy['body'])
                    ->assertSeeInOrder($footer)
                    ->assertDontSee('adsbygoogle.js', false)
                    ->assertDontSee('googletagmanager.com', false)
                    ->assertDontSee('myadcenter.google.com')
                    ->assertDontSee('policies.google.com/technologies/partner-sites')
                    ->assertDontSee('mailto:', false);
                $this->assertStringContainsString('no-store', $response->headers->get('Cache-Control'));
                foreach ($copy['sections'] as $section) {
                    $response->assertSee($section['heading'])->assertSee($section['text']);
                }
                $html = $response->getContent();
                $this->assertSame(1, preg_match('/<nav class="site-footer-navigation".*?<\/nav>/s', $html, $nav));
                $this->assertSame(9, substr_count($nav[0], '<a '));
                $this->assertSame(1, substr_count($nav[0], 'aria-current="page"'));
                $this->assertMatchesRegularExpression('~'.preg_quote($base.$slug, '~').'"\s+aria-current="page"~', $nav[0]);
                if ($slug === 'contact') {
                    $response->assertSee($base.'legal/operator')
                        ->assertSee(trans('legal.contact_unavailable', [], $locale['code']));
                }
            }
        }
    }

    public function test_language_and_consent_choices_return_to_the_current_publisher_page(): void
    {
        foreach (['about', 'contact', 'editorial-policy'] as $slug) {
            $this->post('/az/language', ['locale' => 'pt-br', 'return_to' => '/az/'.$slug.'?ignore=1'])
                ->assertStatus(303)->assertHeader('Location', '/pt-br/'.$slug);
            $this->post('/az/reader-consent', ['choice' => 'decline', 'return_to' => '/az/'.$slug.'?ignore=1'])
                ->assertStatus(303)->assertRedirect('/az/'.$slug);
        }
        foreach (['/az/about/extra', '/az/legal/contact', '/az/editorial', '/zz/contact'] as $path) {
            $this->get($path)->assertNotFound();
        }
    }

    public function test_contact_exposes_only_valid_public_information(): void
    {
        config(['lavbe.operator_name' => 'Sample <Publisher>', 'lavbe.privacy_email' => 'privacy@example.invalid']);
        $this->get('/en/contact')->assertOk()->assertSee('Sample <Publisher>')
            ->assertDontSee('Sample <Publisher>', false)
            ->assertSee('mailto:privacy@example.invalid');
        foreach ([
            'unsafe@domain.invalid?bcc=bad',
            'a?bcc=x@domain.invalid',
            'a#x@domain.invalid',
            'a..b@domain.invalid',
            'ab@-domain.invalid',
            'ab@domain..invalid',
        ] as $invalid) {
            config(['lavbe.privacy_email' => $invalid]);
            $this->get('/en/contact')->assertDontSee('mailto:', false)->assertSee(__('legal.contact_unavailable'));
        }
    }
}
