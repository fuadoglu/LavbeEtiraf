@props(['topics', 'category' => null, 'subtopic' => null, 'allowNone' => false])
@php($catalogue = app(\App\Support\Lavbe\Subtopics::class))
@foreach($topics as $parent => $name)
    <optgroup label="{{ $name }}" data-parent="{{ $parent }}">
        @if($allowNone)
            <option value="none" @selected($category === $parent && $subtopic === 'none')>{{ __('topic_tools.none') }}</option>
        @endif
        @foreach($catalogue->labels($parent, $lavbeLocale['code']) as $key => $label)
            <option value="{{ $key }}" @selected($category === $parent && $subtopic === $key)>{{ $label }}</option>
        @endforeach
    </optgroup>
@endforeach
