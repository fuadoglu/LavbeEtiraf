<?php

namespace Tests\Feature;

use App\Support\Lavbe\LocaleRegistry;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PwaManifestTest extends TestCase
{
    use RefreshDatabase;

    public function test_background_manifests_in_every_language_leave_session_history_untouched(): void
    {
        $this->get('/az/moderation/login')->assertOk();
        foreach (app(LocaleRegistry::class)->all() as $locale) {
            $path = '/'.$locale['segment'];
            $this->get($path.'/manifest.webmanifest')
                ->assertOk()->assertHeaderMissing('Set-Cookie')
                ->assertJsonPath('lang', $locale['code'])->assertJsonPath('start_url', $path);
            $this->assertSame(url('/az/moderation/login'), session()->previousUrl());
        }
    }

    public function test_manifest_is_localized_and_referenced_by_the_app_shell(): void
    {
        $this->get('/pt-br/manifest.webmanifest')
            ->assertOk()
            ->assertHeader('Content-Type', 'application/json')
            ->assertJsonPath('lang', 'pt-BR')
            ->assertJsonPath('start_url', '/pt-br')
            ->assertJsonPath('scope', '/')
            ->assertJsonPath('display', 'standalone')
            ->assertJsonPath('icons.0.sizes', '192x192')
            ->assertJsonPath('icons.1.sizes', '512x512');

        $this->get('/az/')
            ->assertOk()
            ->assertSee('/az/manifest.webmanifest', false)
            ->assertSee('apple-touch-icon', false);
        $this->get('/pt-BR/manifest.webmanifest')->assertNotFound();
    }

    public function test_offline_shell_is_static_and_worker_never_handles_html_or_private_routes_as_cached_assets(): void
    {
        $offline = file_get_contents(public_path('offline.html'));
        $offlineCopy = json_decode(file_get_contents(public_path('offline-copy.json')), true, flags: JSON_THROW_ON_ERROR);
        $worker = file_get_contents(public_path('sw.js'));

        $this->assertIsString($offline);
        $this->assertSame(__('lavbe.offline_title', [], 'en'), $offlineCopy['messages']['en']['title']);
        $locales = app(LocaleRegistry::class)->all();
        $this->assertEqualsCanonicalizing(array_column($locales, 'code'), array_keys($offlineCopy['messages']));
        foreach ($locales as $locale) {
            $copy = $offlineCopy['messages'][$locale['code']];
            $this->assertSame(__('lavbe.offline_title', [], $locale['code']), $copy['title']);
            $this->assertSame(__('lavbe.offline_body', [], $locale['code']), $copy['body']);
            $this->assertSame(__('lavbe.retry', [], $locale['code']), $copy['retry']);
            $this->assertSame($locale['dir'], $copy['dir']);
        }
        $this->assertStringContainsString('offline-copy.json', $offline);
        $this->assertStringNotContainsString('confession', strtolower($offline));
        $this->assertSame([192, 192], array_slice(getimagesize(public_path('icons/lavbe-feather-192.png')), 0, 2));
        $this->assertSame([512, 512], array_slice(getimagesize(public_path('icons/lavbe-feather-512.png')), 0, 2));
        $this->assertIsString($worker);
        $this->assertStringContainsString("request.mode === 'navigate'", $worker);
        $this->assertStringContainsString('if (!HASHED_ASSET.test(url.pathname)) return;', $worker);
        $this->assertStringContainsString('url.origin !== self.location.origin', $worker);
        $this->assertStringContainsString("if (response.ok && response.type === 'basic') await cache.put(request, response.clone());", $worker);
    }
}
