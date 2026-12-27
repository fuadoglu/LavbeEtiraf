@props(['id', 'locale', 'value' => null, 'error' => null, 'authorResponse' => false])
<x-form-field :label="__($authorResponse ? 'participation.author_response' : 'participation.comment_label')" name="body" :id="$id" :error="$error">
    <textarea id="{{ $id }}" name="body" data-codepoint-limit="{{ config($authorResponse ? 'lavbe.limits.response_body' : 'lavbe.limits.comment_body') }}"
              data-over="{{ __('notebook.excess') }}" aria-invalid="{{ $error ? 'true' : 'false' }}"
              aria-describedby="{{ $error ? $id.'-description ' : '' }}{{ $id }}-age" @if($error) autofocus @endif required>{{ $value }}</textarea>
</x-form-field>
<div class="comment-age-notice" data-nosnippet>
    <p id="{{ $id }}-age">{{ __('participation.comment_age_notice') }}</p>
    <div class="comment-age-links">
        <a href="{{ route('legal.page', ['locale' => $locale, 'page' => 'terms']) }}" target="_blank" rel="noopener noreferrer">{{ __('legal.terms.title') }}</a>
        <a href="{{ route('legal.page', ['locale' => $locale, 'page' => 'community']) }}" target="_blank" rel="noopener noreferrer">{{ __('legal.community.title') }}</a>
    </div>
</div>
