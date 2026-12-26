<?php

// HTTP reference for the local Worker. Never boot the site's configured database.
use App\Models\Confession;
use App\Models\ModeratorGrant;
use App\Models\User;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\SubtopicIndex;
use App\Support\Lavbe\Subtopics;
use App\Support\Moderation\DecisionReasons;
use App\Support\Operations\ReleaseChecks;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Contracts\Http\Kernel as HttpKernel;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;

if (PHP_SAPI !== 'cli' || getenv('APP_ENV') !== 'testing' || getenv('DB_DATABASE') !== ':memory:') {
    exit(2);
}

$root = dirname(__DIR__, 2);
require $root.'/vendor/autoload.php';
$app = require $root.'/bootstrap/app.php';
$app->loadEnvironmentFrom('.env.synthetic-absent');
$app->make(Kernel::class)->bootstrap();
if (! $app->environment('testing') || config('database.default') !== 'sqlite' ||
    config('database.connections.sqlite.database') !== ':memory:' || config('database.connections.sqlite.url')) {
    exit(2);
}

Http::preventStrayRequests();
Mail::fake();
Queue::fake();
Storage::fake('local');
Carbon::setTestNow('2026-12-16 12:00:00 UTC');
mt_srand(132);
if (($argv[1] ?? '') === 'catalog') {
    $topics = app(Subtopics::class);
    $registry = app(LocaleRegistry::class);
    $languages = [];
    foreach ($registry->all() as $language) {
        $locale = $language['code'];
        $categories = $terms = [];
        $extra = config('subtopic_terms.'.$locale, []);
        foreach ($registry->catalog()['categories'] as $topic) {
            $key = $topic['key'];
            $subtopics = [];
            foreach ($topics->keys($key) as $sub) {
                $terms[$key][$sub] = array_merge($topics->terms($key, $sub, $locale), $extra[$key.'.'.$sub] ?? []);
                $subtopics[$sub] = [
                    'label' => $topics->label($key, $sub, $locale),
                    'title' => $topics->pageTitle($key, $sub, $locale),
                    'description' => $topics->description($key, $sub, $locale),
                ];
            }
            $categories[$key] = [
                'icon' => $topic['icon'], 'label' => $topic['labels'][$locale], 'title' => $topics->title($key, $locale),
                'description' => $topic['descriptions'][$locale], 'subtopics' => $subtopics,
            ];
        }
        $ui = [];
        foreach (['lavbe' => ['categories', 'all_categories', 'topics_button', 'topic_count', 'all_confessions', 'sort_label', 'sort_popular_short', 'feed_subtitle', 'feed_empty', 'category_empty', 'feed_weekly_empty', 'feed_empty_description', 'breadcrumb', 'pagination'], 'topics' => ['all', 'browse'], 'ui' => ['back', 'missing', 'missing_body', 'service_unavailable', 'session_expired', 'forbidden'], 'navigation' => ['theme_night', 'theme_day', 'read']] as $group => $names) {
            foreach ($names as $name) {
                $path = $group.'.'.$name;
                if (! app('translator')->hasForLocale($path, $locale)) {
                    throw new LogicException("Missing reader label $path in $locale");
                }
                $ui[$name] = trans($path, [], $locale);
            }
        }
        $languages[] = $language + [
            'searchPage' => require __DIR__.'/search-page.php',
            'demo' => array_intersect_key(trans('ui', [], $locale), array_flip(['preview', 'preview_hint', 'sample_title', 'sample_text'])),
            'report' => require __DIR__.'/report.php',
            'consent' => require __DIR__.'/consent.php',
            'detail' => require __DIR__.'/detail.php',
            'write' => require __DIR__.'/write.php',
            'names' => mb_strtolower(implode(' ', $registry->searchableNames($language))),
            'nav' => trans('navigation', [], $locale),
            'account' => trans('account', [], $locale),
            'moderation' => trans('moderation', [], $locale),
            'panel' => trans('panel', [], $locale),
            'terms' => $terms,
            'calendar' => trans('calendar', [], $locale),
            'bulkGuide' => trans('bulk_guide', [], $locale),
            'bulkPlan' => trans('bulk_plan', [], $locale),
            'monetization' => trans('monetization', [], $locale),
            'placements' => trans('placements', [], $locale),
            'evidence' => trans('evidence', [], $locale),
            'staff_outcomes' => trans('staff_outcomes', [], $locale),
            'automation' => trans('automation', [], $locale),
            'studio' => trans('studio', [], $locale),
            'aiBudget' => trans('ai_budget', [], $locale),
            'telemetry' => trans('telemetry', [], $locale),
            'growth' => trans('growth', [], $locale),
            'insights' => trans('insights', [], $locale),
            'topic_tools' => trans('topic_tools', [], $locale),
            'topics' => array_intersect_key(trans('topics', [], $locale), array_flip(['author_choice', 'label', 'invalid', 'automatic'])),
            'staffflow' => trans('staffflow', [], $locale),
            'validation' => require resource_path("lang/{$locale}/validation.php"),
            'transition' => trans('transition', [], $locale),
            'transferPassword' => trans('moderation.password', [], $locale),
            'states' => trans('state', [], $locale),
            'failure' => trans('ui.request_failed', [], $locale),
            'guest' => trans('guest', [], $locale),
            'book' => trans('notebook', [], $locale),
            'participation' => trans('participation', [], $locale),
            'publisher' => array_map(fn ($key) => trans('publisher.'.$key, [], $locale), config('lavbe.publisher_pages')),
            'legal' => trans('legal', [], $locale),
            'legalPage' => require __DIR__.'/legal.php',
            'ideas' => trans('topics.ideas', [], $locale),
            'noLanguage' => trans('ui.language_no_match', [], $locale),
            'months' => array_map(fn ($m) => Carbon::create(2026, $m, 15)->locale($locale)->translatedFormat('M'), range(1, 12)),
            'ui' => $ui, 'orders' => array_map(fn ($key) => trans($key, [], $locale), config('lavbe.feed_orders')),
            'gone' => trans('ui.gone', [], $locale),
            'skip' => trans('navigation.skip', [], $locale),
            'title' => trans('lavbe.feed_title', [], $locale),
            'description' => trans('lavbe.feed_meta_description', [], $locale),
            'search' => trans('lavbe.search_title', [], $locale),
            'page' => trans('lavbe.pagination_page', ['page' => '{n}'], $locale),
            'categories' => $categories,
        ];
    }
    echo json_encode(['languages' => $languages, 'site' => config('app.name'), 'fallback' => $registry->fallback()['code'],
        'measurementRegions' => array_values(config('adsense.regions')),
        'excerpt' => config('lavbe.seo_description_excerpt'),
        'size' => config('feed.page_size'), 'image' => config('seo.share_image'),
        'categoryMin' => config('seo.category_min_public_items'), 'subMin' => config('seo.subtopic_min_public_items'),
        'theme' => config('theme'), 'staffTheme' => config('staff-theme'), 'manifestTtl' => config('pwa.manifest_cache_seconds'),
        'weekZone' => config('feed.week_timezone'), 'weights' => ['support' => config('feed.support_weight'), 'commenter' => config('feed.commenter_weight')],
        'reader' => ['pageSize' => config('lavbe.pagination.supported'), 'maxSupported' => config('lavbe.limits.supported_session_items'), 'keyLength' => config('lavbe.limits.idempotency_key'), 'minRecovery' => config('lavbe.limits.recovery_code_min'), 'maxRecovery' => config('lavbe.limits.recovery_code')],
        'operations' => ['heartbeatMinutes' => config('operations.heartbeat_minutes'), 'retentionBatch' => config('retention.batch_size')],
        'discoveryJobs' => [
            'inspectionLimit' => config('services.search_console.inspection_limit'),
            'hours' => array_map('intval', config('seo.observation_hours')), 'grace' => config('seo.observation_grace_hours'),
            'batchSize' => config('delivery.indexnow.batch_size'), 'updateSeconds' => config('delivery.indexnow.update_interval_seconds'),
            'retryInitial' => config('delivery.indexnow.retry_initial_seconds'), 'retryMax' => config('delivery.indexnow.retry_max_seconds'),
            'retryExponent' => config('delivery.indexnow.retry_exponent_max'), 'maxAttempts' => config('services.indexnow.max_attempts'),
            'webmasterLimit' => config('search_providers.bing.max_stories'),
        ],
        'mfa' => [
            'lifetimeMinutes' => (int) config('session.lifetime'), 'emailLimit' => config('lavbe.limits.moderator_email'), 'passwordLimit' => config('lavbe.limits.moderator_password'),
            'period' => config('moderation.totp_period_seconds'), 'window' => config('moderation.totp_window'),
            'trustedDays' => config('moderation.staff_trusted_browser_days'),
            'freshSeconds' => config('moderation.mfa_fresh_seconds'), 'sessionHours' => config('moderation.mfa_session_hours'),
            'attempts' => config('lavbe.rate_limits.actions.moderator_mfa.attempts'), 'decaySeconds' => config('lavbe.rate_limits.actions.moderator_mfa.decay_seconds'),
            'rounds' => (int) config('hashing.bcrypt.rounds', 12), 'timeboxMs' => intdiv(config('auth.timebox_duration', 200000), 1000), 'issuer' => config('app.name'),
        ],
        'bulk' => config('moderation.bulk'),
        'automation' => array_intersect_key(config('automation'), array_flip(['story_profiles', 'profiles', 'policy', 'max_daily_cents', 'max_monthly_cents', 'max_output_tokens', 'production'])),
        'production' => config('production'), 'review' => config('review'), 'editorial' => config('editorial'), 'premise' => config('premise'),
        'staff' => [
            'feedAfter' => config('external_tags.feed_after'), 'feedCheckMinutes' => config('external_tags.feed_check_minutes'),
            'evidence' => config('seo.evidence'), 'monthlyUploadKb' => config('growth.max_upload_kb'),
            'inspectionDays' => config('seo.inspection_refresh_days'), 'growthOrigin' => 'https://lavbe.example.invalid',
            'calendar' => config('moderation.calendar'),
            'historySize' => config('lavbe.pagination.moderation_history'),
            'reviewHours' => config('moderation.review_hours'), 'queueTitle' => config('lavbe.limits.confession_title'),
            'excludedAds' => config('external_tags.excluded_ad_locales'), 'authorMessage' => config('lavbe.limits.moderation_author_message'),
            'internalNote' => config('lavbe.limits.moderation_internal_note'), 'sanitizedMessage' => config('lavbe.limits.sanitized_message'),
            'reasons' => collect(['approve', 'reject', 'request_changes', 'hide', 'restore', 'terminal_delete'])
                ->mapWithKeys(fn ($decision) => [$decision => DecisionReasons::for($decision)])->all(),
            'nameLimit' => config('lavbe.limits.account_name'), 'currentPassword' => config('lavbe.limits.moderator_password'),
            'passwordBytes' => config('lavbe.limits.bcrypt_password_bytes'), 'emailLimit' => config('lavbe.limits.account_email'),
            'maxPassword' => config('lavbe.limits.account_password'), 'minPassword' => config('lavbe.limits.account_password_min'),
            'profile' => config('moderation.profile'), 'rounds' => (int) config('hashing.bcrypt.rounds', 12),
            'reasonMin' => config('lavbe.limits.moderation_reason_min'), 'reasonMax' => config('lavbe.limits.moderation_reason'),
            'userLookup' => config('lavbe.pagination.user_lookup'), 'pageSize' => config('lavbe.pagination.moderation'),
            'invitationMinutes' => config('moderation.invitation_minutes'), 'lookupMinutes' => config('moderation.lookup_minutes'),
        ],
        'transfer' => ['rounds' => (int) config('hashing.bcrypt.rounds', 12), 'minutes' => config('lavbe.legacy_transfer_minutes'), 'pageSize' => config('lavbe.pagination.account'),
            'email' => config('lavbe.limits.account_email'), 'password' => config('lavbe.limits.account_password'),
            'timeboxMs' => intdiv(config('auth.timebox_duration', 200000), 1000)],
        'routing' => $registry->catalog()['first_visit'],
        'cookies' => config('lavbe.cookies'),
        'limits' => config('lavbe.rate_limits'),
        'sitemap' => ['limit' => config('seo.sitemap_max_urls'), 'reserved' => config('seo.sitemap_reserved_urls'), 'batch' => config('seo.sitemap_read_batch'), 'maxBatch' => config('seo.sitemap_read_batch_max')],
        'discovery' => require __DIR__.'/discovery.php',
        'readCleanup' => config('analytics.unique_read_cleanup_schedule'),
        'publicEmailPattern' => ReleaseChecks::PUBLIC_EMAIL_PATTERN,
        'retention' => config('analytics.unique_read_retention_days'),
        'queryLimit' => config('lavbe.limits.search_query')], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
    exit;
}

if (($argv[1] ?? '') === 'bench') {
    $temporary = tmpfile();
    config(['database.connections.sqlite.database' => stream_get_meta_data($temporary)['uri']]);
    DB::purge('sqlite');
}
$console = $app->make(Kernel::class);
if ($console->call('migrate', ['--force' => true])) {
    throw new RuntimeException('Could not bootstrap in-memory schema.');
}

if (isset($temporary)) {
    require __DIR__.'/../bench/reference.php';
    exit;
}
$fixture = json_decode(stream_get_contents(STDIN), true, flags: JSON_THROW_ON_ERROR);
foreach ($fixture['stories'] as $row) {
    $key = $row['subtopic'];
    $review = $row['review'] ?? null;
    unset($row['subtopic'], $row['review']);
    $row['excerpt'] = $row['body'];
    $story = Confession::factory()->create($row);
    if ($review) {
        $story->revisions()->create(['revision' => 1, 'status' => $review, 'title' => $story->title,
            'category_key' => $story->category_key, 'body' => $story->body]);
    }
    if ($story->public_revision_id && $story->published_at->isPast()) {
        app(SubtopicIndex::class)->override($story->id, $story->public_revision_id, $key);
    }
}
foreach (['admin' => '*', 'moderator' => 'az'] as $role => $locale) {
    $actor = User::factory()->create();
    ModeratorGrant::create(['user_id' => $actor->id, 'role' => $role, 'locale' => $locale, 'is_active' => true, 'reason' => 'fixture']);
}

$kernel = $app->make(HttpKernel::class);
$changes = [];
DB::listen(function ($query) use (&$changes) {
    if (preg_match('/^(?:insert into|update|delete from) ["`]?([a-z0-9_]+)/i', $query->sql, $matches)) {
        $changes[$matches[1]] = true;
    }
});
$results = [];
$stream = ($argv[1] ?? '') === 'stream';
foreach ($fixture['requests'] as $probe) {
    $changes = [];
    $request = Request::create('http://localhost'.$probe['path'], $probe['method'], $probe['fields'] ?? []);
    $response = $kernel->handle($request);
    $headers = $response->headers;
    $body = $response->getContent();
    if ($response instanceof StreamedResponse) {
        ob_start();
        $response->sendContent();
        $body = ob_get_clean();
    }
    $kernel->terminate($request, $response);
    $status = $response->getStatusCode();
    $robots = $headers->get('X-Robots-Tag', '');
    if (preg_match('/<meta name="robots" content="([^"]+)"/i', (string) $body, $match)) {
        $robots = trim($robots.' '.$match[1]);
    }
    $results[$probe['id']] = [
        'route' => $request->route()?->getName(), 'status' => $status,
        'redirect' => parse_url($headers->get('Location', ''), PHP_URL_PATH) ?: '-',
        'location' => $headers->get('Location'), 'robots' => $headers->get('X-Robots-Tag'),
        'response' => explode(';', $headers->get('Content-Type', 'empty'))[0],
        'cookies' => implode('|', array_map(fn ($c) => $c->getName(), $headers->getCookies())) ?: '-',
        'cache' => $headers->get('Cache-Control', '-'), 'seo' => $robots ?: '-',
        'db_effect' => implode('|', array_keys($changes)) ?: '-',
    ];
    if ($probe['compare'] ?? false) {
        // Guest comparisons never accept credentials, owner ids, or a mutating route.
        $name = $request->route()?->getName();
        $public = in_array($name, ['home', 'topic.show', 'subtopic.show', 'confessions.public', 'search', 'sitemap.part', 'sitemap.index', 'sitemap.locale', 'sitemap.locale.page', 'pwa.manifest', 'robots', 'ads.txt', 'indexnow.key', 'topic.legacy'], true);
        $guest = $request->isMethod('GET') && $request->query->count() === 0 && $request->cookies->count() === 0
            && in_array($name, ['my.index', 'confessions.device', 'confessions.create', 'confessions.supported', 'legal.page', 'publisher.page', 'fiction'], true);
        if (! $public && ! $guest) {
            throw new RuntimeException('Unexpected comparison surface.');
        }
        if ($stream) {
            // Preserve whether a hidden credential was present without ever
            // handing its random value to a test reporter or saving it to disk.
            $body = preg_replace_callback('/<input\b[^>]*>/i', static function (array $match): string {
                if (! preg_match('/\bname="(?:_token|idempotency_key)"/i', $match[0])) {
                    return $match[0];
                }

                return preg_replace('/\bvalue="[^"]+"/i', 'value="present"', $match[0]);
            }, $body);
        }
        $results[$probe['id']]['body'] = $body;
    }
    if ($stream) {
        echo json_encode(['id' => $probe['id']] + $results[$probe['id']], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE)."\n";
        unset($results[$probe['id']]);
    }
}
if (! $stream) {
    echo json_encode($results, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
}
