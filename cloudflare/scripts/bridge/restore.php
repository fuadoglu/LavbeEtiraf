<?php

declare(strict_types=1);

use App\Models\Confession;
use App\Models\ConfessionComment;
use App\Models\User;
use App\Support\Lavbe\SearchPreview;
use App\Support\Moderation\ModerationService;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Contracts\Http\Kernel as HttpKernel;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;

$stage = 'isolation';
final class IdentityCollision extends LogicException {}

function check(bool $ok): void
{
    if (! $ok) {
        throw new LogicException;
    }
}

function same(array $actual, array $expected): void
{
    foreach ($expected as $key => $value) {
        check(array_key_exists($key, $actual) && $actual[$key] === $value);
    }
}

function one(array $rows, array $where): array
{
    $found = array_filter($rows, function ($row) use ($where) {
        foreach ($where as $key => $expected) {
            if (! array_key_exists($key, $row) || $row[$key] !== $expected) {
                return false;
            }
        }

        return true;
    });
    check(count($found) === 1);

    return reset($found);
}

function refuse(callable $attempt, string $failure = LogicException::class): void
{
    try {
        $attempt();
    } catch (LogicException $e) {
        check(get_class($e) === $failure);

        return;
    }
    throw new RuntimeException('Expected rejection');
}

function mac(string $text): string
{
    return hash_hmac('sha256', $text, config('app.key'));
}

function rows(string $table, array $where): array
{
    return DB::table($table)->where($where)->lockForUpdate()->get()->map(fn ($r) => (array) $r)->all();
}

function oneRow(string $table, array $where): array
{
    $result = rows($table, $where);
    check(count($result) === 1);

    return $result[0];
}

function grant(array $item, string $id, array $proofs): array
{
    same($item, ['credential_version' => 1, 'device_hash' => null, 'legacy_owner' => null]);
    check(isset($proofs[$id]) && hash_equals(mac($proofs[$id]), $item['recovery_hash']));

    // Session and remembered-device cookies have different authentication
    // formats. A fresh owner token is discarded, never exported to a client.
    return ['session_token_hash' => null, 'device_token_hash' => null, 'user_id' => null,
        'credential_version' => $item['credential_version'], 'recovery_token_hash' => $item['recovery_hash']];
}

const REVS = ['revision', 'title', 'body', 'author_display_name', 'category_key', 'subtopic_key', 'response_expectation'];
const EXPECTED = ['stories' => 2, 'write_revisions' => 3, 'ownership' => 2, 'reader_comments' => 1, 'staff_story_commands' => 2,
    'staff_audit' => 2, 'effects' => 1, 'discovery_outbox' => 1];

