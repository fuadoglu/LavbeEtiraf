<?php

namespace App\Http\Controllers;

use App\Support\Analytics\ExternalTags;
use App\Support\Analytics\FeedAds;
use App\Support\Analytics\PublicTraffic;
use App\Support\Lavbe\FeedQuery;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class ExternalConsentController extends Controller
{
    public function feedCheck(Request $request, FeedQuery $feed, FeedAds $ads, ExternalTags $tags): Response
    {
        abort_unless($tags->eligibleRequest($request) && $request->cookie(ExternalTags::ADS_COOKIE) === 'accepted', 404);
        $category = $request->query('category');
        $stories = $feed->build(app()->getLocale(), $category, $request->query('sort'))
            ->forPage($request->integer('page'), (int) config('feed.page_size'))->get();
        $slot = $ads->slot($request, $stories, $category === null ? 'home' : 'topic');

        return response('', $slot && $slot['version'] === $request->header('X-Ad-Version') ? 204 : 404);
    }

    // HttpOnly preference cookies never cross the browser's script boundary.
    public function check(Request $request, ExternalTags $tags): JsonResponse
    {
        return response()->json([
            'analytics' => $tags->analytics($request) !== null,
            'ads' => $tags->adsReady() && $request->cookie(ExternalTags::ADS_COOKIE) === 'accepted',
        ]);
    }

    public function update(Request $request, string $locale): RedirectResponse
    {
        $data = $request->validate([
            'purpose' => ['required', 'in:analytics,ads,traffic'],
            'choice' => ['required', 'in:accept,decline'],
        ]);
        $name = match ($data['purpose']) {
            'analytics' => ExternalTags::ANALYTICS_COOKIE,
            'ads' => ExternalTags::ADS_COOKIE,
            'traffic' => PublicTraffic::COOKIE,
        };
        abort_if($data['purpose'] === 'traffic' && $data['choice'] === 'accept' && ! PublicTraffic::enabled(), 404);

        return redirect()->route('legal.page', ['locale' => $locale, 'page' => 'cookies'])
            ->withCookie(cookie($name, $data['choice'] === 'accept' ? 'accepted' : 'declined',
                (int) config('analytics.reader_consent_days') * 1440, '/', null,
                $request->isSecure() || (bool) config('session.secure'), true, false, 'lax'));
    }
}
