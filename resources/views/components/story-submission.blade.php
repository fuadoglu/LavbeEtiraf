@props(['origin', 'policyLocale' => null])
@php
    $label = match ($origin) {
        'guest' => __('automation.submission_guest'),
        'staff' => __('automation.submission_staff'),
        'ai' => __('automation.submission_ai'),
        default => __('automation.submission_unknown'),
    };
@endphp
@if($policyLocale)
    <span data-nosnippet>
        <a class="story-submission" href="{{ route('publisher.page', ['locale' => $policyLocale, 'publisher' => 'editorial-policy']) }}"
           aria-label="{{ $label }} · {{ __('publisher.editorial.title') }}">{{ $label }}</a>
    </span>
@else
    <span class="story-submission" data-nosnippet>{{ $label }}</span>
@endif
