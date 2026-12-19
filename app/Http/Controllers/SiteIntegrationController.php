<?php

namespace App\Http\Controllers;

use App\Models\Confession;
use App\Models\ModerationAudit;
use App\Models\SiteIntegrationSetting;
use App\Support\Analytics\ExternalTags;
use App\Support\Http\ResponseHeaders;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\View\View;
use Symfony\Component\HttpFoundation\Response;

class SiteIntegrationController extends Controller
{
    public function adsTxt(ExternalTags $tags): Response
    {
        $record = $tags->publisherRecord(SiteIntegrationSetting::current());

        return response($record ? $record."\n" : '', $record ? 200 : 404, [
            'Content-Type' => ResponseHeaders::CONTENT_TYPE_TEXT,
            'X-Content-Type-Options' => ResponseHeaders::CONTENT_TYPE_OPTIONS_NOSNIFF,
            'Cache-Control' => ResponseHeaders::CACHE_NO_STORE,
        ]);
    }

    public function edit(): Response|View
    {
        return $this->privateView('moderation.site-settings', ['settings' => SiteIntegrationSetting::current()]);
    }

    public function update(Request $request, string $locale): Response
    {
        $feedRequired = $request->boolean('home_slot_enabled') || $request->boolean('topic_slot_enabled');
        $storyRequired = $request->boolean('story_slot_enabled') || ($request->boolean('ads_enabled') && ! $feedRequired);
        $adsRequired = $storyRequired || $feedRequired;
        $validator = Validator::make($request->all(), [
            'ga4_measurement_id' => [Rule::requiredIf($request->boolean('ga4_enabled')), 'nullable', 'string', 'regex:'.ExternalTags::GA_ID],
            'adsense_client_id' => [Rule::requiredIf($adsRequired || $request->boolean('ads_txt_enabled')), 'nullable', 'string', 'regex:'.ExternalTags::CLIENT_ID],
            'story_slot_id' => [Rule::requiredIf($storyRequired), 'nullable', 'string', 'regex:'.ExternalTags::SLOT_ID],
            'home_slot_enabled' => ['sometimes', 'accepted'],
            'topic_slot_enabled' => ['sometimes', 'accepted'],
            'home_slot_id' => [Rule::requiredIf($request->boolean('home_slot_enabled')), 'nullable', 'string', 'regex:'.ExternalTags::SLOT_ID],
            'topic_slot_id' => [Rule::requiredIf($request->boolean('topic_slot_enabled')), 'nullable', 'string', 'regex:'.ExternalTags::SLOT_ID],
            'mobile_home_slot_id' => ['nullable', 'string', 'regex:'.ExternalTags::SLOT_ID],
            'mobile_topic_slot_id' => ['nullable', 'string', 'regex:'.ExternalTags::SLOT_ID],
            'mobile_story_slot_id' => ['nullable', 'string', 'regex:'.ExternalTags::SLOT_ID],
            'ads_txt_enabled' => ['sometimes', 'accepted'],
            'ga4_enabled' => ['sometimes', 'accepted'],
            'ads_enabled' => ['sometimes', 'accepted'],
            'story_slot_enabled' => ['sometimes', 'accepted'],
            'expected_lock_version' => ['required', 'integer', 'min:0'],
        ], [
            '*.required' => __('growth.invalid'),
            '*.regex' => __('growth.invalid'),
            '*.string' => __('growth.invalid'),
        ]);
        if ($validator->fails()) {
            $old = array_filter($request->only([
                'ga4_measurement_id', 'adsense_client_id', 'story_slot_id', 'ga4_enabled', 'ads_enabled',
                'story_slot_enabled', 'mobile_story_slot_id', 'ads_txt_enabled', 'expected_lock_version',
                'home_slot_enabled', 'home_slot_id', 'mobile_home_slot_id',
                'topic_slot_enabled', 'topic_slot_id', 'mobile_topic_slot_id',
            ]), fn ($value) => is_string($value) || is_numeric($value));
            $old['_form_errors'] = array_fill_keys($validator->errors()->keys(), __('growth.invalid'));

            return redirect()->route('moderation.settings', ['locale' => $locale])
                ->withErrors($validator)->withInput($old);
        }
        $data = $validator->validated();
        $values = [
            'ga4_enabled' => $request->boolean('ga4_enabled'),
            'ga4_measurement_id' => $data['ga4_measurement_id'] ?? null,
            'ads_enabled' => $request->boolean('ads_enabled'),
            'adsense_client_id' => $data['adsense_client_id'] ?? null,
            'story_slot_enabled' => $request->boolean('story_slot_enabled'),
            'story_slot_id' => $data['story_slot_id'] ?? null,
            'mobile_story_slot_id' => $data['mobile_story_slot_id'] ?? null,
            'ads_txt_enabled' => $request->boolean('ads_txt_enabled'),
        ];
        foreach (['home', 'topic'] as $surface) {
            $values[$surface.'_slot_enabled'] = $request->boolean($surface.'_slot_enabled');
            $values[$surface.'_slot_id'] = $data[$surface.'_slot_id'] ?? null;
            $values['mobile_'.$surface.'_slot_id'] = $data['mobile_'.$surface.'_slot_id'] ?? null;
        }
        $conflict = DB::transaction(function () use ($request, $values, $data): ?SiteIntegrationSetting {
            $settings = SiteIntegrationSetting::query()->whereKey(1)->lockForUpdate()->firstOrFail();
            if ($settings->lock_version !== (int) $data['expected_lock_version']) {
                return $settings;
            }
            $before = $settings->only(array_keys($values));
            $settings->forceFill($values + [
                'updated_by_user_id' => $request->user()->id,
                'lock_version' => $settings->lock_version + 1,
            ])->save();
            ModerationAudit::query()->create([
                'actor_user_id' => $request->user()->id,
                'grant_snapshot' => ['role' => 'admin', 'locale' => '*'],
                'target_type' => 'site_setting', 'target_key' => 'integrations',
                'decision' => 'update_settings', 'reason_code' => 'administrative_configuration',
                'reason' => implode(', ', array_keys(array_diff_assoc($values, $before))),
                'previous_state' => 'version_'.(int) ($settings->lock_version - 1),
                'new_state' => 'version_'.$settings->lock_version,
                'request_id' => (string) Str::uuid(), 'created_at' => now(),
            ]);

            return null;
        }, (int) config('database.transaction_retries'));
        if ($conflict) {
            $labels = [
                'ga4_enabled' => 'moderation.settings_ga4_enabled',
                'ads_enabled' => 'moderation.settings_ads_enabled',
                'story_slot_enabled' => 'moderation.settings_slot_enabled',
                'ga4_measurement_id' => 'moderation.settings_ga4_id',
                'adsense_client_id' => 'moderation.settings_ads_client',
                'story_slot_id' => 'moderation.settings_story_slot',
                'mobile_story_slot_id' => 'monetization.mobile',
                'ads_txt_enabled' => 'monetization.publisher',
            ];
            $differences = array_keys(array_diff_assoc($values, $conflict->only(array_keys($values))));
            foreach (['home', 'topic'] as $surface) {
                $labels[$surface.'_slot_enabled'] = 'placements.'.$surface;
                $labels[$surface.'_slot_id'] = 'placements.'.$surface;
                $labels['mobile_'.$surface.'_slot_id'] = 'monetization.mobile';
            }

            return $this->privateView('moderation.site-settings', [
                'settings' => $conflict,
                'differentFields' => array_map(fn ($key) => __($labels[$key]), $differences),
            ])->setStatusCode(409);
        }

        return redirect()->route('moderation.settings', ['locale' => $locale])->with('status', __('moderation.settings_saved'));
    }