function validate(array $delta, array $proofs, string $actor): void
{
    check(count($proofs) === 3 && count($delta) === count(EXPECTED));
    foreach (EXPECTED as $table => $size) {
        check(array_is_list($delta[$table]) && count($delta[$table]) === $size);
    }
    $clock = now()->toDateTimeString();
    $story = one($delta['stories'], ['status' => 'public']);
    $pending = one($delta['stories'], ['status' => 'unpublished']);
    foreach ([$story, $pending] as $s) {
        check(Str::isUuid($s['public_id']) && is_int($s['id']) && $s['id'] > 0);
        same($s, ['locale' => 'en', 'category_key' => 'family', 'origin' => 'guest', 'reviews_open' => 1,
            'staff_actor' => null, 'staff_assignee_id' => null, 'publication_key' => null, 'publication_fingerprint' => null,
            'subtopic_override' => null, 'original_subtopic' => null, 'ad_decision' => 'pending', 'public_before_hide' => 0,
            'active_supports' => 0, 'commenters' => 0, 'unique_read_count' => 0, 'deleted_at' => null, 'republish_requested_at' => null]);
        $owner = one($delta['ownership'], ['story' => $s['id']]);
        same($owner, ['owner_hash' => null]);
        grant($owner, $s['public_id'], $proofs);
    }
    same($pending, ['approved' => 0, 'version' => 1, 'visibility_version' => 0, 'ever_public' => 0, 'published_at' => null,
        'public_updated_at' => null, 'public_revision' => null, 'subtopic' => null, 'title' => '', 'body' => '', 'author_display_name' => null, 'response_expectation' => null]);
    same($story, ['approved' => 1, 'version' => 4, 'visibility_version' => 1, 'ever_public' => 1,
        'public_revision' => 2, 'published_at' => $clock, 'public_updated_at' => $clock]);
    $id = $story['id'];
    foreach ($delta['write_revisions'] as $row) {
        same($row, ['reviews_open' => 1, 'category_key' => 'family', 'response_expectation' => 'advice',
            'subtopic_key' => 'mother', 'age_confirmed_at' => $clock, 'submitted_at' => $clock]);
        check($row['body'] !== '' && $row['title'] !== '' && preg_match('/^[0-9a-f]{64}$/D', $row['submission_key_hash']) === 1);
    }
    $r = one($delta['write_revisions'], ['story' => $id, 'revision' => 2, 'status' => 'approved', 'moderator_message' => null]);
    same($story, ['title' => $r['title'], 'body' => $r['body'], 'author_display_name' => $r['author_display_name'],
        'subtopic' => $r['subtopic_key'], 'response_expectation' => $r['response_expectation']]);
    one($delta['write_revisions'], ['story' => $pending['id'], 'revision' => 1, 'status' => 'pending', 'moderator_message' => null]);
    $first = one($delta['write_revisions'], ['story' => $id, 'revision' => 1, 'status' => 'changes_requested']);
    check(is_string($first['moderator_message']) && $first['moderator_message'] !== '');
    foreach ([1 => 'request_changes', 2 => 'approve'] as $revision => $decision) {
        $command = one($delta['staff_story_commands'], ['actor' => $actor, 'story' => $id, 'revision' => $revision, 'decision' => $decision]);
        same($command, ['source_locale' => 'en', 'destination_locale' => 'en', 'created_at' => $clock, 'internal_note_hash' => null,
            'reason' => $revision === 1 ? 'privacy' : 'acceptable', 'expected' => $revision === 1 ? 1 : 3, 'previous_state' => 'unpublished',
            'result_state' => $revision === 1 ? 'unpublished' : 'public',
            'author_message_hash' => $revision === 1 ? mac('staff-message|'.$first['moderator_message']) : null]);
        check(Str::isUuid($command['nonce']));
        one($delta['staff_audit'], ['actor' => $actor, 'action' => $decision, 'target' => (string) $id]);
    }
    same($delta['effects'][0], ['story' => $id, 'kind' => 'public', 'event_key' => $story['public_id'].':4', 'delivered' => 0]);
    same($delta['discovery_outbox'][0], ['story' => $id, 'locale' => 'en', 'kind' => 'public', 'lock_version' => 4,
        'event_type' => 'publish', 'visibility_version' => 1, 'public_revision_id' => 2, 'state' => 'pending', 'attempts' => 0,
        'response_code' => null, 'site_key' => null, 'last_attempt_at' => null, 'next_attempt_at' => null]);
    $m = $delta['reader_comments'][0];
    same($m, ['story' => $id, 'version' => 1, 'parent' => null, 'origin' => 'guest', 'status' => 'unpublished', 'approved' => 0,
        'owner_cookie_hash' => null, 'approved_body' => null, 'reaction_count' => 0, 'published_at' => null, 'response' => null,
        'response_version' => 1, 'response_snapshot' => null, 'response_approved' => 0, 'withdraw_key' => null, 'created_at' => $clock]);
    check(Str::isUuid($m['public_id']) && $m['body'] !== '');
    grant($m, $m['public_id'], $proofs);
}

function preflightIdentity(string $uuid, string $alias, string $submission, string $recovery): void
{
    if (DB::table('confessions')->where('public_id', $uuid)->orWhere('author_alias', $alias)
        ->orWhere('submission_key_hash', $submission)->lockForUpdate()->exists()
        || DB::table('confession_comments')->where('public_id', $uuid)->orWhere('idempotency_hash', $submission)
            ->lockForUpdate()->exists()) {
        throw new IdentityCollision;
    }
    foreach (['confession_ownerships', 'comment_ownerships'] as $table) {
        check(! DB::table($table)->where('recovery_token_hash', $recovery)->lockForUpdate()->exists());
    }
}

