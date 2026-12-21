<?php

// One disposable Laravel process holds the frozen source during the D1 exercise.
// Only a paired test subprocess can read the synthetic projection over a pipe.
use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Models\User;
use App\Support\Accounts\LegacyTransfer;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Contracts\Http\Kernel as HttpKernel;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;

$root = dirname(__DIR__, 2);
if (PHP_SAPI !== 'cli' || getenv('LAB') !== 'synthetic' || getenv('APP_ENV') !== 'testing'
    || getenv('DB_DATABASE') !== ':memory:' || getenv('DB_CONNECTION') !== 'sqlite'
    || is_file($root.'/.env') || is_file($root.'/.env.testing')
    || ! in_array(fstat(STDOUT)['mode'] & 0170000, [0010000, 0140000], true)
    || ! in_array(fstat(STDIN)['mode'] & 0170000, [0010000, 0140000], true)) {
    exit(2);
}

function receive(): array
{
    return json_decode(fgets(STDIN, 16384), true, 16, JSON_THROW_ON_ERROR);
}

function reply(array $data): void
{
    fwrite(STDOUT, json_encode($data, JSON_THROW_ON_ERROR)."\n");
    fflush(STDOUT);
}

function verify(bool $ok): void
{
    if (! $ok) {
        throw new LogicException;
    }
}

function mac(string $value): string
{
    return hash_hmac('sha256', $value, (string) config('app.key'));
}

function bindItem(Confession|ConfessionComment $item, User $owner, int $version): string
{
    $old = Str::random(43);
    $item->ownership()->create([
        'owner_token_hash' => mac(Str::random(43)),
        'recovery_token_hash' => mac($old),
        'credential_version' => $version,
    ])->forceFill(['user_id' => $owner->id])->save();

    return $old;
}

