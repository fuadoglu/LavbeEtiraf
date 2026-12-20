<?php

use App\Http\Controllers\SitemapController;
use App\Models\SiteIntegrationSetting;
use App\Support\Analytics\ExternalTags;
use App\Support\Http\ResponseHeaders;
use App\Support\Lavbe\RoutePatterns;

// Only compare-mode tests may opt into these two fictional verification files.
// Never load real integration settings, publisher identifiers or IndexNow secrets.
return (static function (): array {
    if (! app()->environment('testing') || config('app.url') !== 'http://localhost') {
        throw new LogicException('Discovery fixtures require the isolated reference environment.');
    }

    $robots = app(SitemapController::class)->robots()->getContent();
    $advertiser = new SiteIntegrationSetting([
        'ads_txt_enabled' => true,
        'adsense_client_id' => 'ca-pub-'.str_repeat('0', 16),
    ]);
    $record = app(ExternalTags::class)->publisherRecord($advertiser);
    $syntheticKey = 'synthetic-discovery-key';
    if ($record === null || ! preg_match('/^'.RoutePatterns::INDEXNOW_KEY.'$/D', $syntheticKey)
        || ! str_contains($robots, config('app.url').'/sitemap.xml')) {
        throw new LogicException('Invalid synthetic discovery contract.');
    }

    return [
        'robots' => str_replace(config('app.url').'/sitemap.xml', '{origin}/sitemap.xml', $robots),
        'robotsSeconds' => (int) config('seo.robots_cache_seconds'),
        'keySeconds' => (int) config('seo.indexnow_key_cache_seconds'),
        'textType' => ResponseHeaders::CONTENT_TYPE_TEXT,
        'samplePublisher' => $record."\n",
        'sampleKey' => $syntheticKey,
    ];
})();