function createStory(array $s, array $delta, array $proofs, User $actor): Confession
{
    $id = $s['id'];
    $first = one($delta['write_revisions'], ['story' => $id, 'revision' => 1]);
    $owner = one($delta['ownership'], ['story' => $id]);
    preflightIdentity($s['public_id'], $s['author_alias'], $first['submission_key_hash'], $owner['recovery_hash']);
    $target = Confession::create([
        'origin' => 'guest', 'locale' => $s['locale'], 'status' => 'unpublished', 'title' => '', 'body' => '',
        'public_id' => $s['public_id'], 'author_alias' => $s['author_alias'], 'reviews_open' => true,
        'age_confirmed_at' => $first['age_confirmed_at'], 'submission_key_hash' => $first['submission_key_hash'],
        'payload_fingerprint' => $first['payload_fingerprint'],
    ]);
    check($target->id > 9007199254740992);
    $target->ownership()->create(grant($owner, $s['public_id'], $proofs) + ['owner_token_hash' => bin2hex(random_bytes(32))]);
    foreach (range(1, $s['approved'] ? 2 : 1) as $n) {
        $version = one($delta['write_revisions'], ['story' => $id, 'revision' => $n]);
        if ($n === 2) {
            $target->refresh();
            check($target->canSubmitRevision($target->revisions()->sole()));
            $target->increment('lock_version');
        }
        $revision = $target->revisions()->create(array_intersect_key($version, array_flip(REVS)) + ['status' => 'pending']);
        if ($version['status'] === 'pending') {
            continue;
        }
        $command = one($delta['staff_story_commands'], ['story' => $id, 'revision' => $n]);
        $result = app(ModerationService::class)->decide($actor, $target->id, $revision->id, $command['expected'],
            $command['decision'], $command['reason'], $version['moderator_message'], null, $command['command'], false, $command['nonce']);
        check(! $result['replayed']);
    }

    return $target->refresh();
}

function createComment(Confession $target, array $item, array $proofs): void
{
    preflightIdentity($item['public_id'], $item['author_alias'], $item['submission_key'], $item['recovery_hash']);
    $comment = $target->comments()->create([
        'origin' => 'guest', 'public_id' => $item['public_id'], 'author_alias' => $item['author_alias'],
        'status' => 'unpublished', 'body' => '', 'idempotency_hash' => $item['submission_key'],
        'idempotency_fingerprint' => mac('worker-comment|'.$item['submission_key'].'|'.$item['body']),
    ]);
    $comment->revisions()->create(['revision' => 1, 'body' => $item['body'], 'status' => 'pending']);
    $comment->ownership()->create(grant($item, $item['public_id'], $proofs) + ['owner_token_hash' => bin2hex(random_bytes(32))]);
    // In Laravel a pending guest comment advances the parent's moderation lock.
    $target->increment('lock_version');
}

