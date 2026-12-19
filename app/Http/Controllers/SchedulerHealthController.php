<?php

namespace App\Http\Controllers;

use App\Support\Http\ResponseHeaders;
use App\Support\Operations\Monitor;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

final class SchedulerHealthController
{
    public function __invoke(): Response
    {
        try {
            $live = Monitor::heartbeat();
        } catch (Throwable) {
            $live = false;
        }

        return response('', $live ? 204 : 503, [
            'Cache-Control' => ResponseHeaders::CACHE_NO_STORE,
            'X-Robots-Tag' => ResponseHeaders::ROBOTS_PRIVATE,
        ]);
    }
}
