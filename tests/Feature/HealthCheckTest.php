<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class HealthCheckTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config(['session.driver' => 'array']);
    }

    public function test_health_endpoint_returns_successful_response(): void
    {
        $this->get('/up')->assertOk();
    }

    public function test_readiness_requires_the_database_and_schema(): void
    {
        $this->getJson('/ready')->assertOk()->assertExactJson(['status' => 'ready'])
            ->assertHeader('Cache-Control', 'no-store, private');

        $latest = DB::table('migrations')->orderByDesc('id')->value('migration');
        DB::table('migrations')->where('migration', $latest)->delete();
        $this->getJson('/ready')->assertStatus(503)->assertExactJson(['status' => 'unavailable']);
        $this->get('/up')->assertOk();
    }

    public function test_readiness_handles_a_schema_missing_despite_the_migration_record(): void
    {
        Schema::rename('confessions', 'missing_confessions');

        $this->getJson('/ready')->assertStatus(503)->assertExactJson(['status' => 'unavailable']);
    }

    public function test_homepage_is_server_rendered_with_lavbe_identity(): void
    {
        $this->get('/en/')
            ->assertOk()
            ->assertSee('Lavbe')
            ->assertSee('Confession Valley')
            ->assertSee('All')
            ->assertSee('Read')
            ->assertSee('Write')
            ->assertSee('My space');
    }
}