function verifyMirror(array $delta, array $proofs): void
{
    $clock = now()->toDateTimeString();
    foreach ($delta['stories'] as $s) {
        $first = one($delta['write_revisions'], ['story' => $s['id'], 'revision' => 1]);
        $target = oneRow('confessions', ['public_id' => $s['public_id']]);
        $public = (bool) $s['approved'];
        $id = $target['id'];
        check(is_int($id) && $id > 9007199254740992 && $s['status'] === $target['status']);
        same($target, [
            'origin' => $s['origin'], 'locale' => $s['locale'], 'author_alias' => $s['author_alias'], 'title' => $s['title'], 'body' => $s['body'],
            'ever_public' => $s['ever_public'], 'published_at' => $s['published_at'], 'public_updated_at' => $s['public_updated_at'],
            'first_published_at' => $s['published_at'], 'age_confirmed_at' => $first['age_confirmed_at'], 'reviews_open' => $s['reviews_open'],
            'response_expectation' => $s['response_expectation'], 'category_key' => $public ? $s['category_key'] : null,
            'created_at' => $clock, 'deleted_at' => null, 'submission_key_hash' => $first['submission_key_hash'],
            'payload_fingerprint' => $first['payload_fingerprint'], 'lock_version' => $s['version'] + (int) $public,
            'visibility_version' => $public ? 3 : 1,
        ]);
        $ownership = one($delta['ownership'], ['story' => $s['id']]);
        same(oneRow('confession_ownerships', ['confession_id' => $id]), grant($ownership, $s['public_id'], $proofs));
        $revisions = rows('confession_revisions', ['confession_id' => $id]);
        check(count($revisions) === ($public ? 2 : 1));
        foreach ($revisions as $rev) {
            $source = one($delta['write_revisions'], ['story' => $s['id'], 'revision' => $rev['revision']]);
            same($rev, array_intersect_key($source, array_flip(REVS)) + [
                'status' => $source['status'], 'created_at' => $source['submitted_at'], 'moderator_message' => $source['moderator_message'],
                'reviewed_by_user_id' => $public ? 1 : null, 'reviewed_at' => $public ? $clock : null,
            ]);
            if (! $public) {
                continue;
            }
            $cmd = one($delta['staff_story_commands'], ['story' => $s['id'], 'revision' => $rev['revision']]);
            same(oneRow('moderation_audits', ['request_id' => $cmd['nonce']]), [
                'actor_user_id' => 1, 'target_type' => 'confession', 'target_key' => (string) $id,
                'target_public_id' => $s['public_id'], 'revision_id' => $rev['id'], 'decision' => $cmd['decision'],
                'reason_code' => $cmd['reason'], 'previous_state' => $cmd['previous_state'], 'new_state' => $cmd['result_state'],
                'expected_lock_version' => $cmd['expected'], 'resulting_lock_version' => $cmd['expected'] + 1, 'created_at' => $cmd['created_at'],
            ]);
        }
        if (! $public) {
            check($target['public_revision_id'] === null && rows('confession_search_documents', ['confession_id' => $id]) === []);

            continue;
        }
        $live = one($revisions, ['revision' => $s['public_revision']]);
        check($target['public_revision_id'] === $live['id']);
        same(oneRow('confession_subtopics', ['confession_id' => $id]), ['revision_id' => $live['id'], 'subtopic_key' => $s['subtopic']]);
        same(oneRow('moderation_outbox', ['target_public_id' => $s['public_id']]), [
            'event_type' => 'publish', 'attempts' => 0, 'dispatched_at' => null, 'revision_id' => $live['id'],
            'visibility_version' => $target['visibility_version'], 'locale' => $s['locale'], 'category_key' => $s['category_key'],
        ]);
        same(oneRow('confession_search_documents', ['confession_id' => $id]), [
            'title' => SearchPreview::fold($s['title'], $s['locale']), 'body' => SearchPreview::fold($s['body'], $s['locale']),
        ]);
        $comment = $delta['reader_comments'][0];
        $row = oneRow('confession_comments', ['confession_id' => $id]);
        same($row, ['origin' => 'guest', 'status' => 'unpublished', 'body' => '', 'public_id' => $comment['public_id'],
            'author_alias' => $comment['author_alias'], 'published_at' => null, 'public_revision_id' => null,
            'idempotency_hash' => $comment['submission_key'], 'created_at' => $comment['created_at']]);
        same(oneRow('confession_comment_revisions', ['comment_id' => $row['id']]), ['body' => $comment['body'], 'revision' => 1, 'status' => 'pending']);
        same(oneRow('comment_ownerships', ['comment_id' => $row['id']]), grant($comment, $comment['public_id'], $proofs));
    }
}

// Full destination manifest for this small isolated fixture. Includes all
// pre-existing rows. Never persisted outside the disposable socket database.
function manifest(): array
{
    $tables = ['users', 'moderator_grants', 'confessions', 'confession_revisions', 'confession_ownerships',
        'confession_search_documents', 'confession_search_grams', 'confession_subtopics', 'confession_comments',
        'confession_comment_revisions', 'comment_ownerships', 'moderation_audits', 'moderation_outbox'];
    $result = [];
    foreach ($tables as $table) {
        $rows = DB::table($table)->get()->map(fn ($r) => mac(json_encode($r, JSON_THROW_ON_ERROR)))->all();
        sort($rows);
        $result[$table] = $rows;
    }

    return $result;
}

