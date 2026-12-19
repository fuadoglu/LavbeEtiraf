<?php

namespace App\Http\Controllers;

use App\Support\Analytics\ExternalTags;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;

class ExternalConsentController extends Controller
{
    // HttpOnly preference cookies never cross the browser's script boundary.
    public function check(Request $request, ExternalTags $tags): JsonResponse
    {
        return response()->json([
            'analytics' => $tags->analytics($request) !== null,
            'ads' => $tags->enabled() && $request->cookie(ExternalTags::ADS_COOKIE) === 'accepted',
        ]);
    }

    public function update(Request $request, string $locale): RedirectResponse
    {
        $data = $request->validate([
            'purpose' => ['required', 'in:analytics,ads'],
            'choice' => ['required', 'in:accept,decline'],
        ]);
        $name = $data['purpose'] === 'analytics' ? ExternalTags::ANALYTICS_COOKIE : ExternalTags::ADS_COOKIE;

        return redirect()->route('legal.page', ['locale' => $locale, 'page' => 'cookies'])
            ->withCookie(cookie($name, $data['choice'] === 'accept' ? 'accepted' : 'declined',
                (int) config('analytics.reader_consent_days') * 1440, '/', null,
                $request->isSecure() || (bool) config('session.secure'), true, false, 'lax'));
    }
}
