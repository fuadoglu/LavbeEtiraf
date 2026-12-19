@extends('layouts.app')
@section('title', __('moderation.bulk_title'))

@if(! isset($published) && ! isset($rows))
    @push('head')
        @vite('resources/js/bulk-plan.js')
    @endpush
@endif

@section('content')
    @php
        $catalog = app(\App\Support\Lavbe\Subtopics::class);
        $topicLabels = collect($categories)->keyBy('key')->map(fn ($category) => [
            'name' => $category['labels'][app()->getLocale()],
            'children' => $catalog->labels($category['key'], app()->getLocale()),
        ])->all();
    @endphp
    <x-moderation-shell :title="__('moderation.bulk_title')">
        @if(isset($errorsList))
            <x-status tone="error">
                <ul>@foreach($errorsList as $problem)<li>{{ $problem }}</li>@endforeach</ul>
            </x-status>
        @endif
        @if(isset($published))
            <x-status tone="success">{{ __('moderation.bulk_published', ['count' => $count]) }}</x-status>
            @if($skipped)<p>{{ __('staffflow.skipped', ['count' => $skipped]) }}</p>@endif
            <ul class="workspace-published-links">
                @foreach($published as $item)
                    <li><a href="{{ route('confessions.public', ['locale' => app(\App\Support\Lavbe\LocaleRegistry::class)->urlSegment($item->locale), 'publicId' => $item->public_id]) }}">{{ $item->title }}</a></li>
                @endforeach
            </ul>
            <a class="button button-secondary" href="{{ route('moderation.bulk.create', ['locale' => request()->route('locale')]) }}">{{ __('moderation.bulk_title') }}</a>
        @elseif(isset($rows))
            <div class="workspace-results">
                <h2>{{ __('moderation.bulk_preview') }}</h2>
                @if($exampleBatch)
                    <span>{{ __('panel.example', ['count' => count($exampleRows)]) }}</span>
                @else
                    <span>{{ __('moderation.bulk_publish', ['count' => count($rows) - count($duplicates)]) }}</span>
                @endif
            </div>
            @if(! empty($pairs))
                <section class="workspace-csv-guide">
                    @include('moderation._bulk-pair-table', [
                        'pairRows' => $pairs,
                        'verified' => true,
                        'languageOptions' => $allowedLocales->mapWithKeys(fn ($language) => [$language['segment'] => ['name' => $language['native']]])->all(),
                        'topicOptions' => $topicLabels,
                    ])
                </section>
            @endif
            <div class="moderation-list">
                @foreach($rows as $index => $row)
                    <article class="moderation-card">
                        <p>{{ $row['locale'] }} · {{ $topicLabels[$row['category_key']]['name'] }} · {{ $topicLabels[$row['category_key']]['children'][$row['subtopic_key'] ?? ''] ?? __('topics.automatic') }}</p>
                        @if(isset($duplicates[$index]))<strong class="moderation-pill">{{ __('staffflow.duplicate') }}</strong>@endif
                        @if(isset($exampleRows[$index]) && count($exampleRows) < count($rows))
                            <strong class="moderation-pill">{{ __('bulk_guide.example') }}</strong>
                        @endif
                        <h2>{{ $row['title'] }}</h2>
                        @if($row['author_display_name'])<p>{{ $row['author_display_name'] }}</p>@endif
                        <div class="confession-body">{!! nl2br(e($row['body'])) !!}</div>
                    </article>
                @endforeach
            </div>
            <form class="moderation-decision-form" method="post" action="{{ route('moderation.bulk.publish', ['locale' => request()->route('locale')]) }}">
                @csrf
                <input type="hidden" name="preview" value="{{ $token }}">
                @if($duplicates && !$exampleBatch)
                    <p>{{ __('staffflow.skipped', ['count' => count($duplicates)]) }}</p>
                    @if($allowReprint)
                        <details class="workspace-inline-details">
                            <summary>{{ __('staffflow.reprint') }}</summary>
                            <x-form-field name="reprint_reason" :label="__('staffflow.reprint_reason')">
                                <select id="reprint_reason" name="reprint_reason">
                                    <option value="">—</option>
                                    <option value="authorized_reissue">{{ __('staffflow.authorized_reissue') }}</option>
                                    <option value="topic_edition">{{ __('staffflow.topic_edition') }}</option>
                                </select>
                            </x-form-field>
                            <label class="age-confirmation"><input type="checkbox" name="confirm_reprint" value="1"><span>{{ __('staffflow.confirm_reprint', ['count' => count(array_filter($duplicates))]) }}</span></label>
                        </details>
                    @endif
                @endif
                <div class="moderation-actions moderation-decision-actions">
                    @unless($exampleBatch)<button class="button button-primary" type="submit">{{ $duplicates ? __('staffflow.apply') : __('moderation.bulk_publish', ['count' => count($rows)]) }}</button>@endunless
                    <button class="button button-secondary" type="submit" name="intent" value="edit">{{ __('panel.edit') }}</button>
                </div>
            </form>
        @else
            @if($records)
                <details class="moderation-panel" open>
                    <summary>{{ __('panel.edit') }} · {{ count($records) }}</summary>
                    <form method="post" class="moderation-decision-form" action="{{ route('moderation.bulk.preview', ['locale' => request()->route('locale')]) }}">
                        @csrf
                        <input type="hidden" name="header" value="{{ $header }}">
                        <input type="hidden" name="import_mode" value="{{ $importMode }}">
                        @if($selection)
                            @foreach(['languages', 'topics'] as $key)
                                @foreach($selection[$key] as $entry)
                                    <input type="hidden" name="{{ $key }}[]" value="{{ $entry }}">
                                @endforeach
                            @endforeach
                            @foreach($selection['subtopics'] ?? [] as $category => $keys)
                                @foreach($keys as $key)
                                    <input type="hidden" name="subtopics[{{ $category }}][]" value="{{ $key }}">
                                @endforeach
                            @endforeach
                            <input type="hidden" name="total" value="{{ $selection['total'] }}">
                            <p class="field-description">{{ __('panel.review') }}</p>
                        @endif
                        <code>{{ $header }}</code>
                        @foreach($records as $index => $record)
                            <x-form-field :label="__('moderation.bulk_paste').' #'.($index + 1)" :name="'records['.$index.']'" :id="'record-'.$index">
                                <textarea name="records[{{ $index }}]" rows="3" id="record-{{ $index }}">{{ $record }}</textarea>
                                <label class="age-confirmation"><input type="checkbox" name="skip[]" value="{{ $index }}"> {{ __('panel.skip') }}</label>
                            </x-form-field>
                        @endforeach
                        <label class="age-confirmation"><input type="checkbox" name="age_confirmed" value="1" required><span>{{ __('moderation.bulk_attest') }}</span></label>
                        <button class="button button-primary" type="submit">{{ __('moderation.bulk_preview') }}</button>
                    </form>
                </details>
            @endif
            <section class="moderation-panel workspace-bulk-entry">
                <p>{{ __('moderation.bulk_intro', ['limit' => config('moderation.bulk.max_rows')]) }}</p>
                <form class="moderation-decision-form" method="post" enctype="multipart/form-data" action="{{ route('moderation.bulk.preview', ['locale' => request()->route('locale')]) }}">
                    @csrf
                    @include('moderation._bulk-guide')
                    <x-form-field name="csv" :label="__('moderation.bulk_paste')"><textarea id="csv" name="csv" rows="9" spellcheck="false">{{ $csv ?? '' }}</textarea></x-form-field>
                    <x-form-field name="csv_file" :label="__('moderation.bulk_file')"><input id="csv_file" name="csv_file" type="file" accept=".csv,text/csv,text/plain"></x-form-field>
                    <label class="age-confirmation"><input type="checkbox" name="age_confirmed" value="1" required><span>{{ __('moderation.bulk_attest') }} <a class="write-rules-link" href="{{ route('legal.page', ['locale' => request()->route('locale'), 'page' => 'community']) }}">{{ __('guest.write_rules') }}</a></span></label>
                    <button class="button button-primary" type="submit" data-bulk-preview>{{ __('moderation.bulk_preview') }}</button>
                </form>
            </section>
        @endif
    </x-moderation-shell>
@endsection