function importFrozen(array $delta, array $proofs, string $actor, array $before): int
{
    return DB::transaction(function () use ($delta, $proofs, $actor, $before) {
        validate($delta, $proofs, $actor);
        $payload = mac(json_encode($delta, JSON_THROW_ON_ERROR));
        $reviewer = User::query()->lockForUpdate()->findOrFail(1);
        check($reviewer->moderatorGrants()->where('locale', 'en')->where('is_active', true)->whereNull('revoked_at')->exists());
        $receipt = DB::table('synthetic_bridge')->lockForUpdate()->first();
        if ($receipt) {
            check(hash_equals($receipt->source_hash, $payload));
            verifyMirror($delta, $proofs);
            check(hash_equals($receipt->target_hash, mac(json_encode(manifest(), JSON_THROW_ON_ERROR))));

            return 0;
        }
        check(manifest() === $before);
        $public = createStory(one($delta['stories'], ['status' => 'public']), $delta, $proofs, $reviewer);
        createStory(one($delta['stories'], ['status' => 'unpublished']), $delta, $proofs, $reviewer);
        createComment($public, $delta['reader_comments'][0], $proofs);
        verifyMirror($delta, $proofs);
        $after = manifest();
        $increments = ['confessions' => 2, 'confession_revisions' => 3, 'confession_ownerships' => 2,
            'confession_search_documents' => 1, 'confession_subtopics' => 1, 'confession_comments' => 1,
            'confession_comment_revisions' => 1, 'comment_ownerships' => 1, 'moderation_audits' => 2, 'moderation_outbox' => 1];
        foreach ($after as $name => $rows) {
            check(! array_diff($before[$name], $rows));
            $added = count($rows) - count($before[$name]);
            check($name === 'confession_search_grams' ? $added > 0 : $added === ($increments[$name] ?? 0));
        }
        DB::table('synthetic_bridge')->insert(['id' => 1, 'source_hash' => $payload, 'target_hash' => mac(json_encode($after, JSON_THROW_ON_ERROR))]);

        return 3;
    });
}

function http(HttpKernel $kernel, string $method, string $url, int $status, array $input = [], int $client = 1): string
{
    $request = Request::create('http://localhost'.$url, $method, $input, [], [], ['REMOTE_ADDR' => '127.0.0.'.$client]);
    $response = $kernel->handle($request);
    check($response->getStatusCode() === $status);
    $kernel->terminate($request, $response);

    return (string) $response->getContent();
}

