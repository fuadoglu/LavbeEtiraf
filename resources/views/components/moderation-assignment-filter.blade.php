@props(['value'])
<x-form-field name="assignment" :label="__('moderation.assignment')">
    <select id="assignment" name="assignment">
        @foreach(['all', 'mine', 'unassigned'] as $filter)
            <option value="{{ $filter }}" @selected($value === $filter)>{{ __('moderation.assignment_'.$filter) }}</option>
        @endforeach
    </select>
</x-form-field>
