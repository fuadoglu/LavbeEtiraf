<?php

declare(strict_types=1);

use App\Models\Confession;
use Illuminate\Contracts\Http\Kernel as HttpKernel;
use Illuminate\Foundation\Http\Middleware\PreventRequestForgery;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

// Laravel normally exempts console-based tests. Enforce its regular request
// forgery checks for this final scenario, including a missing-token control.
final class EnrollmentCsrf extends PreventRequestForgery
{
    protected function runningUnitTests(): bool
    {
        return false;
    }
}

function claimRequest(HttpKernel $kernel, string $form, string $post, int $expected, ?string $sealed, array $input, bool $csrf = true): ?string
{
    $jar = $sealed === null ? [] : ['lavbe_device' => $sealed];
    $server = ['REMOTE_ADDR' => '127.0.0.41'];
    $request = Request::create('http://localhost'.$form, 'GET', [], $jar, [], $server);
    $response = $kernel->handle($request);
    check($response->getStatusCode() === 200);
    $kernel->terminate($request, $response);
    $session = config('session.cookie');
    $jar[$session] = collect($response->headers->getCookies())->sole(fn ($c) => $c->getName() === $session)->getValue();
    if ($csrf) {
        check(preg_match('/name="_token"[^>]*value="([^"]+)"/', (string) $response->getContent(), $match) === 1);
        $input['_token'] = $match[1];
    }
    $request = Request::create('http://localhost'.$post, 'POST', $input, $jar, [], $server);
    $response = $kernel->handle($request);
    $kernel->terminate($request, $response);
    global $stage;
    if ($response->getStatusCode() !== $expected) {
        $stage .= ' expected '.$expected.' actual '.$response->getStatusCode();
        check(false);
    }
    $cookie = collect($response->headers->getCookies())->first(fn ($c) => $c->getName() === 'lavbe_device');
    if ($expected !== 200) {
        check(! $cookie || $cookie->isCleared());

        return $sealed;
    }

    return $cookie?->getValue() ?? $sealed;
}

// A throwaway pair of unclaimed records exists only inside a transaction
// that always rolls back. Never route saved-device rows into importFrozen.
function enrollRemembered(HttpKernel $kernel, string $parent, array $test): void
{
    global $stage;
    check(app()->environment('testing') && count($test['claims']) === 2 && count($test['receipts']) === 2);
    app()->bind(PreventRequestForgery::class, EnrollmentCsrf::class);
    DB::beginTransaction();
    try {
        $source = Confession::query()->public()->where('public_id', $parent)->sole();
        $paths = [];
        $sealed = null;
        foreach ($test['claims'] as $index => $claim) {
            $stage = 'unclaimed fixture '.$index;
            $code = $test['receipts'][$index];
            check(Str::isUuid($claim['public_id']) && $claim['version'] === 1 && hash_equals($claim['recovery'], mac($code)));
            preflightIdentity($claim['public_id'], $claim['author_alias'], $claim['submission'], $claim['recovery']);
            $base = ['origin' => 'guest', 'public_id' => $claim['public_id'], 'author_alias' => $claim['author_alias'], 'status' => 'unpublished', 'body' => ''];
            $version = ['body' => $claim['body'], 'status' => 'pending', 'revision' => 1];
            if ($index === 0) {
                check($claim['age'] === now()->toDateTimeString());
                $item = Confession::create($base + ['title' => '', 'reviews_open' => true, 'locale' => 'en',
                    'age_confirmed_at' => $claim['age'], 'submission_key_hash' => $claim['submission'], 'payload_fingerprint' => $claim['fingerprint']]);
                $version += ['title' => $claim['title'], 'category_key' => 'family'];
            } else {
                check($claim['parent'] === $parent);
                $item = $source->comments()->create($base + ['idempotency_hash' => $claim['submission'], 'idempotency_fingerprint' => mac('worker-comment|'.$claim['submission'].'|'.$claim['body'])]);
                $source->increment('lock_version');
            }
            $item->revisions()->create($version);
            $owner = $item->ownership()->create(['owner_token_hash' => bin2hex(random_bytes(32)), 'session_token_hash' => null, 'device_token_hash' => null, 'user_id' => null,
                'credential_version' => 1, 'recovery_token_hash' => $claim['recovery']]);
            $path = '/en/'.($index === 0 ? 'my' : 'comment').'/'.$claim['public_id'];
            $paths[] = $path;
            $recover = $path.'/recover';
            $stage = 'unclaimed permission '.$index;
            devicePage($kernel, 'GET', $path, 404, $sealed);
            $fields = ['remember_device' => '1', 'recovery_code' => $code];
            $stage = 'csrf refusal '.$index;
            claimRequest($kernel, $recover, $recover, 419, $sealed, $fields, false);
            $stage = 'invalid receipt '.$index;
            claimRequest($kernel, $recover, $recover, 404, $sealed, ['recovery_code' => Str::random(43)] + $fields);
            $before = $owner->fresh();
            check($before->credential_version === 1 && $before->device_token_hash === null && $before->session_token_hash === null);
            $stage = 'valid receipt '.$index;
            $sealed = claimRequest($kernel, $recover, $recover, 200, $sealed, $fields);
            $after = $owner->fresh();
            check(is_string($sealed) && strlen($sealed) > 100 && $after->credential_version === 2 &&
                $after->device_token_hash !== null && $after->session_token_hash !== null && $after->recovery_token_hash !== $claim['recovery']);
            $stage = 'receipt replay '.$index;
            claimRequest($kernel, $recover, $recover, 404, null, $fields);
            check($owner->fresh()->getAttributes() === $after->getAttributes());
        }
        $stage = 'new cookie only';
        foreach ($paths as $path) {
            devicePage($kernel, 'GET', $path, 404);
            devicePage($kernel, 'GET', $path, 200, $sealed);
        }
        $stage = 'new cookie revoked';
        claimRequest($kernel, '/en/my/device', '/en/my/device/forget', 302, $sealed, []);
        foreach ($paths as $path) {
            devicePage($kernel, 'GET', $path, 404, $sealed);
        }
    } finally {
        DB::rollBack();
    }
}
