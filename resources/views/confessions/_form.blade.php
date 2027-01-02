        @php($defaultLanguage = $defaultContentLocale ?? $lavbeLocale['code'])
        <form id="write-editor" class="write-form confession-write-form" @if(isset($draftAttempt)) data-draft-attempt="{{ $draftAttempt }}" @endif data-draft-marker="{{ hash_hmac('sha256', $idempotencyKey, config('app.key')) }}" data-confession-draft="{{ \App\Support\Security\DraftScope::key(request()) }}" data-default-content-language="{{ $defaultLanguage }}" method="post" action="{{ $formAction }}">
            @csrf
            <input type="hidden" name="idempotency_key" value="{{ $idempotencyKey }}">

            <x-form-field name="body" :label="__('guest.write_body')" :hint="__('guest.write_body_hint', ['limit' => config('lavbe.limits.confession_body')])" :error="$errors->first('body')">
                <textarea aria-invalid="{{ old('_form_errors.body') || $errors->has('body') ? 'true' : 'false' }}" @if(old('_focus_field') === 'body' || ($errors->has('body') && ! $errors->has('title'))) autofocus @endif id="body" aria-describedby="body-description body-remaining" name="body" rows="8" data-character-count-input data-over="{{ __('notebook.excess') }}" required>{{ old('body') }}</textarea>
                <p class="character-counter"><output id="body-remaining" for="body" data-character-count aria-live="off" data-max="{{ config('lavbe.limits.confession_body') }}">{{ max(0, (int) config('lavbe.limits.confession_body') - mb_strlen((string) old('body'), 'UTF-8')) }}</output> {{ __('guest.characters_remaining') }}</p>
            </x-form-field>

            <x-form-field name="title" :label="__('guest.write_subject')" :error="$errors->first('title')">
                <input @if(old('_form_errors.title') || $errors->has('title')) aria-describedby="title-description" @endif @if(old('_focus_field') === 'title' || $errors->has('title')) autofocus @endif aria-invalid="{{ old('_form_errors.title') || $errors->has('title') ? 'true' : 'false' }}" type="text" id="title" name="title" required data-codepoint-limit="{{ config('lavbe.limits.confession_title') }}" data-over="{{ __('notebook.excess') }}" value="{{ old('title') }}" autocomplete="off">
            </x-form-field>

            <x-content-language-select :languages="$contentLanguages" :default="$defaultLanguage" />

            <x-topic-picker :categories="$categories"
                :category="old('category_key', $initialCategory ?? null)"
                :subtopic="old('subtopic_key', $initialSubtopic ?? null)" />
            @php($topicCatalog = app(\App\Support\Lavbe\Subtopics::class))
            @unless(request()->routeIs('moderation.*'))
                <p class="field-description topic-optional">{{ __('notebook.topic_optional') }}</p>
            @endunless
            <details class="topic-guide">
                <summary>{{ __('guest.topic_guide') }}</summary>
                <ul>
                    @foreach($categories as $category)
                        <li data-topic="{{ $category['key'] }}">
                            <div class="topic-guide-name"><x-icon :name="$category['icon']" class="icon-small" />{{ $category['label'] }}</div>
                            <span>{{ $category['description'] }}</span>
                            <span class="topic-guide-ideas">{{ implode(' · ', $topicCatalog->labels($category['key'], $lavbeLocale['code'])) }}</span>
                        </li>
                    @endforeach
                </ul>
            </details>

            <section class="sharing-options" aria-labelledby="sharing-options-heading">
                <h2 id="sharing-options-heading">{{ __('guest.write_options') }}</h2>
                <x-form-field name="author_display_name" :label="__('guest.author_name_label')" :error="$errors->first('author_display_name')">
                    @php($invalidAuthor = old('_form_errors.author_display_name') || $errors->has('author_display_name'))
                    <input id="author_display_name" name="author_display_name" aria-describedby="author-visibility{{ $invalidAuthor ? ' author_display_name-description' : '' }}" aria-invalid="{{ $invalidAuthor ? 'true' : 'false' }}" data-codepoint-limit="{{ config('lavbe.limits.author_display_name') }}" data-over="{{ __('notebook.excess') }}" value="{{ old('author_display_name') }}" autocomplete="off">
                    <p class="field-description" id="author-visibility">{{ __('guest.author_name_hint') }}</p>
                </x-form-field>
                <x-form-field name="response_expectation" :label="__('guest.write_expectation')">
                    <div class="write-select">
                        <select @if(old('_form_errors.response_expectation') || $errors->has('response_expectation')) aria-describedby="response_expectation-description" @endif aria-invalid="{{ old('_form_errors.response_expectation') || $errors->has('response_expectation') ? 'true' : 'false' }}" id="response_expectation" name="response_expectation">
                            <option value="">—</option>
                            <option value="share" @selected(old('response_expectation') === 'share')>{{ __('guest.write_share') }}</option>
                            <option value="similar" @selected(old('response_expectation') === 'similar')>{{ __('guest.write_similar') }}</option>
                            <option value="advice" @selected(old('response_expectation') === 'advice')>{{ __('guest.write_advice') }}</option>
                        </select>
                        <x-icon name="chevron-down" class="icon-small" />
                    </div>
                </x-form-field>
                <input type="hidden" name="reviews_open" value="0">
                <label class="age-confirmation">
                    <input type="checkbox" name="reviews_open" value="1" @checked(old('reviews_open', true))>
                    <span>{{ __('participation.reviews_open') }}</span>
                </label>
            </section>

            <div class="draft-storage-controls" data-draft-controls data-new-submission="{{ __('guest.draft_retry_new') }}" data-keep="{{ __('notebook.keep_writing') }}" data-exit="{{ __('notebook.leave_unsaved') }}" data-saved="{{ __('notebook.draft_saved') }}" data-failed="{{ __('notebook.draft_failed') }}" data-unavailable="{{ __('guest.write_unavailable') }}" data-sending="{{ __('notebook.sending') }}" data-leave="{{ __('notebook.leave') }}" data-draft-retention-ms="{{ (int) config('pwa.draft_retention_days') * 86400000 }}">
                <div class="draft-storage-actions">
                    <label class="age-confirmation">
                        <input type="checkbox" data-draft-opt-in disabled aria-describedby="draft-storage-unavailable">
                        <span>{{ __('guest.draft_save_label') }}</span>
                    </label>
                    <button class="button button-secondary" type="button" data-draft-clear disabled title="{{ __('guest.draft_clear') }}">{{ __('guest.draft_clear_short') }}</button>
                </div>
                <p data-draft-status role="status" class="field-description" hidden></p>
                <p id="draft-storage-unavailable" class="field-description" data-draft-unavailable>{{ __('notebook.draft_unavailable') }}</p>
                <p id="draft-storage-note" class="field-description" hidden>{{ __('guest.draft_storage_note') }}</p>
                <p class="field-description" data-draft-conflict role="alert" hidden>{{ __('guest.draft_conflict') }}</p>
            </div>

            <div class="age-confirmation">
                <input id="age_confirmed" type="checkbox" name="age_confirmed" value="1" required aria-labelledby="age-confirmation-label" @if(old('_form_errors.age_confirmed') || $errors->has('age_confirmed')) aria-invalid="true" aria-describedby="age-confirmation-error" @endif @if(old('_focus_field') === 'age_confirmed') autofocus @endif @checked(old('age_confirmed'))>
                @php([$beforeRules, $afterRules] = explode(':rules', __('guest.write_age'), 2))
                <span id="age-confirmation-label"><label for="age_confirmed">{{ $beforeRules }}</label><a class="write-rules-link" href="{{ route('legal.page', ['locale' => $lavbeLocale['segment'], 'page' => 'community']) }}" data-dialog-open="community-rules-dialog" aria-haspopup="dialog">{{ __('guest.write_rules') }}</a><label for="age_confirmed">{{ $afterRules }}</label></span>
            </div>
            @if(old('_form_errors.age_confirmed') || $errors->has('age_confirmed'))<p id="age-confirmation-error" class="field-description" role="alert">{{ old('_form_errors.age_confirmed') ?: $errors->first('age_confirmed') }}</p>@endif

            @unless(request()->routeIs('moderation.*'))
            <label class="age-confirmation">
                <input type="checkbox" name="remember_device" value="1" @checked(old('remember_device'))>
                <span>{{ __('guest.write_remember_device') }}</span>
            </label>
            @endunless

            @if($schedule ?? false)
                <x-form-field name="publish_at" :label="__('calendar.time').' (UTC)'" :error="$errors->first('publish_at')" :hint="__('calendar.window', ['days' => config('moderation.calendar.days')])">
                    <input type="datetime-local" name="publish_at" id="publish_at" required value="{{ old('publish_at') }}"
                           min="{{ now()->addMinute()->format('Y-m-d\TH:i') }}" max="{{ now()->addDays(config('moderation.calendar.days'))->format('Y-m-d\TH:i') }}">
                </x-form-field>
            @elseif(request()->routeIs('moderation.confessions.create'))
                <p class="write-review-note">{{ __('moderation.staff_publish_notice') }}</p>
            @endif
            <button class="button button-primary" type="submit">{{ ($schedule ?? false) ? __('calendar.plan') : (request()->routeIs('moderation.confessions.create') ? __('moderation.staff_publish') : __('guest.write_submit')) }}</button>
        </form>

        @push('dialogs')
            <x-dialog id="community-rules-dialog" :title="__('legal.community.title')">
                @include('legal._copy', ['copy' => __('legal.community'), 'inDialog' => true])
            </x-dialog>
        @endpush
