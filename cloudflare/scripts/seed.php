<?php

use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\SearchPreview;
use App\Support\Moderation\ModeratorMfaService;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\DB;

if (PHP_SAPI !== 'cli' || getenv('APP_ENV') !== 'testing' ||
    ! preg_match('~^/tmp/lavbe-drill-[a-zA-Z0-9_-]+/db\.sock$~D', (string) getenv('DB_SOCKET'))) {
    exit(2);
}
$root = dirname(__DIR__, 2);
require $root.'/vendor/autoload.php';
$app = require $root.'/bootstrap/app.php';
$app->loadEnvironmentFrom('.env.synthetic-absent');
$app->make(Kernel::class)->bootstrap();
if (config('database.default') !== 'mysql' || config('database.connections.mysql.database') !== 'trial'
    || config('database.connections.mysql.unix_socket') !== getenv('DB_SOCKET') || config('database.connections.mysql.url')) {
    exit(2);
}
$mfa = app(ModeratorMfaService::class);
if (($argv[1] ?? '') === 'verify') {
    $data = json_decode(stream_get_contents(STDIN), true, flags: JSON_THROW_ON_ERROR);
    $secret = $mfa->decryptSecret($data['sealed']);
    exit(hash_equals(hash('sha256', $secret), $data['digest']) ? 0 : 2);
}
$secret = bin2hex(random_bytes(20));
DB::transaction(function () use ($mfa, $secret) {
    DB::table('users')->insert(['id' => 1, 'name' => 'Synthetic', 'email' => 'fixture@example.invalid', 'password' => '!']);
    DB::table('moderator_mfas')->insert(['user_id' => 1, 'secret_ciphertext' => $mfa->encryptSecret($secret)]);
    foreach (app(LocaleRegistry::class)->all() as $index => $language) {
        $id = 9007199254740993 + $index;
        $time = '2026-12-16 12:00:00';
        $text = ['category_key' => 'family', 'title' => $language['native'], 'body' => "🪶\nİı e\u{0301} 漢字 한국어\t".$index];
        DB::table('confessions')->insert($text + [
            'id' => $id, 'public_id' => sprintf('00000000-0000-4000-8000-%012d', $index + 1),
            'locale' => $language['code'], 'published_at' => $time, 'status' => 'public',
            'public_updated_at' => $time, 'ever_public' => true,
        ]);
        DB::table('confession_revisions')->insert($text + [
            'id' => $id, 'revision' => 1, 'confession_id' => $id, 'status' => 'approved',
        ]);
        DB::table('confessions')->where('id', $id)->update(['public_revision_id' => $id]);
        DB::table('confession_search_documents')->insert([
            'confession_id' => $id, 'title' => SearchPreview::fold($text['title'], $language['code']),
            'body' => SearchPreview::fold($text['body'], $language['code']),
        ]);
        DB::table('confession_ownerships')->insert([
            'confession_id' => $id, 'owner_token_hash' => bin2hex(random_bytes(32)),
            'recovery_token_hash' => bin2hex(random_bytes(32)),
        ]);
    }
});
echo hash('sha256', $secret);
