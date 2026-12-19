<?php

namespace Tests\Feature;

use App\Support\Analytics\JobStatus;
use App\Support\Operations\Monitor;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

final class MonitorOperationsTest extends TestCase
{
    use RefreshDatabase;

    public function test_public_probe_is_opaque_and_missing_or_expired_heartbeat_is_an_outage(): void
    {
        $this->get('/scheduler-health')->assertStatus(503)->assertContent('');
        JobStatus::record('heartbeat', true);
        $this->get('/scheduler-health')->assertNoContent()->assertHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
        $this->travel(6)->minutes();
        $this->get('/scheduler-health')->assertStatus(503);
    }

    public function test_operator_alerts_suppress_repeats_but_not_new_events(): void
    {
        $this->freezeSecond();
        config(['operations.alert_to' => 'ops@example.test', 'automation.enabled' => false,
            'app.debug' => false, 'mail.default' => 'smtp', 'services.indexnow.key' => '',
            'growth.restore_checked_on' => today()->toDateString(), 'operations.last_backup' => now()->toDateTimeString()]);
        foreach (['heartbeat', 'readers', 'cache', 'retention'] as $job) {
            JobStatus::record($job, true);
        }
        $this->artisan('lavbe:monitor')->assertSuccessful();
        Cache::put('operations:http-error', true);
        $this->assertSame(['http_5xx'], app(Monitor::class)->signals());
        $this->artisan('lavbe:monitor --notify')->assertExitCode(2);
        Mail::shouldReceive('raw')->once()->with('Lavbe / http_5xx', \Mockery::type('callable'));
        Mail::shouldReceive('raw')->once()->with('Lavbe / readers_failed', \Mockery::type('callable'));
        app()->instance('env', 'production');
        $this->artisan('lavbe:monitor --notify')->assertFailed();
        JobStatus::record('readers', false);
        $this->artisan('lavbe:monitor --notify')->assertFailed();
        $this->artisan('lavbe:monitor --notify')->assertFailed();
    }
}
