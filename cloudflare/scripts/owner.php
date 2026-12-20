<?php

use Illuminate\Cookie\CookieValuePrefix;
use Illuminate\Encryption\Encrypter;

if (PHP_SAPI !== 'cli') {
    exit(2);
}
require dirname(__DIR__, 2).'/vendor/autoload.php';
$inputs = json_decode(stream_get_contents(STDIN), true, flags: JSON_THROW_ON_ERROR);
$key = base64_decode(substr($inputs['key'], 7), true);
$encrypter = new Encrypter($key, 'AES-256-CBC');
$result = [];
foreach ($inputs['values'] as $name => $value) {
    $result[$name] = [
        'hash' => hash_hmac('sha256', $value, $inputs['key']),
        'cookie' => $encrypter->encryptString(CookieValuePrefix::create($name, $key).$value),
    ];
}
echo json_encode($result, JSON_THROW_ON_ERROR);
