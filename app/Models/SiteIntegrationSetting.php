<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class SiteIntegrationSetting extends Model
{
    protected $fillable = [
        'ga4_enabled', 'ga4_measurement_id', 'ads_enabled', 'adsense_client_id',
        'story_slot_enabled', 'story_slot_id', 'mobile_story_slot_id', 'ads_txt_enabled', 'updated_by_user_id', 'lock_version',
        'home_slot_enabled', 'home_slot_id', 'mobile_home_slot_id',
        'topic_slot_enabled', 'topic_slot_id', 'mobile_topic_slot_id',
    ];

    protected function casts(): array
    {
        return [
            'ga4_enabled' => 'boolean', 'ads_enabled' => 'boolean',
            'home_slot_enabled' => 'boolean', 'topic_slot_enabled' => 'boolean',
            'ads_txt_enabled' => 'boolean', 'story_slot_enabled' => 'boolean', 'lock_version' => 'integer',
        ];
    }

    public static function current(): self
    {
        return self::query()->findOrFail(1);
    }
}
