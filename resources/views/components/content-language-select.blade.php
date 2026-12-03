@props(['languages', 'default', 'forApproval' => false])

<x-form-field name="content_locale" :label="__($forApproval ? 'guest.content_language_correction' : 'guest.content_language')" :hint="$forApproval ? null : __('guest.content_language_hint')">
    <div class="write-select">
        <select id="content_locale" name="content_locale"
            @if(!$forApproval || $errors->has('content_locale')) aria-describedby="content_locale-description" @endif
            aria-invalid="{{ $errors->has('content_locale') ? 'true' : 'false' }}"
            @if(old('_focus_field') === 'content_locale') autofocus @endif
            @required(!$forApproval)>
            @foreach($languages as $language)
                @php($value = $forApproval && $language['code'] === $default ? '' : $language['code'])
                <option value="{{ $value }}" lang="{{ $language['code'] }}" @selected(old('content_locale', $forApproval ? '' : $default) === $value)>{{ $language['native'] }}</option>
            @endforeach
        </select>
        <x-icon name="chevron-down" class="icon-small" />
    </div>
</x-form-field>
