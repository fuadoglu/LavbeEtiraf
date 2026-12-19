@props(['filter'])
<x-form-field name="assignment" :label="__('moderation.assignment')">
    <select id="assignment" name="assignment">
        @foreach($filter->options as $value => $label)
            <option value="{{ $value }}" @selected($value === $filter->value)>{{ $label }}</option>
        @endforeach
    </select>
</x-form-field>
