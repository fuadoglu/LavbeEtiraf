<?php

namespace App\Http\Controllers;

use App\Support\Http\ResponseHeaders;
use App\Support\Search\IndexNowDispatcher;
use Illuminate\Http\Response;

class IndexNowKeyController extends Controller
{
    public function __invoke(string $key, IndexNowDispatcher $dispatcher): Response
    {
        $configuredKey = (string) config('services.indexnow.key');

        abort_unless($dispatcher->configurationIsValid() && hash_equals($configuredKey, $key), 404);

        return response($configuredKey, 200, [
            'Content-Type' => ResponseHeaders::CONTENT_TYPE_TEXT,
            'Cache-Control' => ResponseHeaders::CACHE_PUBLIC_MAX_AGE_PREFIX.(int) config('seo.indexnow_key_cache_seconds'),
            'X-Content-Type-Options' => ResponseHeaders::CONTENT_TYPE_OPTIONS_NOSNIFF,
        ]);
    }
}
