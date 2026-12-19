<?php

namespace Tests\Feature;

use App\Models\Confession;
use App\Models\ModeratorGrant;
use App\Models\ModeratorMfa;
use App\Models\User;
use App\Support\Moderation\ModeratorMfaService;
use App\Support\Operations\ReleaseChecks;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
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
        config(['moderation.mfa_key' => base64_encode(random_bytes(32)), 'operations.alert_to' => 'notify@example.test']);
        $this->assertFalse(ReleaseChecks::checks()['mfa']);
        $this->assertTrue(ReleaseChecks::checks()['alerts']);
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
