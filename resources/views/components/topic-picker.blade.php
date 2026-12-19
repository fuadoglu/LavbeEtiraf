@props(['categories', 'category' => null, 'subtopic' => null, 'search' => false])
@php
    $parentName = $search ? 'category' : 'category_key';
    $childName = $search ? 'subtopic' : 'subtopic_key';
    $parentId = $search ? 'search-category' : $parentName;
    $childId = $search ? 'search-subtopic' : $childName;
    $parentInvalid = old('_form_errors.'.$parentName) || $errors->has($parentName);
    $childInvalid = old('_form_errors.'.$childName) || $errors->has($childName);
    $topics = app(\App\Support\Lavbe\Subtopics::class);
@endphp
<div @class(['topic-picker', 'search-topic-filter' => $search]) data-topic-picker>
    <x-form-field :name="$parentName" :id="$parentId" :label="$search ? __('lavbe.search_topic_filter') : __('guest.write_topic')">
        <div class="write-select">
            <select id="{{ $parentId }}" name="{{ $parentName }}" data-topic-parent
                    aria-invalid="{{ $parentInvalid ? 'true' : 'false' }}"
                    @if($parentInvalid) aria-describedby="{{ $parentId }}-description" @endif
                    @required(!$search && request()->routeIs('moderation.*'))>
                <option value="">{{ $search ? __('lavbe.all_categories') : '—' }}</option>
                @foreach($categories as $topic)
                    <option value="{{ $topic['key'] }}" @selected($category === $topic['key'])>{{ $topic['label'] }}</option>
                @endforeach
            </select>
            <x-icon name="chevron-down" class="icon-small" />
        </div>
    </x-form-field>
    <x-form-field :name="$childName" :id="$childId" :label="__('topics.label')">
        <div class="write-select">
            <select id="{{ $childId }}" name="{{ $childName }}" data-topic-child
                    data-choose-parent="{{ __('topics.choose_parent') }}"
                    aria-invalid="{{ $childInvalid ? 'true' : 'false' }}"
                    @if($childInvalid) aria-describedby="{{ $childId }}-description" @endif>
                <option value="">{{ $search ? __('topics.all') : __('topics.automatic') }}</option>
                @foreach($categories as $topic)
                    <optgroup label="{{ $topic['label'] }}" data-parent="{{ $topic['key'] }}">
                        @foreach($topics->labels($topic['key'], $lavbeLocale['code']) as $key => $label)
                            <option value="{{ $key }}" @selected($category === $topic['key'] && $subtopic === $key)>{{ $label }}</option>
                        @endforeach
                    </optgroup>
                @endforeach
            </select>
            <x-icon name="chevron-down" class="icon-small" />
        </div>
    </x-form-field>
</div>