$stage = 'bootstrap';
try {
    require $root.'/vendor/autoload.php';
    $app = require $root.'/bootstrap/app.php';
    $app->loadEnvironmentFrom('.env.synthetic-absent');
    $console = $app->make(Kernel::class);
    $console->bootstrap();
    verify($app->environment('testing') && config('database.default') === 'sqlite'
        && config('database.connections.sqlite.database') === ':memory:' && ! config('database.connections.sqlite.url')
        && config('logging.default') === 'null' && config('session.driver') === 'array' && config('cache.default') === 'array');
    Http::preventStrayRequests();
    Mail::fake();
    Queue::fake();
    Carbon::setTestNow('2026-12-16 12:00:00 UTC');
    $stage = 'migrations';
    verify($console->call('migrate', ['--force' => true]) === 0);
    $stage = 'fixture';
    // A fresh test login is supplied privately by the paired process.
    ['email' => $email, 'password' => $password] = receive();
    verify(str_ends_with($email, '@example.invalid') && strlen($password) === 43);
    $owner = User::factory()->create([
        'id' => 9007199254740993, 'email' => $email, 'password' => Hash::make($password),
    ]);
    $former = User::factory()->create();
    $former->moderatorGrants()->create(['role' => 'moderator', 'locale' => 'en', 'reason' => 'Synthetic', 'is_active' => false, 'revoked_at' => now()]);
    $story = Confession::factory()->create(['id' => 9007199254741001, 'locale' => 'pt-BR']);
    $other = Confession::factory()->create(['locale' => 'en', 'status' => 'unpublished', 'published_at' => null]);
    $staffStory = Confession::factory()->create();
    $comment = $story->comments()->create([
        'public_id' => (string) Str::uuid(), 'author_alias' => 'Lavbe #ABC123EF', 'status' => 'unpublished', 'body' => '',
    ]);
    $old = ['confession' => bindItem($story, $owner, 3), 'comment' => bindItem($comment, $owner, 6)];
    bindItem($other, $owner, 4);
    bindItem($staffStory, $former, 1);
    $stage = 'eligibility';
    verify(LegacyTransfer::owners()->sole()->is($owner));
    $items = [];
    $source = [];
    foreach (['confession', 'comment'] as $kind) {
        foreach (LegacyTransfer::items($owner, $kind)->orderBy('id')->get() as $item) {
            $id = $kind.'|'.$item->public_id;
            $record = $item->ownership;
            $source[$id] = [$item, $record->credential_version, $record->recovery_token_hash];
            $items[] = [
                'kind' => $kind, 'id' => (string) $item->id, 'public_id' => $item->public_id,
                'parent' => $kind === 'comment' ? (string) $item->confession_id : null,
                'locale' => $item->locale, 'category_key' => $item->category_key,
                'status' => $item->status, 'published_at' => $item->published_at?->toDateTimeString(),
                'alias' => $item->author_alias, 'credential_version' => $record->credential_version,
                'recovery_hash' => $record->recovery_token_hash,
            ];
        }
    }
    verify(count($items) === 3);
    reply(['id' => (string) $owner->id,
        'login_hash' => mac('transfer-email:'.mb_strtolower($owner->email)), 'password_hash' => $owner->getAuthPassword(), 'items' => $items]);
    $stage = 'return';
    ['changes' => $changes, 'codes' => $codes] = receive();
    verify(count($changes) === 2 && count($codes) === 2);

    // Source remains frozen. Import only selected release proofs. A Worker session
    // is not a Laravel session, so the reader re-enters with the saved code.
    $apply = static function (array $rows) use ($owner, $source, $codes): int {
        return DB::transaction(function () use ($rows, $owner, $source, $codes): int {
            $count = 0;
            foreach ($rows as $row) {
                $id = $row['kind'].'|'.$row['public_id'];
                verify(isset($source[$id]) && $row['account'] === (string) $owner->id);
                [$item, $version, $oldHash] = $source[$id];
                verify((string) $item->id === $row['id'] && $row['credential_version'] === $version + 1);
                $record = $item->ownership()->lockForUpdate()->sole();
                $proof = $row['recovery_hash'];
                verify(hash_equals(mac($codes[$row['kind']]), $proof) && ! hash_equals($oldHash, $proof));
                if ($record->user_id === null && $record->credential_version === $version + 1 && hash_equals($record->recovery_token_hash, $proof)) {
                    continue;
                }
                verify($record->user_id === $owner->id && $record->credential_version === $version && hash_equals($record->recovery_token_hash, $oldHash));
                app(LegacyTransfer::class)->release($owner, $row['kind'], $item->public_id, $proof, Str::random(40));
                $record->refresh()->forceFill(['session_token_hash' => null])->save();
                verify($record->user_id === null && $record->device_token_hash === null && $record->credential_version === $version + 1);
                $count++;
            }

            return $count;
        });
    };

    $stage = 'atomicity';
    $bad = $changes;
    $bad[1]['id'] = (string) $staffStory->id;
    try {
        $apply($bad);
        exit(3);
    } catch (LogicException) {
        verify($story->ownership()->sole()->user_id === $owner->id && $comment->ownership()->sole()->user_id === $owner->id);
    }
    $stage = 'restore';
    verify($apply($changes) === 2 && $apply($changes) === 0);
    verify(LegacyTransfer::items($owner, 'confession')->sole()->is($other) && ! LegacyTransfer::items($owner, 'comment')->exists());
    verify($staffStory->ownership()->sole()->user_id === $former->id && $other->ownership()->sole()->credential_version === 4);
    $kernel = $app->make(HttpKernel::class);
    foreach (['confession' => $story, 'comment' => $comment] as $kind => $item) {
        $stage = 'recover-'.$kind;
        $before = $item->ownership()->sole();
        verify($before->session_token_hash === null && hash_equals($before->recovery_token_hash, mac($codes[$kind])));
        $url = 'http://localhost/pt-br/'.($kind === 'comment' ? 'comment' : 'my').'/'.$item->public_id.'/recover';
        foreach ([[$old[$kind], 404], [$codes[$kind], 200], [$codes[$kind], 404]] as [$code, $expected]) {
            $request = Request::create($url, 'POST', ['recovery_code' => $code]);
            $response = $kernel->handle($request);
            verify($response->getStatusCode() === $expected);
            $kernel->terminate($request, $response);
        }
        $after = $item->ownership()->sole();
        verify($after->credential_version === $before->credential_version + 1 && $after->session_token_hash !== null
            && ! hash_equals($after->recovery_token_hash, $before->recovery_token_hash));
    }
    $stage = 'revocation';
    try {
        $apply($changes);
        exit(3);
    } catch (LogicException) {
        reply(['restored' => 2, 'unchanged' => 1, 'staffExcluded' => true, 'revoked' => true]);
    }
} catch (Throwable) {
    reply(['failed' => $stage]);
    exit(4);
}
