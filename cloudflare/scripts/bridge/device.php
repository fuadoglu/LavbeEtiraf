<?php

declare(strict_types=1);

use App\Models\Confession;
use Illuminate\Contracts\Http\Kernel as HttpKernel;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

function devicePage(HttpKernel $kernel, string $method, string $url, int $status, ?string $sealed = null, array $fields = []): Response
{
    $request = Request::create('http://localhost'.$url, $method, $fields,
        $sealed === null ? [] : ['lavbe_device' => $sealed], [], ['REMOTE_ADDR' => '127.0.0.29']);
    $response = $kernel->handle($request);
    check($response->getStatusCode() === $status);
    $kernel->terminate($request, $response);

    return $response;
}

// Only the disposable test browser sees the encrypted Laravel cookie. No
// plain device credential is collected, migrated, exported or logged.
function runBrowser(string $sealed, array $source): array
{
    global $stage;
    $input = json_encode(['scenario' => 'retained-device', 'key' => config('app.key'), 'actor' => getenv('LAVBE_BRIDGE_REVIEWER'),
        'sealed' => $sealed, 'source' => $source], JSON_THROW_ON_ERROR);
    check(strlen($input) < 8192);
    $process = proc_open(['node', '--import', 'tsx', __DIR__.'/worker.ts'], [
        0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w'],
    ], $pipes, getcwd(), ['PATH' => getenv('PATH'), 'HOME' => dirname(getenv('DB_SOCKET')), 'WRANGLER_SEND_METRICS' => 'false', 'LAVBE_BRIDGE' => 'offline']);
    check(is_resource($process));
    try {
        check(fwrite($pipes[0], $input) === strlen($input));
        fclose($pipes[0]);
        stream_set_timeout($pipes[1], 60);
        $body = stream_get_contents($pipes[1], 8193);
        check(! stream_get_meta_data($pipes[1])['timed_out'] && is_string($body) && strlen($body) <= 8192);
        fclose($pipes[1]);
        stream_set_timeout($pipes[2], 2);
        $error = stream_get_contents($pipes[2], 1024);
        fclose($pipes[2]);
        if (preg_match('/^Bridge refused at ([a-zA-Z0-9_ -]{1,48})$/m', $error, $m) === 1) {
            $stage = $m[1];
        }
        check(proc_close($process) === 0);

        return json_decode($body, true, 5, JSON_THROW_ON_ERROR);
    } finally {
        if (is_resource($process)) {
            proc_terminate($process);
            foreach ($pipes as $stream) {
                if (is_resource($stream)) {
                    fclose($stream);
                }
            }
            proc_close($process);
        }
    }
}

// Reject any change to the verified ownership, original record or first
// revision. Never write a device selector or issue a fresh device cookie here.
function restoreExisting(array $packet, array $original, array $owner, array $first): int
{
    check(count($packet) === 6);
    same($packet, ['public_id' => $original['public_id'], 'version' => 2, 'credential_version' => 1, 'selector' => $owner['device_token_hash']]);
    foreach (['title' => 'confession_title', 'body' => 'confession_body'] as $name => $limit) {
        $value = $packet[$name];
        check(is_string($value) && trim($value) !== '' && mb_strlen($value) <= config('lavbe.limits.'.$limit));
    }

    return DB::transaction(function () use ($packet, $original, $owner, $first): int {
        $target = Confession::query()->where('public_id', $packet['public_id'])->lockForUpdate()->sole();
        $where = ['confession_id' => $target->id];
        check($owner === oneRow('confession_ownerships', $where));
        $done = $target->lock_version === 2;
        $check = $original;
        if ($done) {
            $check['lock_version'] = 2;
        }
        check(oneRow('confessions', ['id' => $target->id]) === $check);
        $slots = rows('confession_revisions', $where);
        $next = array_intersect_key($first, array_flip(['category_key', 'subtopic_key', 'response_expectation', 'author_display_name'])) + [
            'revision' => 2, 'title' => $packet['title'], 'body' => $packet['body'], 'status' => 'pending'];
        if (! $done) {
            check($slots === [$first] && $target->canSubmitRevision($target->revisions()->sole()));
            check($target->revisions()->where('status', 'pending')->update(['status' => 'cancelled', 'updated_at' => now()]) === 1);
            $target->revisions()->create($next);
            $target->increment('lock_version');
            $slots = rows('confession_revisions', $where);
        }
        $check['lock_version'] = 2;
        $first['status'] = 'cancelled';
        check(count($slots) === 2 && one($slots, ['revision' => 1]) === $first);
        same(one($slots, ['revision' => 2]), $next + ['moderator_message' => null, 'reviewed_at' => null, 'reviewed_by_user_id' => null]);
        check(oneRow('confessions', ['id' => $target->id]) === $check && oneRow('confession_ownerships', $where) === $owner);

        return $done ? 0 : 1;
    });
}

