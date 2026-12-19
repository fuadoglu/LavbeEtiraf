@if($allowed->count() > 1)
    <x-form-field name="language" :label="__('moderation.target_language')">
        <select id="language" name="language">
            <option value="">{{ __('moderation.all_languages') }}</option>
            @foreach($allowed as $language)
                <option value="{{ $language }}" @selected($selected === $language)>{{ $languageNames[$language] ?? $language }}</option>
            @endforeach
        </select>
    </x-form-field>
@endif
