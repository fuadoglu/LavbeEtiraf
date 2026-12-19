@extends('layouts.app')

@section('title', __('moderation.settings_title'))

@section('content')
    <x-moderation-shell :title="__('moderation.settings_title')">
        @php
            $tags = app(\App\Support\Analytics\ExternalTags::class);
            $analyticsBlock = $tags->analyticsBlock($settings);
            $adBlock = $tags->settingsBlock($settings);
            $record = $tags->publisherRecord($settings);
        @endphp
        <x-slot:actions>
            <a class="button button-secondary" href="{{ route('moderation.growth', ['locale' => request()->route('locale')]) }}"><x-icon name="search" class="icon-small" />{{ __('growth.title') }}</a>
        </x-slot:actions>
        @isset($differentFields)
            <x-status tone="error">{{ __('growth.conflict') }} {{ implode(' · ', $differentFields) }}</x-status>
        @endisset
        @if(old('_form_errors.expected_lock_version'))<x-status tone="error">{{ __('growth.conflict') }}</x-status>@endif
        @unless($tags->enabled())
            <x-status tone="info">{{ __('moderation.workspace_integrations_pending') }}</x-status>
        @endunless
        <form method="post" action="{{ route('moderation.settings.update', ['locale' => request()->route('locale')]) }}" class="workspace-settings-form">
            @csrf
            <input type="hidden" name="expected_lock_version" value="{{ old('_form_errors.expected_lock_version') ? $settings->lock_version : old('expected_lock_version', $settings->lock_version) }}">
            <div class="moderation-content-column">
                <section class="moderation-panel" aria-labelledby="ga4-heading">
                    <header class="moderation-panel-heading">
                        <h2 id="ga4-heading">{{ __('moderation.settings_ga4') }}</h2>
                        <span @class(['moderation-pill', 'moderation-pill--inactive' => (bool) $analyticsBlock])>{{ __($analyticsBlock ?? 'moderation.workspace_enabled') }}</span>
                    </header>
                    <p class="field-description">{{ __('monetization.ga') }}</p>
                    <x-form-field name="ga4_measurement_id" :label="__('moderation.settings_ga4_id')" :error="$errors->first('ga4_measurement_id')">
                        <input @if(old('_form_errors.ga4_measurement_id') || $errors->has('ga4_measurement_id')) aria-describedby="ga4_measurement_id-description" aria-invalid="true" @endif id="ga4_measurement_id" name="ga4_measurement_id" value="{{ old('ga4_measurement_id', $settings->ga4_measurement_id) }}" pattern="G-[A-Z0-9]{6,20}" dir="ltr" autocomplete="off">
                    </x-form-field>
                    <label class="age-confirmation"><input type="checkbox" name="ga4_enabled" value="1" @checked(session()->hasOldInput('expected_lock_version') ? old('ga4_enabled') : $settings->ga4_enabled)><span>{{ __('moderation.settings_ga4_enabled') }}</span></label>
                </section>
                <section class="moderation-panel" aria-labelledby="publisher-heading">
                    <header class="moderation-panel-heading">
                        <h2 id="publisher-heading">ads.txt</h2>
                        @if($record)
                            <a href="{{ route('ads.txt') }}" target="_blank" rel="noopener noreferrer">/ads.txt</a>
                        @else
                            <span class="moderation-pill moderation-pill--inactive">{{ __('moderation.workspace_disabled') }}</span>
                        @endif
                    </header>
                    <label class="age-confirmation"><input type="checkbox" name="ads_txt_enabled" value="1" @checked(session()->hasOldInput('expected_lock_version') ? old('ads_txt_enabled') : $settings->ads_txt_enabled)><span>{{ __('monetization.publisher') }}</span></label>
                    @if($record)<code dir="ltr" class="field-description">{{ $record }}</code>@endif
                </section>
            </div>
            <section class="moderation-panel" aria-labelledby="ads-heading">
                <header class="moderation-panel-heading">
                    <h2 id="ads-heading">{{ __('moderation.settings_ads') }}</h2>
                    <span @class(['moderation-pill', 'moderation-pill--inactive' => (bool) $adBlock])>{{ __($adBlock ? 'growth.'.$adBlock : 'moderation.workspace_enabled') }}</span>
                </header>
                <p class="field-description">{{ __('monetization.placement') }}</p>
                <x-form-field name="adsense_client_id" :label="__('moderation.settings_ads_client')" :error="$errors->first('adsense_client_id')">
                    <input @if(old('_form_errors.adsense_client_id') || $errors->has('adsense_client_id')) aria-describedby="adsense_client_id-description" aria-invalid="true" @endif id="adsense_client_id" name="adsense_client_id" value="{{ old('adsense_client_id', $settings->adsense_client_id) }}" pattern="ca-pub-[0-9]{16}" dir="ltr" autocomplete="off">
                </x-form-field>
                <x-form-field name="story_slot_id" :label="__('moderation.settings_story_slot')" :error="$errors->first('story_slot_id')">
                    <input @if(old('_form_errors.story_slot_id') || $errors->has('story_slot_id')) aria-describedby="story_slot_id-description" aria-invalid="true" @endif id="story_slot_id" name="story_slot_id" value="{{ old('story_slot_id', $settings->story_slot_id) }}" pattern="[0-9]{6,20}" dir="ltr" inputmode="numeric" autocomplete="off">
                </x-form-field>
                <x-form-field name="mobile_story_slot_id" :label="__('monetization.mobile')">
                    <input @if(old('_form_errors.mobile_story_slot_id') || $errors->has('mobile_story_slot_id')) aria-describedby="mobile_story_slot_id-description" aria-invalid="true" @endif id="mobile_story_slot_id" name="mobile_story_slot_id" value="{{ old('mobile_story_slot_id', $settings->mobile_story_slot_id) }}" inputmode="numeric" pattern="[0-9]{6,20}" dir="ltr" autocomplete="off">
                </x-form-field>
                <label class="age-confirmation"><input type="checkbox" name="ads_enabled" value="1" @checked(session()->hasOldInput('expected_lock_version') ? old('ads_enabled') : $settings->ads_enabled)><span>{{ __('moderation.settings_ads_enabled') }}</span></label>
                <label class="age-confirmation"><input type="checkbox" name="story_slot_enabled" value="1" @checked(session()->hasOldInput('expected_lock_version') ? old('story_slot_enabled') : $settings->story_slot_enabled)><span>{{ __('moderation.settings_slot_enabled') }}</span></label>
                <p class="field-description">{{ __('moderation.settings_ads_gate') }}</p>
            </section>
            @foreach(['home', 'topic'] as $surface)
                @php
                    $enabledName = $surface.'_slot_enabled';
                    $reason = $tags->settingsBlock($settings, $surface);
                @endphp
                <section class="moderation-panel" aria-labelledby="ads-{{ $surface }}">
                    <header class="moderation-panel-heading">
                        <h2 id="ads-{{ $surface }}">{{ __('placements.'.$surface) }}</h2>
                        <span @class(['moderation-pill', 'moderation-pill--inactive' => (bool) $reason])>{{ __($reason ? 'growth.'.$reason : 'moderation.workspace_enabled') }}</span>
                    </header>
                    <p class="field-description">{{ __('placements.position', ['count' => config('external_tags.feed_after')]) }}</p>
                    @foreach([$surface.'_slot_id' => 'placements.slot', 'mobile_'.$surface.'_slot_id' => 'monetization.mobile'] as $field => $label)
                        <x-form-field :name="$field" :label="__($label)">
                            <input id="{{ $field }}" name="{{ $field }}" value="{{ old($field, $settings->{$field}) }}"
                                   @if(old('_form_errors.'.$field) || $errors->has($field)) aria-describedby="{{ $field }}-description" aria-invalid="true" @endif
                                   inputmode="numeric" pattern="[0-9]{6,20}" dir="ltr" autocomplete="off">
                        </x-form-field>
                    @endforeach
                    <label class="age-confirmation"><input type="checkbox" name="{{ $enabledName }}" value="1" @checked(session()->hasOldInput('expected_lock_version') ? old($enabledName) : $settings->{$enabledName})><span>{{ __('placements.activate') }}</span></label>
                </section>
            @endforeach
            <div class="moderation-actions workspace-settings-save"><button class="button button-primary" type="submit">{{ __('moderation.settings_save') }}</button></div>
        </form>
    </x-moderation-shell>
@endsection
