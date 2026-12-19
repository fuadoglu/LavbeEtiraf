<?php

namespace Tests\Feature;

use App\Models\Confession;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class SearchConsoleTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
        $this->travelTo(now()->setDate(2026, 12, 17));
        $this->app->detectEnvironment(fn () => 'production');
        config(['app.debug' => false, 'app.url' => 'https://example.test', 'services.search_console.property' => 'sc-domain:example.test',
            'services.search_console.token' => 'synthetic']);
    }

    public function test_manual_search_tools_cannot_send_urls_to_external_hosts_in_isolated_environments(): void
    {
        Http::fake();
        foreach (['testing', 'local', 'staging', 'restore', 'production'] as $environment) {
            $this->app->detectEnvironment(fn () => $environment);
            config(['app.debug' => $environment === 'production']);
            $this->artisan('lavbe:search-console 2026-12 --locale=az --inspect')->assertExitCode(2);
            $this->artisan('lavbe:seo-audit --locale=az')->assertFailed();
        }
        Http::assertNothingSent();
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

    public function test_country_snapshot_is_scoped_to_month_and_language_and_does_not_replace_language_totals(): void
    {
        $total = ['rows' => [['impressions' => 300, 'clicks' => 30]]];
        Http::fakeSequence()
            ->push($total)->push(['responseAggregationType' => 'byPage', 'rows' => [
                ['keys' => ['bra'], 'impressions' => 100.0, 'clicks' => 20.0, 'ctr' => 0.2],
                ['keys' => ['USA'], 'impressions' => 10, 'clicks' => 2],
            ]])
            ->push($total)->push(['rows' => [['keys' => ['bra'], 'impressions' => 200, 'clicks' => 24]]])
            ->push($total)->push(['responseAggregationType' => 'byPage'])
            ->push($total);
        foreach ([['en', '2026-12'], ['pt-BR', '2026-11']] as [$locale, $month]) {
            DB::table('growth_search_countries')->insert(compact('month', 'locale') + [
                'country' => 'USA', 'impressions' => 2, 'clicks' => 0, 'fetched_at' => now(),
            ]);
        }

        $command = 'lavbe:search-console 2026-12 --locale=pt-br';
        $this->artisan($command.' --countries')->assertSuccessful();
        $this->assertDatabaseHas('growth_months', ['locale' => 'pt-BR', 'impressions' => 300, 'clicks' => 30]);
        $this->assertDatabaseHas('growth_search_countries', ['locale' => 'pt-BR', 'country' => 'BRA', 'impressions' => 100, 'clicks' => 20]);
        $this->assertDatabaseCount('growth_search_countries', 4);
        $this->artisan($command.' --countries')->assertSuccessful();
        $this->artisan($command.' --countries')->assertSuccessful();
        $this->artisan($command)->assertSuccessful();
        $this->assertDatabaseCount('growth_search_countries', 3);
        $this->assertDatabaseMissing('growth_search_countries', ['locale' => 'pt-BR', 'month' => '2026-12', 'country' => 'USA']);
        $this->assertDatabaseHas('growth_search_countries', ['locale' => 'pt-BR', 'country' => 'BRA', 'impressions' => 200, 'clicks' => 24]);
        Http::assertSentCount(7);
        Http::assertSent(fn ($r) => ($r['dimensions'] ?? null) === ['country']
            && $r['startDate'] === '2026-12-01' && $r['dataState'] === 'final'
            && $r['aggregationType'] === 'byPage' && $r['type'] === 'web'
            && str_contains(data_get($r->data(), 'dimensionFilterGroups.0.filters.0.expression', ''), '/pt-br(/|[?]|$)'));
    }

    #[DataProvider('malformedCountryReports')]
    public function test_country_errors_do_not_commit_partial_languages_or_overwrite_existing_reports(array $bad): void
    {
        $total = ['rows' => [['impressions' => 50, 'clicks' => 5]]];
        Http::fakeSequence()->push($total)->push(['rows' => [['keys' => ['usa'], 'impressions' => 45, 'clicks' => 3]]])
            ->push($total)->push($bad);
        DB::table('growth_search_countries')->insert([
            'month' => '2026-12', 'locale' => 'en', 'country' => 'AUS', 'impressions' => 123, 'clicks' => 1, 'fetched_at' => now(),
        ]);
        $this->artisan('lavbe:search-console 2026-12 --countries')->assertFailed();
        Http::assertSentCount(4);
        $this->assertDatabaseCount('growth_months', 0);
        $this->assertDatabaseCount('growth_search_countries', 1);
        $this->assertDatabaseHas('growth_search_countries', ['country' => 'AUS', 'impressions' => 123]);
        $this->assertDatabaseCount('moderation_audits', 0);
    }

    public static function malformedCountryReports(): array
    {
        $valid = ['keys' => ['usa'], 'impressions' => 10, 'clicks' => 1];

        return [
            'duplicate' => [['rows' => [$valid, ['keys' => ['USA']] + $valid]]],
            'extra dimension' => [['rows' => [['keys' => ['usa', 'synthetic query']] + $valid]]],
            'invalid key' => [['rows' => [['keys' => ['a/a']] + $valid]]],
            'non-integer' => [['rows' => [['impressions' => 1.2] + $valid]]],
            'invalid ratio' => [['rows' => [['clicks' => 11] + $valid]]],
            'invalid type' => [['responseAggregationType' => 'byProperty', 'rows' => [$valid]]],
            'malformed' => [['responseAggregationType' => 'byPage', 'rows' => null]],
        ];
    }

    public function test_invalid_config_is_inert(): void
    {
        config(['services.search_console.token' => null]);
        $this->artisan('lavbe:search-console 2026-12')->assertExitCode(2);
        Http::assertNothingSent();
    }
}
