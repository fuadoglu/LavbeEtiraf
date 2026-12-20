<?php

// Internal subprocess for seo_bench.py. Never call artisan via a child process.
use App\Models\Confession;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\SubtopicClassifier;
use App\Support\Lavbe\Subtopics;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\Utils;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Contracts\Http\Kernel as HttpKernel;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Symfony\Component\HttpFoundation\StreamedResponse;

function benchCheck(bool $ok, string $label): void
{
    if (! $ok) {
        fwrite(STDERR, 'SEO benchmark: '.$label.PHP_EOL);
        exit(2);
    }
}

function benchGuard(string $phase, int $size, int $samples): string
{
    $work = getenv('LAVBE_BENCH');
    $key = getenv('APP_KEY');
    $db = $work.'/bench.sqlite';
    benchCheck(PHP_SAPI === 'cli' && in_array($phase, ['catalogue', 'leader', 'peer'], true)
        && in_array($size, [1000, 100000], true) && $samples >= 1 && $samples <= 50
        && $work && realpath($work) === $work && str_starts_with(basename($work), 'lavbe-seo-')
        && (fileperms($work) & 0077) === 0
        && getenv('APP_ENV') === 'testing' && getenv('APP_DEBUG') === 'false'
        && getenv('APP_URL') === 'http://localhost' && getenv('DB_CONNECTION') === 'sqlite'
        && ! getenv('DB_URL') && ! getenv('DATABASE_URL') && getenv('DB_DATABASE') === $db
        && realpath($db) === $db && is_file($db) && stat($db)['nlink'] === 1
        && (($phase === 'catalogue') === (filesize($db) === 0))
        && $key && str_starts_with($key, 'base64:') && is_file($work.'/marker')
        && file_get_contents($work.'/marker') === hash('sha256', $key.$db)
        && ! is_file($work.'/.env') && ! is_file($work.'/.env.testing')
        && ! is_file($work.'/config.php') && ! is_file('public/hot')
        && ! ini_get('allow_url_fopen') && ! function_exists('curl_exec')
        && ! function_exists('curl_multi_exec') && ! function_exists('stream_socket_client'),
        'isolated CLI environment required');
    foreach (['CONFIG', 'SERVICES', 'PACKAGES', 'ROUTES', 'EVENTS'] as $cache) {
        benchCheck(getenv('APP_'.$cache.'_CACHE') === $work.'/'.strtolower($cache).'.php', 'cache isolation');
    }
    benchCheck(getenv('VIEW_COMPILED_PATH') === $work.'/compiled'
        && getenv('LARAVEL_STORAGE_PATH') === $work.'/storage', 'storage isolation');

    return $work;
}

function benchId(int $n): string
{
    return sprintf('00000000-0000-4000-8000-%012x', $n);
}

/**
 * Seed the approved read model only. No search, owner or provider records are copied.
 * A fixed 16-row lead-in fills the same first page of the probe subtopic at both scales.
 */
