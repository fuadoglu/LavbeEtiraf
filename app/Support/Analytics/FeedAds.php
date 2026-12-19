<?php

namespace App\Support\Analytics;

use App\Http\Controllers\GuestConfessionController;
use App\Models\Confession;
use App\Models\SiteIntegrationSetting;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Http\Request;
use Illuminate\Pagination\LengthAwarePaginator;
use Illuminate\Support\Facades\URL;

final readonly class FeedAds
{
    public function __construct(private ExternalTags $tags, private GuestConfessionController $owners) {}

    public function forPage(Request $request, LengthAwarePaginator $page, ?string $category, string $sort): ?array
    {
        $surface = $category === null ? 'home' : 'topic';
        $slot = $this->slot($request, $page->getCollection(), $surface);
        PublicTraffic::record($request, $surface, $slot !== null);
        if (! $slot) {
            return null;
        }

        // Sign the original feed selection to prevent arbitrary offset/rank queries.
        $slot['check'] = URL::temporarySignedRoute('feed.ad-check', now()->addMinutes((int) config('external_tags.feed_check_minutes')), [
            'locale' => $request->route('locale'), 'category' => $category,
            'sort' => $sort, 'page' => $page->currentPage(),
        ], absolute: false);

        return $slot;
    }

    /** @param Collection<int, Confession> $stories */
    public function slot(Request $request, Collection $stories, string $surface): ?array
    {
        if (! $this->tags->eligibleRequest($request) || $request->cookie(ExternalTags::ADS_COOKIE) !== 'accepted'
            || $stories->count() <= (int) config('external_tags.feed_after')) {
            return null;
        }
        $settings = SiteIntegrationSetting::current();
        if ($this->tags->settingsBlock($settings, $surface)) {
            return null;
        }

        $version = [$surface, $settings->lock_version];
        foreach ($stories as $story) {
            if (! $this->tags->feedReviewAllowed($story, $settings) || $this->tags->decision($story) !== 'approved') {
                return null;
            }
            $version[] = [$story->public_id, $story->public_revision_id, $story->visibility_version];
        }
        $stories->loadMissing('ownership');
        if ($stories->contains(fn ($story) => $this->owners->canManage($request, $story))) {
            return null;
        }

        return [
            'client' => $settings->adsense_client_id,
            'slot' => $settings->{$surface.'_slot_id'},
            'mobile' => $settings->{'mobile_'.$surface.'_slot_id'},
            'version' => hash('sha256', json_encode($version, JSON_THROW_ON_ERROR)),
        ];
    }
}
