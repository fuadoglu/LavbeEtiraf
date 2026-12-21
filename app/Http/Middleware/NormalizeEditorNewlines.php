<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

final class NormalizeEditorNewlines
{
    public function handle(Request $request, Closure $next): Response
    {
        // Native forms encode LF from textarea.value as CRLF during submission.
        if ($request->routeIs(
            'confessions.store', 'confessions.revise', 'moderation.confessions.store',
            'moderation.calendar.store', 'confessions.comments.store',
            'confessions.continuations.store', 'confessions.comment.response',
        ) && is_string($body = $request->input('body'))) {
            $request->merge(['body' => str_replace(["\r\n", "\r"], "\n", $body)]);
        }

        return $next($request);
    }
}