function benchSeed(int $size, bool $daily = false): string
{
    $catalog = app(LocaleRegistry::class)->catalog();
    $codes = array_column($catalog['locales'], 'code');
    $keys = array_column($catalog['categories'], 'key');
    $topics = [];
    foreach ($keys as $key) {
        $topics[$key] = app(Subtopics::class)->keys($key);
    }
    benchCheck(count($codes) === 17 && count($keys) === 12
        && array_sum(array_map('count', $topics)) === 72, 'catalogue contract');
    $pdo = DB::connection()->getPdo();
    $story = $pdo->prepare("INSERT INTO confessions
        (id,locale,category_key,title,body,public_id,author_alias,public_revision_id,first_published_at,published_at,public_updated_at,status,origin,ever_public)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,'public','human',1)");
    $revision = $pdo->prepare("INSERT INTO confession_revisions
        (id,confession_id,revision,title,body,category_key,subtopic_key,status)
        VALUES(?,?,1,?,?,?,?,'approved')");
    $topic = $pdo->prepare("INSERT INTO confession_subtopics
        (confession_id,revision_id,locale,category_key,subtopic_key,content_hash,method)
        VALUES(?,?,?,?,?,?,'author')");
    $event = $pdo->prepare("INSERT INTO moderation_outbox
        (event_key,target_public_id,event_type,visibility_version,revision_id,revision_hash,locale,category_key,occurred_at)
        VALUES(?,?,'publish',1,?,?,?,?,?)");
    $hash = hash_init('sha256');
    $at = now()->timestamp;
    $pdo->beginTransaction();
    // Point to the approved revisions only after both sides of the cyclic FK exist.
    // This avoids quadratic SQLite scans for deferred, unindexed reverse references.
    $limit = $daily ? 100 : $size;
    for ($i = 0; $i < $limit; $i++) {
        $n = ($daily ? $size : 0) + $i + 1;
        $cursor = max(0, $i - ($daily ? 0 : 16));
        $language = $cursor % 17;
        $locale = $codes[$language];
        $category = $keys[intdiv($cursor, 17) % 12];
        if ($daily) {
            $category = $keys[$cursor % 12];
        }
        $pool = $topics[$category];
        $key = $pool[($language + intdiv($cursor, 17 * 12)) % count($pool)];
        if (! $daily && $i < 16) {
            [$locale, $category, $key] = ['az', 'family', 'mother'];
        }
        $id = benchId($n);
        $title = 'Fixture '.$n;
        $body = $locale.' '.$category.' '.$key.' '.$n.' '.str_repeat('test ', $n % 5);
        $date = gmdate('Y-m-d H:i:s', $at - ($daily ? $i * 864 : 172800 + $i * 13));
        $alias = sprintf('Lavbe #%08X', $n);
        $digest = hash('sha256', SubtopicClassifier::normalize($body, $locale));
        $story->execute([$n, $locale, $category, $title, $body, $id, $alias, null, $date, $date, $date]);
        $revision->execute([$n, $n, $title, $body, $category, $key]);
        $topic->execute([$n, $n, $locale, $category, $key, $digest]);
        if ($daily) {
            $event->execute([hash('sha256', 'fixture-'.$n), $id, $n, $digest, $locale, $category, $date]);
        }
        hash_update($hash, $id.$body.$date.$digest);
    }
    $link = $pdo->prepare('UPDATE confessions SET public_revision_id=id WHERE id BETWEEN ? AND ?');
    $link->execute([$daily ? $size + 1 : 1, $daily ? $size + 100 : $size]);
    $pdo->commit();

    return hash_final($hash);
}

function benchPage(string $path): string
{
    $kernel = app(HttpKernel::class);
    $request = Request::create('http://localhost'.$path, 'GET');
    $response = $kernel->handle($request);
    $content = $response->getContent();
    if ($response instanceof StreamedResponse) {
        ob_start();
        $response->sendContent();
        $content = ob_get_clean();
    }
    $kernel->terminate($request, $response);
    benchCheck($response->getStatusCode() === 200 && is_string($content) && $content !== '', 'HTTP probe failed '.$path);
    app()->forgetScopedInstances();

    return $content;
}

// Wall time also reflects host contention. Keep both clocks so that a
// congested development machine never looks like a query optimization.
function benchCpuMs(): float
{
    $usage = getrusage();
    benchCheck(is_array($usage) && isset($usage['ru_utime.tv_usec'], $usage['ru_stime.tv_usec']), 'CPU clock unavailable');

    return ($usage['ru_utime.tv_sec'] + $usage['ru_stime.tv_sec']) * 1000
        + ($usage['ru_utime.tv_usec'] + $usage['ru_stime.tv_usec']) / 1000;
}

function benchMeasure(string $path, int $samples, int &$sql): array
{
    benchPage($path);
    $durations = $queries = $cpu = [];
    $peak = 0;
    for ($i = 0; $i < $samples; $i++) {
        gc_collect_cycles();
        $sql = 0;
        memory_reset_peak_usage();
        $usage = benchCpuMs();
        $startBytes = memory_get_usage();
        $start = hrtime(true);
        benchPage($path);
        $durations[] = (hrtime(true) - $start) / 1e6;
        $peak = max($peak, memory_get_peak_usage() - $startBytes);
        $cpu[] = benchCpuMs() - $usage;
        $queries[] = $sql;
    }
    sort($durations, SORT_NUMERIC);
    sort($cpu, SORT_NUMERIC);

    return [
        'cpu_p50_ms' => round($cpu[(int) ceil(.5 * $samples) - 1], 3),
        'cpu_p95_ms' => round($cpu[(int) ceil(.95 * $samples) - 1], 3),
        'p50_ms' => round($durations[(int) ceil(.5 * $samples) - 1], 3),
        'p95_ms' => round($durations[(int) ceil(.95 * $samples) - 1], 3),
        'peak_bytes' => $peak, 'sql_min' => min($queries), 'sql_max' => max($queries),
    ];
}

function benchCatalogue(int $size, int $samples, int &$sql): array
{
    benchCheck(app(Kernel::class)->call('migrate', ['--force' => true]) === 0, 'migration');
    $fixture = benchSeed($size);
    $stats = DB::table('confession_subtopics')->selectRaw('count(*) AS n, count(distinct locale) AS languages,
        count(distinct category_key) AS categories, count(distinct subtopic_key) AS topics')->first();
    benchCheck($stats->n === $size && $stats->languages === 17 && $stats->categories === 12 && $stats->topics === 72
        && DB::table('confession_subtopics')->select('locale', 'category_key')->distinct()->get()->count() === 204
        && Confession::query()->public()->count() === $size, 'synthetic coverage');

    // Hold the rest of the catalogue constant and test one empty market.
    DB::beginTransaction();
    try {
        DB::table('confessions')->where('locale', 'fi')->update(['status' => 'hidden']);
        benchCheck(str_contains(benchPage('/fi'), 'noindex') && ! str_contains(benchPage('/sitemap.xml'), '/sitemap-fi-'), 'empty language');
    } finally {
        DB::rollBack();
    }

    $pages = [];
    foreach ([
        'feed' => '/az', 'category' => '/az/topics/family', 'subtopic' => '/az/topics/family/mother',
        'story' => '/az/confession/'.benchId(1), 'sitemap_index' => '/sitemap.xml',
    ] as $name => $path) {
        $pages[$name] = benchMeasure($path, $samples, $sql);
    }

    // Same reduced shard and batch sizes on both sides, as in SitemapScaleTest.
    config(['seo.sitemap_max_urls' => 51, 'seo.sitemap_reserved_urls' => 32, 'seo.sitemap_read_batch' => 8]);
    $ids = [];
    foreach ([1, 2] as $part) {
        $xml = benchPage('/sitemap-az-'.$part.'.xml');
        benchCheck(substr_count($xml, '<loc>') <= 51, 'sitemap capacity');
        preg_match_all('~<loc>http://localhost/az/confession/([a-f0-9-]+)</loc>~', $xml, $matches);
        benchCheck(count($matches[1]) === 19, 'sitemap slice length');
        array_push($ids, ...$matches[1]);
    }
    $expected = Confession::query()->public()->where('locale', 'az')->orderBy('id')->limit(38)->pluck('public_id')->all();
    benchCheck($ids === $expected && count(array_unique($ids)) === 38, 'sitemap boundary');
    $pages['bounded_shard'] = benchMeasure('/sitemap-az-1.xml', $samples, $sql);
    $start = hrtime(true);
    $added = benchSeed($size, true);
    $publishMs = round((hrtime(true) - $start) / 1e6, 3);
    benchCheck(Confession::query()->public()->count() === $size + 100
        && DB::table('moderation_outbox')->count() === 100, 'new publication batch');
    clearstatcache();

    return [
        'php' => PHP_VERSION, 'sqlite' => DB::scalar('SELECT sqlite_version()'),
        'fixture_hash' => hash('sha256', $fixture.$added), 'rows' => $size, 'coverage' => $stats,
        'db_bytes' => filesize(getenv('DB_DATABASE')), 'empty_locale' => 'fi',
        'shard_story_boundary' => [19, 19], 'pages' => $pages,
        'added_in_24h' => 100, 'seed_additions_ms' => $publishMs,
    ];
}

function benchWait(string $flag): void
{
    $deadline = hrtime(true) + 30_000_000_000;
    while (! is_file($flag)) {
        benchCheck(hrtime(true) < $deadline, 'overlap barrier timed out');
        usleep(5000);
    }
}

function benchCron(string $phase, string $work, int &$sql): array
{
    // Exercise DispatchIndexNow itself, following IndexNowDeliveryTest. The
    // application flag changes only inside this isolated worker, after faking
    // every HTTP request. Both the canonical and transport hosts are reserved.
    $leader = $phase === 'leader';
    $sent = $barrier = 0;
    $endpoint = 'https://transport.invalid/indexnow';
    Http::fake(function ($request) use ($leader, $work, $endpoint, &$sent, &$barrier) {
        $urls = $request['urlList'] ?? [];
        benchCheck($leader && ! $sent && $request->url() === $endpoint
            && $request->method() === 'POST' && count(array_unique($urls)) === 100, 'single synthetic delivery');
        foreach ($urls as $url) {
            benchCheck(str_starts_with($url, 'https://catalogue.invalid/'), 'fixture URL');
        }
        $sent = count($urls);
        $start = hrtime(true);
        touch($work.'/claimed');
        benchWait($work.'/peer-done');
        $barrier = hrtime(true) - $start;

        return Http::response('', 202);
    });
    config([
        'app.url' => 'https://catalogue.invalid', 'services.indexnow.key' => hash('sha256', 'offline-only'),
        'services.indexnow.endpoint' => $endpoint, 'delivery.indexnow.endpoints' => [$endpoint],
    ]);
    app()->detectEnvironment(static fn () => 'production');
    if (! $leader) {
        benchWait($work.'/claimed');
    }
    $sql = 0;
    $start = hrtime(true);
    $exit = app(Kernel::class)->call('lavbe:indexnow', ['--limit' => 100]);
    $elapsed = hrtime(true) - $start;
    $queries = $sql;
    app()->detectEnvironment(static fn () => 'testing');
    benchCheck($exit === 0, 'synthetic IndexNow command');
    $accepted = DB::table('indexnow_deliveries')->whereNotNull('delivered_at')->where('attempts', 1)->count();
    if (! $leader) {
        touch($work.'/peer-done');
    }

    return [
        'work_ms' => round(($elapsed - $barrier) / 1e6, 3), 'barrier_ms' => round($barrier / 1e6, 3),
        'sql' => $queries, 'sent' => $sent, 'accepted' => $accepted,
    ];
}

try {
    $phase = $argv[1] ?? '';
    $size = (int) ($argv[2] ?? 0);
    $samples = (int) ($argv[3] ?? 0);
    $work = benchGuard($phase, $size, $samples);
    require getcwd().'/vendor/autoload.php';
    $app = require getcwd().'/bootstrap/app.php';
    $app->useEnvironmentPath($work)->useStoragePath($work.'/storage');
    $app->make(Kernel::class)->bootstrap();
    benchCheck($app->environment('testing') && config('app.url') === 'http://localhost'
        && ! config('app.debug') && config('database.default') === 'sqlite'
        && ! config('database.connections.sqlite.url')
        && config('database.connections.sqlite.database') === $work.'/bench.sqlite'
        && config('view.compiled') === $work.'/compiled'
        && config('session.driver') === 'array' && config('cache.default') === 'array',
        'Laravel isolation');
    config(['database.connections' => ['sqlite' => config('database.connections.sqlite')]]);
    Carbon::setTestNow('2026-12-16 12:00:00 UTC');
    // An empty Guzzle transport cannot open a socket even if an HTTP fake is omitted.
    Utils::setDefaultHandlerFactory(static fn () => new MockHandler);
    Http::preventStrayRequests();
    Queue::fake();
    Mail::fake();
    $sql = 0;
    DB::listen(static function () use (&$sql) {
        $sql++;
    });
    $pdo = DB::connection()->getPdo();
    $pdo->exec('PRAGMA busy_timeout=5000');
    $pdo->exec('PRAGMA cache_size=-8192');
    benchCheck($pdo->query('PRAGMA foreign_keys')->fetchColumn() === 1, 'foreign keys disabled');
    if ($phase === 'catalogue') {
        $result = benchCatalogue($size, $samples, $sql);
    } else {
        $result = benchCron($phase, $work, $sql);
    }
    echo json_encode($result, JSON_THROW_ON_ERROR).PHP_EOL;
} catch (Throwable $e) {
    // Never emit paths, bindings, keys, SQL or provider payloads.
    benchCheck(false, get_class($e).' in '.basename($e->getFile()).' line '.$e->getLine());
}