function exerciseDevice(HttpKernel $kernel, string $parent): int
{
    global $stage;
    $stage = 'saved Laravel device';
    $start = hrtime(true);
    $idempotency = Str::random(43);
    $initial = devicePage($kernel, 'POST', '/en/write', 201, null, [
        'title' => 'Remembered synthetic draft', 'body' => 'Private synthetic fixture', 'category_key' => 'family', 'subtopic_key' => 'mother',
        'content_locale' => 'en', 'age_confirmed' => '1', 'remember_device' => '1', 'reviews_open' => '1', 'idempotency_key' => $idempotency,
    ]);
    $sealed = collect($initial->headers->getCookies())->sole(fn ($c) => $c->getName() === 'lavbe_device')->getValue();
    check(is_string($sealed) && strlen($sealed) > 100 && strlen($sealed) <= 2048);
    $story = Confession::query()->where('submission_key_hash', mac($idempotency))->sole();
    $where = ['confession_id' => $story->id];
    // The original session has expired. Discard any per-story cookie binding,
    // isolating the existing remembered-device proof from all other grants.
    $story->ownership()->update(['session_token_hash' => null, 'owner_token_hash' => bin2hex(random_bytes(32))]);
    $owner = oneRow('confession_ownerships', $where);
    $original = oneRow('confessions', ['id' => $story->id]);
    $first = oneRow('confession_revisions', $where);
    same($owner, ['user_id' => null, 'session_token_hash' => null, 'credential_version' => 1]);
    same($original, ['locale' => 'en', 'origin' => 'guest', 'lock_version' => 1, 'status' => 'unpublished', 'reviews_open' => 1]);
    same($first, ['revision' => 1, 'status' => 'pending', 'category_key' => 'family', 'subtopic_key' => 'mother', 'author_display_name' => null, 'response_expectation' => null]);
    check(preg_match('/^[a-f0-9]{64}$/D', $owner['device_token_hash']) === 1);
    $path = '/en/my/'.$story->public_id;
    $stage = 'saved Laravel proof';
    devicePage($kernel, 'GET', $path, 404);
    devicePage($kernel, 'GET', $path, 404, 'invalid');
    devicePage($kernel, 'GET', $path, 200, $sealed);
    $stage = 'secondary runtime';
    ['projection' => $packet,'enrollment' => $enrollment] = runBrowser($sealed, [
        'parent' => $parent,
        'public_id' => $story->public_id, 'author_alias' => $story->author_alias, 'title' => $first['title'], 'body' => $first['body'],
        'age' => $original['age_confirmed_at'], 'selector' => $owner['device_token_hash'], 'recovery' => $owner['recovery_token_hash'],
        'submission' => $story->submission_key_hash, 'fingerprint' => $story->payload_fingerprint,
    ]);
    $stage = 'device restore';
    $apply = fn (array $input) => restoreExisting($input, $original, $owner, $first);
    $before = manifest();
    foreach (['selector' => bin2hex(random_bytes(32)), 'public_id' => (string) Str::uuid(), 'version' => 1, 'credential_version' => 2] as $k => $v) {
        refuse(fn () => $apply([$k => $v] + $packet));
    }
    check(manifest() === $before);
    check($apply($packet) === 1);
    DB::disconnect();
    $after = manifest();
    check($apply($packet) === 0);
    refuse(fn () => $apply(['body' => 'conflicting replay'] + $packet));
    check($after === manifest());
    $stage = 'restored saved device proof';
    devicePage($kernel, 'GET', $path, 404);
    $view = devicePage($kernel, 'GET', $path, 200, $sealed);
    check(str_contains((string) $view->getContent(), $packet['title']));
    devicePage($kernel, 'GET', '/en/confession/'.$story->public_id, 404);
    $stage = 'restored device forget';
    devicePage($kernel, 'POST', '/en/my/device/forget', 302, $sealed);
    devicePage($kernel, 'GET', $path, 404, $sealed);
    check(oneRow('confession_ownerships', $where)['device_token_hash'] === null);
    $revoked = manifest();
    refuse(fn () => $apply($packet));
    check($revoked === manifest());

    $stage = 'explicit enrollment';
    require __DIR__.'/enrollment.php';
    enrollRemembered($kernel, $parent, $enrollment);
    check($revoked === manifest());

    return (int) round((hrtime(true) - $start) / 1e6);
}