    public function reviewAdSuitability(Request $request, string $locale, int $confessionId, ExternalTags $tags): Response
    {
        $data = $request->validate([
            'expected_decision' => ['sometimes', 'in:pending,approved,rejected'],
            'eligible' => ['required', 'in:0,1'],
            'expected_visibility_version' => ['required', 'integer', 'min:1'],
        ]);
        DB::transaction(function () use ($request, $confessionId, $data, $tags): void {
            $confession = Confession::query()->public()->whereKey($confessionId)->lockForUpdate()->firstOrFail();
            abort_unless($confession->status === 'public' && $confession->public_revision_id, 409);
            abort_unless($confession->visibility_version === (int) $data['expected_visibility_version'], 409);
            $previous = $tags->decision($confession);
            abort_if(isset($data['expected_decision']) && $data['expected_decision'] !== $previous, 409);
            abort_if($data['eligible'] === '1' && $tags->contentBlock($confession)
                && ! $tags->feedReviewAllowed($confession, SiteIntegrationSetting::current()), 409);
            $confession->ad_rejection_visibility_version = $data['eligible'] === '0' ? $confession->visibility_version : null;
            $confession->ad_review_visibility_version = $data['eligible'] === '1' ? $confession->visibility_version : null;
            $confession->save();
            ModerationAudit::query()->create([
                'actor_user_id' => $request->user()->id,
                'grant_snapshot' => ['role' => 'admin', 'locale' => '*'],
                'target_type' => 'confession', 'target_key' => (string) $confession->id,
                'target_public_id' => $confession->public_id,
                'revision_id' => $confession->public_revision_id,
                'decision' => $data['eligible'] === '1' ? 'ads_eligible' : 'ads_ineligible',
                'reason_code' => 'advertising_review',
                'previous_state' => $previous, 'new_state' => $data['eligible'] === '1' ? 'eligible' : 'ineligible',
                'request_id' => (string) Str::uuid(), 'created_at' => now(),
            ]);
        }, (int) config('database.transaction_retries'));

        return redirect()->route('moderation.show', ['locale' => $locale, 'confessionId' => $confessionId])
            ->with('status', __('moderation.settings_saved'));
    }

    private function privateView(string $view, array $data): Response
    {
        return response()->view($view, $data)
            ->header('Cache-Control', ResponseHeaders::CACHE_PRIVATE_NO_STORE)
            ->header('X-Robots-Tag', ResponseHeaders::ROBOTS_PRIVATE)
            ->header('Referrer-Policy', ResponseHeaders::REFERRER_NO_REFERRER);
    }
}