try {
    $root = dirname(getcwd());
    $socket = (string) getenv('DB_SOCKET');
    $actor = (string) getenv('LAVBE_BRIDGE_REVIEWER');
    check(PHP_SAPI === 'cli' && getenv('LAVBE_BRIDGE') === 'offline' && getenv('APP_ENV') === 'testing'
        && preg_match('~^/tmp/lavbe-drill-[a-zA-Z0-9_-]+/db\.sock$~D', $socket) === 1
        && filetype($socket) === 'socket' && basename(getcwd()) === 'cloudflare'
        && ! is_file($root.'/.env') && ! is_file($root.'/.env.testing')
        && in_array(fstat(STDIN)['mode'] & 0170000, [0010000, 0140000], true)
        && in_array(fstat(STDOUT)['mode'] & 0170000, [0010000, 0140000], true));
    require $root.'/vendor/autoload.php';
    $app = require $root.'/bootstrap/app.php';
    $app->loadEnvironmentFrom('.env.synthetic-absent');
    $app->make(Kernel::class)->bootstrap();
    check(Str::isUuid($actor) && config('app.env') === 'testing' && ! config('app.debug')
        && config('database.default') === 'mysql' && ! config('database.connections.mysql.url')
        && config('database.connections.mysql.database') === 'trial' && config('database.connections.mysql.unix_socket') === $socket
        && config('session.driver') === 'array' && config('cache.default') === 'array' && config('logging.default') === 'null');
    Http::preventStrayRequests();
    Mail::fake();
    Queue::fake();
    $stage = 'projection';
    ['delta' => $delta,'proofs' => $proofs,'now' => $clock] = json_decode(stream_get_contents(STDIN, 100001), true, 20, JSON_THROW_ON_ERROR);
    check($clock === '2026-12-16 12:00:00');
    Carbon::setTestNow($clock.' UTC');
    check(DB::connection()->getDatabaseName() === 'trial' && DB::table('confessions')->count() === 17);
    DB::statement('CREATE TABLE synthetic_bridge (id INT PRIMARY KEY, source_hash CHAR(64) NOT NULL, target_hash CHAR(64) NOT NULL) ENGINE=InnoDB');
    $before = manifest();
    $stage = 'source validation';
    validate($delta, $proofs, $actor);
    $apply = fn (array $data) => importFrozen($data, $proofs, $actor, $before);
    $wrong = $proofs;
    $wrong[array_key_first($wrong)] = Str::random(43);
    refuse(fn () => importFrozen($delta, $wrong, $actor, $before));
    $stage = 'unmapped and unauthorized checks';
    $bad = $delta;
    $bad['ownership'][0]['device_hash'] = bin2hex(random_bytes(32));
    refuse(fn () => $apply($bad));
    $bad = $delta;
    $bad['reader_comments'][0]['device_hash'] = bin2hex(random_bytes(32));
    refuse(fn () => $apply($bad));
    $bad = $delta;
    $bad['staff_story_commands'][0]['actor'] = (string) Str::uuid();
    refuse(fn () => $apply($bad));
    $bad = $delta;
    $bad['discovery_outbox'][0]['attempts'] = 1;
    refuse(fn () => $apply($bad));
    $stage = 'late collision rollback';
    $bad = $delta;
    $bad['reader_comments'][0]['submission_key'] = $bad['write_revisions'][0]['submission_key_hash'];
    refuse(fn () => $apply($bad), IdentityCollision::class);
    $bad = $delta;
    $bad['stories'][1]['author_alias'] = $bad['stories'][0]['author_alias'];
    refuse(fn () => $apply($bad), IdentityCollision::class);
    check(manifest() === $before && DB::table('synthetic_bridge')->count() === 0);
    $stage = 'import';
    $start = hrtime(true);
    check($apply($delta) === 3);
    $stage = 'replay';
    DB::disconnect();
    $replayed = $apply($delta);
    check($replayed === 0);
    $after = manifest();
    $added = fn (string $name) => count($after[$name]) - count($before[$name]);
    $totals = [
        'stories' => $added('confessions'), 'public' => Confession::query()->public()->whereIn('public_id', array_column($delta['stories'], 'public_id'))->count(),
        'revisions' => $added('confession_revisions'), 'comments' => $added('confession_comments'),
        'owners' => $added('confession_ownerships') + $added('comment_ownerships'), 'audits' => $added('moderation_audits'),
        'outbox' => $added('moderation_outbox'), 'replay' => $replayed,
    ];
    $stale = $delta;
    $stale['write_revisions'][0]['body'] .= ' conflict';
    refuse(fn () => $apply($stale));
    check($after === manifest());
    $kernel = $app->make(HttpKernel::class);
    $stage = 'target drift';
    DB::beginTransaction();
    try {
        $pending = one($delta['stories'], ['status' => 'unpublished']);
        DB::table('confessions')->where('public_id', $pending['public_id'])->increment('lock_version');
        refuse(fn () => $apply($delta));
    } finally {
        DB::rollBack();
    }
    check($after === manifest());
    $stage = 'reader surface';
    foreach ($delta['stories'] as $s) {
        $page = http($kernel, 'GET', '/en/confession/'.$s['public_id'], $s['approved'] ? 200 : 404);
        if ($s['approved']) {
            check(str_contains($page, $s['title']) && ! str_contains($page, $delta['reader_comments'][0]['body'])
                && ! str_contains($page, one($delta['write_revisions'], ['story' => $s['id'], 'revision' => 1])['body']));
        }
    }
    $elapsed = (int) round((hrtime(true) - $start) / 1e6);
    $stage = 'owner re-entry';
    foreach ([...$delta['stories'], ...$delta['reader_comments']] as $i => $row) {
        $id = $row['public_id'];
        $path = '/en/'.($i === 2 ? 'comment' : 'my').'/'.$id.'/recover';
        $beforeGrant = ($i === 2 ? ConfessionComment::class : Confession::class)::where('public_id', $id)->sole()->ownership()->sole();
        foreach ([[Str::random(43), 404], [$proofs[$id], 200], [$proofs[$id], 404]] as [$code,$expected]) {
            http($kernel, 'POST', $path, $expected, ['recovery_code' => $code], 1 + $i);
        }
        $current = $beforeGrant->fresh();
        check($current->credential_version === $beforeGrant->credential_version + 1 && $current->session_token_hash !== null
            && ! hash_equals($current->recovery_token_hash, $beforeGrant->recovery_token_hash));
    }
    $stage = 'revocation';
    $rotated = manifest();
    refuse(fn () => $apply($delta));
    check($rotated === manifest());
    require __DIR__.'/device.php';
    $deviceMs = exerciseDevice($kernel, one($delta['stories'], ['status' => 'public'])['public_id']);
    echo json_encode(['counts' => $totals, 'restore_ms' => $elapsed, 'device_ms' => $deviceMs], JSON_THROW_ON_ERROR);
} catch (Throwable) {
    fwrite(STDERR, 'Bridge refused at '.$stage.PHP_EOL);
    exit(3);
}
