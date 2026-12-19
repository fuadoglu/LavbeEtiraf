<?php

namespace Tests\Feature;

use App\Models\Confession;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class SearchConsoleTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
        $this->travelTo(now()->setDate(2026, 12, 17));
        config(['app.url' => 'https://example.test', 'services.search_console.property' => 'sc-domain:example.test',
            'services.search_console.token' => 'synthetic']);
    }

    public function test_counts_only_approved_urls_and_preserves_existing_inspections(): void
    {
        $story = Confession::factory()->create(['locale' => 'pt-BR']);
        Confession::factory()->create(['locale' => 'pt-BR', 'status' => 'withdrawn']);
        Http::fake([
            'www.googleapis.com/*' => Http::response(['rows' => [['impressions' => 214.0, 'clicks' => 28]]]),
            'searchconsole.googleapis.com/*' => Http::response(['inspectionResult' => ['indexStatusResult' => ['verdict' => 'PASS']]]),
        ]);
        $this->artisan('lavbe:search-console 2026-12 --locale=pt-BR --inspect')->assertSuccessful();
        $this->artisan('lavbe:search-console 2026-12 --locale=pt-BR')->assertSuccessful();
        Http::assertSentCount(3);
        Http::assertSent(fn ($r) => ($r['inspectionUrl'] ?? '') === 'https://example.test/pt-br/confession/'.$story->public_id);
        Http::assertSent(fn ($r) => str_contains(data_get($r->data(), 'dimensionFilterGroups.0.filters.0.expression', ''), '/pt-br(/|[?]|$)'));
        $this->assertDatabaseHas('growth_months', ['month' => '2026-12', 'locale' => 'pt-BR', 'indexed_pages' => 1, 'clicks' => 28, 'impressions' => 214]);
        $this->assertDatabaseCount('growth_months', 1);
    }

    public function test_failed_requests_do_not_write_a_partial_month(): void
    {
        Http::fakeSequence()->push(['rows' => [['impressions' => 12, 'clicks' => 1]]])->pushStatus(429);
        $this->artisan('lavbe:search-console 2026-12')->assertFailed();
        $this->assertDatabaseCount('growth_months', 0);
    }

    public function test_invalid_config_is_inert(): void
    {
        config(['services.search_console.token' => null]);
        $this->artisan('lavbe:search-console 2026-12')->assertExitCode(2);
        Http::assertNothingSent();
    }
}
