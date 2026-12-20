<?php

namespace Tests\Feature;

use App\Models\Confession;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

final class WebmasterAdaptersTest extends TestCase
{
    use RefreshDatabase;

    private const SITE = 'https://lavbe.example';

    private const YANDEX = 'https://api.webmaster.yandex.net/v4/user/17/hosts/https%3Alavbe.example%3A443/';

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
        $this->freezeSecond();
    }

    private function configure(): void
    {
        $this->app->detectEnvironment(fn () => 'production');
        config([
            'app.url' => self::SITE.'/', 'app.debug' => false,
            'search_providers.bing.enabled' => true, 'search_providers.bing.token' => 'synthetic-bing',
            'search_providers.yandex.enabled' => true, 'search_providers.yandex.token' => 'synthetic-yandex',
            'search_providers.yandex.user_id' => '17', 'search_providers.yandex.host_id' => 'https:lavbe.example:443',
        ]);
    }

    private function sync(string $engine, array $parameters = []): int
    {
        return Artisan::call('lavbe:webmaster-evidence', ['engine' => $engine] + $parameters);
    }

    private function story(array $fields = []): Confession
    {
        return Confession::factory()->create($fields + ['published_at' => now()->subDay()])->refresh();
    }

    private function url(Confession $story): string
    {
        return self::SITE.'/'.strtolower($story->locale).'/confession/'.$story->public_id;
    }

    private function bingInfo(Confession $story, int $time): array
    {
        return ['d' => [
            'Url' => $this->url($story), 'IsPage' => true, 'HttpStatus' => 200,
            'LastCrawledDate' => '/Date('.$time.'000-0700)/',
        ]];
    }

    public function test_both_providers_are_opt_in_and_reject_invalid_settings_before_network_io(): void
    {
        Http::fake();
        $this->story();
        $this->assertFalse(config('search_providers.bing.enabled'));
        $this->assertFalse(config('search_providers.yandex.enabled'));
        $this->assertSame(2, $this->sync('bing'));
        $this->assertSame(2, $this->sync('yandex'));
        $this->configure();
        $this->assertSame(2, $this->sync('naver'));
        foreach ([['--limit' => '0'], ['--limit' => '6'], ['--sample-offset' => '0'], ['--after-id' => '1e4']] as $parameters) {
            $this->assertSame(2, $this->sync('bing', $parameters));
        }
        foreach ([['--limit' => '1'], ['--after-id' => '1'], ['--sample-offset' => '50000'], ['--sample-offset' => '-1']] as $parameters) {
            $this->assertSame(2, $this->sync('yandex', $parameters));
        }
        foreach ([
            ['app.url' => 'http://lavbe.example'], ['app.url' => self::SITE.'/path'], ['app.debug' => true],
            ['search_providers.yandex.host_id' => 'https:another.example:443'], ['search_providers.yandex.user_id' => '17/extra'],
            ['search_providers.yandex.token' => "broken\nheader"],
        ] as $settings) {
            $this->configure();
            config($settings);
            $this->assertSame(2, $this->sync('yandex'));
        }
        $this->configure();
        config(['search_providers.bing.token' => '']);
        $this->assertSame(2, $this->sync('bing'));
        $this->configure();
        $this->app->detectEnvironment(fn () => 'staging');
        $this->assertSame(2, $this->sync('bing'));
        Http::assertNothingSent();
    }

    public function test_bing_sends_only_current_public_canonicals_and_http_200_proves_only_crawl(): void
    {
        $this->configure();
        $this->story(['status' => 'withdrawn']);
        $this->story(['status' => 'hidden']);
        $this->story(['published_at' => now()->addDay()]);
        $this->story(['deleted_at' => now()]);
        $this->story()->publicRevision()->update(['status' => 'pending']);
        $first = $this->story(['locale' => 'pt-BR']);
        $second = $this->story();
        $crawl = now()->subHour();
        Http::fake(fn () => Http::response($this->bingInfo($first, $crawl->timestamp)));
        $this->assertSame(0, $this->sync('bing', ['--limit' => '1']));
        $this->assertStringContainsString('--after-id='.$first->id, Artisan::output());
        Http::assertSentCount(1);
        Http::assertSent(function (Request $request) use ($first) {
            parse_str(parse_url($request->url(), PHP_URL_QUERY), $query);

            return $request->method() === 'GET' && $request->hasHeader('Authorization', 'Bearer synthetic-bing')
                && str_starts_with($request->url(), 'https://ssl.bing.com/webmaster/api.svc/json/GetUrlInfo?')
                && $query === ['siteUrl' => self::SITE.'/', 'url' => '"'.$this->url($first).'"'] && $request->body() === '';
        });
        $this->assertDatabaseHas('search_evidence', [
            'confession_id' => $first->id, 'public_revision_id' => $first->public_revision_id,
            'site_key' => hash('sha256', self::SITE), 'engine' => 'bing', 'source' => 'api',
            'signal' => 'crawled', 'observed_at' => $crawl->toDateTimeString(), 'value' => null,
        ]);
        $this->assertSame(0, $this->sync('bing', ['--limit' => '1']));
        $this->assertStringContainsString('duplicate=1', Artisan::output());
        $this->assertSame(0, $this->sync('bing', ['--after-id' => (string) $first->id]));
        Http::assertSentCount(3);
        Http::assertSent(fn (Request $request) => str_contains($request->url(), $second->public_id));
        $this->assertDatabaseCount('search_evidence', 1);
    }

    public function test_bing_skips_future_stale_or_retracted_and_never_infers_indexing_from_discovery(): void
    {
        $this->configure();
        [$a, $b, $c, $d, $e] = array_map(fn () => $this->story(), range(1, 5));
        Http::fake(function (Request $request) use ($a, $b, $c, $d, $e) {
            $url = $request->url();
            if (str_contains($url, $a->public_id)) {
                return Http::response($this->bingInfo($a, now()->addHour()->timestamp));
            }
            if (str_contains($url, $b->public_id)) {
                return Http::response($this->bingInfo($b, now()->subDays(2)->timestamp));
            }
            if (str_contains($url, $c->public_id)) {
                return Http::response(['d' => ['Url' => $this->url($c), 'IsPage' => true, 'DiscoveryDate' => '/Date(1000000000000)/']]);
            }
            if (str_contains($url, $d->public_id)) {
                return Http::response(['d' => ['Url' => $this->url($d), 'IsPage' => false]]);
            }
            $e->update(['status' => 'hidden']);

            return Http::response($this->bingInfo($e, now()->subHour()->timestamp));
        });
        $this->assertSame(0, $this->sync('bing'));
        Http::assertSentCount(5);
        $this->assertDatabaseCount('search_evidence', 0);
    }

    public function test_yandex_distinguishes_search_verdict_from_crawl_and_ignores_wrong_hosts_and_old_versions(): void
    {
        $this->configure();
        $yes = $this->story();
        $no = $this->story(['locale' => 'pt-BR']);
        $updated = $this->story(['public_updated_at' => now()->subMinutes(30)]);
        $hidden = $this->story(['status' => 'hidden']);
        $unknown = $this->story();
        $time = now()->subHour()->toIso8601String();
        $row = ['search_status' => ['searchable' => true, 'last_access' => $time], 'update_date' => now()->toIso8601String()];
        Http::fake(fn () => Http::response(['urls' => [
            ['url' => $this->url($yes), 'indexing_status' => ['status' => 'HTTP_2XX', 'http_code' => 200, 'access_date' => $time]] + $row,
            ['url' => $this->url($no), 'search_status' => ['searchable' => false, 'excluded_url_status' => 'NO_INDEX', 'last_access' => $time]] + $row,
            ['url' => $this->url($hidden)] + $row, ['url' => $this->url($updated)] + $row,
            ['url' => $this->url($unknown), 'indexing_status' => ['status' => 'OTHER']],
            ['url' => $this->url($unknown).'?x=1'] + $row,
            ['url' => str_replace('/az/', '/en/', $this->url($unknown))] + $row,
            ['url' => str_replace('lavbe.example', 'elsewhere.example', $this->url($unknown))] + $row,
        ]]));
        $this->assertSame(0, $this->sync('yandex'));
        Http::assertSentCount(1);
        Http::assertSent(fn (Request $request) => $request->method() === 'GET' && $request->hasHeader('Authorization', 'OAuth synthetic-yandex')
            && $request->url() === self::YANDEX.'important-urls');
        $this->assertDatabaseCount('search_evidence', 3);
        foreach ([[$yes, 'indexed'], [$no, 'excluded'], [$yes, 'crawled']] as [$story, $signal]) {
            $this->assertDatabaseHas('search_evidence', [
                'confession_id' => $story->id, 'engine' => 'yandex', 'source' => 'api', 'signal' => $signal,
                'observed_at' => ($signal === 'crawled' ? now()->subHour() : now())->toDateTimeString(),
            ]);
        }
    }

    public function test_yandex_samples_are_positive_only_and_preserve_the_provider_version_time(): void
    {
        $this->configure();
        $sample = $this->story();
        $this->story();
        $time = now()->subHour();
        Http::fake(fn () => Http::response(['count' => 50000, 'samples' => [[
            'url' => $this->url($sample), 'last_access' => $time->copy()->setTimezone('Europe/Moscow')->format('Y-m-d\TH:i:s,000O'), 'title' => 'Synthetic title',
        ]]]));
        $this->assertSame(0, $this->sync('yandex', ['--sample-offset' => '49999']));
        Http::assertSentCount(1);
        Http::assertSent(fn (Request $request) => $request->url() === self::YANDEX.'search-urls/in-search/samples?offset=49999&limit=1');
        $this->assertDatabaseCount('search_evidence', 1);
        $this->assertDatabaseHas('search_evidence', [
            'confession_id' => $sample->id, 'engine' => 'yandex', 'signal' => 'indexed', 'observed_at' => $time->toDateTimeString(),
        ]);
        $this->assertStringNotContainsString('Synthetic title', json_encode(DB::table('search_evidence')->get(), JSON_THROW_ON_ERROR));
    }

    public function test_failures_are_bounded_atomic_and_redacted(): void
    {
        $this->configure();
        $first = $this->story();
        $second = $this->story();
        $sequence = Http::sequence();
        $marker = 'sensitive-'.$second->public_id;
        $sequence->push($this->bingInfo($first, now()->subHour()->timestamp))->push($marker, 429)
            ->push($marker, 302, ['Location' => 'https://elsewhere.example/'])->push($marker, 401)
            ->push(['urls' => [['url' => $this->url($first), 'search_status' => ['searchable' => 'false']]]])
            ->push(['urls' => [['url' => $this->url($second), 'search_status' => ['searchable' => false, 'last_access' => '2026-02-31T00:00:00Z']]]])
            ->push(['urls' => [], 'large' => str_repeat('a', config('search_providers.response_bytes'))]);
        Http::fake(['*' => $sequence]);
        foreach (['bing', 'yandex', 'yandex', 'yandex', 'yandex', 'yandex'] as $engine) {
            $this->assertSame(1, $this->sync($engine));
            $this->assertStringNotContainsString($second->public_id, Artisan::output());
            $this->assertStringNotContainsString('synthetic-', Artisan::output());
        }
        Http::assertSentCount(7);
        $this->assertDatabaseCount('search_evidence', 0);
    }
}
