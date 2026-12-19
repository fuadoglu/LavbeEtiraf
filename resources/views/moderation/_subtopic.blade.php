@php
    $catalogue = app(\App\Support\Lavbe\Subtopics::class);
    $assignment = $catalogue->assignment($confession);
    $original = $revision->subtopic_key;
    $auto = $original ?? ($assignment['selection'] === 'auto' ? $assignment['key'] : null);
@endphp
<section class="moderation-panel">
    @if(session('topic_updated'))<x-status tone="success">{{ __('topic_tools.saved') }}</x-status>@endif
    <form method="post" action="{{ route('moderation.subtopic', ['locale' => request()->route('locale'), 'confessionId' => $confession->id, 'back' => $back]) }}" class="moderation-decision-form">
        @csrf
        <input type="hidden" name="revision_id" value="{{ $revision->id }}">
        <input type="hidden" name="previous" value="{{ $assignment['token'] }}">
        <x-form-field name="selection" :label="__('topic_tools.label')">
            <select id="selection" name="selection" required>
                <option value="auto" @selected($assignment['selection'] === 'auto')>{{ __($original ? 'topics.author_choice' : 'topic_tools.auto') }}@if($auto) · {{ $catalogue->label($confession->category_key, $auto, app()->getLocale()) }}@endif</option>
                <option value="none" @selected($assignment['selection'] === 'none')>{{ __('topic_tools.none') }}</option>
                @foreach($catalogue->keys($confession->category_key) as $key)
                    <option value="{{ $key }}" @selected($assignment['selection'] === $key)>{{ $catalogue->label($confession->category_key, $key, app()->getLocale()) }}</option>
                @endforeach
            </select>
        </x-form-field>
        <button type="submit" class="button button-secondary">{{ __('topic_tools.save') }}</button>
    </form>
</section>
