<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\SiteIntegrationSetting;
use App\Models\User;
use App\Support\Moderation\ModeratorMfaService;
use App\Support\Operations\ReleaseChecks;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class ReleaseCheckTest extends TestCase
{
    use RefreshDatabase;

    public function test_staging_requires_an_authenticated_tls_virtual_host_and_never_permits_indexing(): void
    {
        app()->instance('env', 'staging');
        config(['app.debug' => false, 'operations.staging_user' => 'synthetic']);
        $this->get('/robots.txt')->assertOk()->assertSee('Disallow: /')->assertDontSee('Sitemap');
        $this->get('/en')->assertForbidden();
        $this->get('https://localhost/en', ['Remote-User' => 'synthetic'])->assertForbidden();
        $this->withServerVariables(['REMOTE_USER' => 'synthetic'])->get('https://localhost/en')->assertOk()
            ->assertHeader('X-Robots-Tag', 'noindex, nofollow, noarchive')
            ->assertHeader('Cache-Control', 'max-age=0, no-store, private');
        app()->instance('env', 'restore');
        $this->get('https://localhost/en')->assertForbidden();
    }

    public function test_demo_content_stops_public_requests_without_mutating_the_data(): void
    {
        Confession::factory()->create(['submission_key_hash' => hash('sha256', 'lavbe-local-az-demo-v2|grief')]);
        $this->get('/az')->assertOk();
        app()->instance('env', 'production');
        $this->get('/az')->assertStatus(503);
        $this->get('/sitemap.xml')->assertStatus(503);
        $this->get('/ready')->assertStatus(503);
        $this->assertDatabaseCount('confessions', 1);
    }

    public function test_mfa_preflight_must_read_active_enrollments_and_alerts_need_a_valid_address(): void
    {
        $user = User::factory()->create();
        ModeratorGrant::query()->create(['user_id' => $user->id, 'role' => 'admin', 'locale' => '*', 'reason' => 'Synthetic release test']);
        config(['moderation.mfa_key' => base64_encode(random_bytes(32)), 'moderation.local_skip_mfa' => false,
            'moderation.allow_bootstrap' => false, 'operations.alert_to' => 'invalid']);
        $service = app(ModeratorMfaService::class);
        ModeratorMfa::query()->create(['user_id' => $user->id, 'confirmed_at' => now(),
            'secret_ciphertext' => $service->encryptSecret($service->newSecret())]);
        $this->assertTrue(ReleaseChecks::checks()['mfa']);
        $this->assertFalse(ReleaseChecks::checks()['alerts']);
        config(['app.key' => base64_decode(config('moderation.mfa_key')), 'operations.alert_to' => 'notify@example.test']);
        $this->assertFalse(ReleaseChecks::checks()['mfa']);
        $this->assertFalse(ReleaseChecks::checks()['alerts']);
        config(['moderation.mfa_key' => base64_encode(random_bytes(32)), 'operations.alert_to' => 'notify@synthetic.unit']);
        $this->assertFalse(ReleaseChecks::checks()['mfa']);
        $this->assertTrue(ReleaseChecks::checks()['alerts']);
    }

    public function test_google_html_verification_is_optional_and_only_on_the_canonical_production_homepage(): void
    {
        Http::preventStrayRequests();
        config(['app.url' => 'https://journal.test', 'app.debug' => false,
            'services.search_console.verification' => 'synthetic_Token-123']);
        $tag = '<meta name="google-site-verification" content="synthetic_Token-123">';
        $this->get('https://journal.test/az')->assertOk()->assertDontSee('google-site-verification');
        app()->instance('env', 'production');
        foreach (['az', 'ja', 'pt-br'] as $locale) {
            $this->get('https://journal.test/'.$locale)->assertOk()->assertSee($tag, false);
        }
        foreach (['http://journal.test/az', 'https://other.test/az', 'https://journal.test/az/topics/family',
            'https://journal.test/az/write', 'https://journal.test/az?sort=weekly'] as $url) {
            $this->get($url)->assertOk()->assertDontSee('google-site-verification');
        }
        config(['services.search_console.verification' => '<meta name="unexpected">']);
        $this->get('https://journal.test/az')->assertOk()->assertDontSee('google-site-verification');
        $this->assertFalse(ReleaseChecks::checks()['search_verification']);
    }

    public function test_a_malformed_retention_interval_never_turns_into_a_shorter_deletion_period(): void
    {
        $key = 'LAVBE_RETAIN_REJECTED_DAYS';
        $prior = $_SERVER[$key] ?? null;
        config(['operations.retention_approved' => true, 'retention.resolved_days' => 30, 'retention.deleted_participation_days' => 30]);
        try {
            foreach (['1 month', '2.5', 'true', '1e2', '0', '-1'] as $invalid) {
                $_SERVER[$key] = $invalid;
                config(['retention.rejected_days' => (require config_path('retention.php'))['rejected_days']]);
                $this->assertFalse(ReleaseChecks::retention());
            }
            $_SERVER[$key] = '30';
            config(['retention.rejected_days' => (require config_path('retention.php'))['rejected_days']]);
            $this->assertTrue(ReleaseChecks::retention());
        } finally {
            if ($prior === null) {
                unset($_SERVER[$key]);
            } else {
                $_SERVER[$key] = $prior;
            }
        }
    }

    public function test_preflight_reports_missing_files_and_migrations_without_changing_them(): void
    {
        $tmp = sys_get_temp_dir().'/lavbe-assets-'.bin2hex(random_bytes(8));
        File::makeDirectory($tmp.'/build/assets', 0700, true);
        try {
            $this->assertFalse(ReleaseChecks::assets($tmp));
            $manifest = json_decode(File::get(public_path('build/manifest.json')), true);
            $manifest = array_fill_keys(array_keys($manifest), ['file' => 'assets/fixture.js']);
            File::put($tmp.'/build/manifest.json', json_encode($manifest));
            $this->assertFalse(ReleaseChecks::assets($tmp));
            File::put($tmp.'/build/assets/fixture.js', 'fixture');
            $this->assertTrue(ReleaseChecks::assets($tmp));
            File::put($tmp.'/hot', 'http://localhost');
            $this->assertFalse(ReleaseChecks::assets($tmp));
        } finally {
            File::deleteDirectory($tmp);
        }
        $this->assertTrue(ReleaseChecks::checks()['migrations']);
        DB::table('migrations')->where('id', DB::table('migrations')->max('id'))->delete();
        $this->assertFalse(ReleaseChecks::checks()['migrations']);
        $this->get('/ready')->assertStatus(503);
    }

    public function test_enabled_services_require_valid_settings_without_contacting_providers(): void
    {
        Http::preventStrayRequests();
        $settings = SiteIntegrationSetting::current();
        $settings->update(['ga4_enabled' => true, 'ads_enabled' => true, 'ads_txt_enabled' => true]);
        config(['external_tags.ready' => true, 'external_tags.cookiebot_domain_group' => 'invalid',
            'services.search_console.automation' => true, 'services.indexnow.key' => 'bad',
            'session.secure' => true, 'session.encrypt' => true, 'session.driver' => 'database', 'session.http_only' => false,
            'app.key' => 'bad', 'app.url' => 'https://journal.local',
            'mail.default' => 'smtp', 'mail.from.address' => 'hello@example.com']);
        $checks = ReleaseChecks::checks();
        foreach (['app_key', 'https', 'sessions', 'mail', 'consent', 'ga4', 'adsense', 'indexnow', 'search_console'] as $name) {
            $this->assertFalse($checks[$name], $name);
        }
        $settings->update(['ga4_enabled' => false, 'ads_enabled' => false, 'ads_txt_enabled' => false]);
        config(['external_tags.ready' => false, 'services.search_console.automation' => false, 'services.indexnow.key' => '',
            'session.http_only' => true, 'app.key' => 'base64:'.base64_encode(random_bytes(32)), 'app.url' => 'https://journal.test']);
        $checks = ReleaseChecks::checks();
        foreach (['app_key', 'https', 'sessions', 'consent', 'ga4', 'adsense', 'indexnow', 'search_console'] as $name) {
            $this->assertTrue($checks[$name], $name);
        }
    }

    public function test_technical_readiness_is_separate_from_release_and_policy_checks(): void
    {
        config(['lavbe.operator_name' => null, 'lavbe.privacy_email' => null, 'operations.retention_approved' => false]);
        $this->get('/ready')->assertOk();
        $this->artisan('lavbe:release-check')->assertFailed();
        $checks = ReleaseChecks::checks();
        foreach (['production', 'staff', 'mfa', 'operator', 'retention', 'scheduler'] as $key) {
            $this->assertFalse($checks[$key]);
        }
        DB::table('scheduled_job_statuses')->insert(['job' => 'heartbeat', 'succeeded_at' => now()]);
        $this->assertTrue(ReleaseChecks::checks()['scheduler']);
        $this->travel(6)->minutes();
        $this->assertFalse(ReleaseChecks::checks()['scheduler']);
        config(['growth.restore_checked_on' => '2026-02-31']);
        $this->assertFalse(ReleaseChecks::checks()['restore']);
        app()->instance('env', 'production');
        $this->artisan('lavbe:prune-moderation-data --apply')->assertFailed();
        $this->artisan('lavbe:prune-moderation-data')->assertSuccessful();
    }
}
