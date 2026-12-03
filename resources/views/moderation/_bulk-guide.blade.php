@php
    $interface = app()->getLocale();
    $exampleLocale = $allowedLocales->firstWhere('code', $interface) ?? $allowedLocales->first();
    $exampleTopic = collect($categories)->firstWhere('key', 'family');
    $header = implode(',', $csvColumns);
    $authorHeader = $header.','.$authorColumn;
    $rowCount = (int) config('moderation.bulk.max_rows');
    $limits = config('lavbe.limits');
    $promptTemplate = __('bulk_guide.prompt', [
        'count' => $rowCount, 'header' => $header, 'title_limit' => $limits['confession_title'], 'body_limit' => $limits['confession_body'],
    ]);
@endphp

<details class="workspace-inline-details">
    <summary>{{ __('bulk_guide.guide') }}</summary>
    <div class="workspace-csv-guide" data-bulk-guide>
        <h2>{{ __('bulk_guide.example') }}</h2>
        @if($exampleLocale)
            @php
                $quote = fn (string $value): string => '"'.str_replace('"', '""', $value).'"';
                $sample = $exampleLocale['segment'].','.$exampleTopic['key'].','
                    .$quote(__('bulk_guide.sample_title', [], $exampleLocale['code'])).','
                    .$quote(__('bulk_guide.sample_body', [], $exampleLocale['code']));
            @endphp
            <pre class="workspace-csv-example" data-csv-example><code>{{ $header }}{{ "\n" }}{{ $sample }}</code></pre>
        @endif
        <p>{{ __('bulk_guide.format') }}</p>

        <dl class="workspace-csv-fields">
            @foreach([...$csvColumns, $authorColumn] as $column)
                <dt><code>{{ $column }}</code></dt>
                <dd>{{ __('bulk_guide.fields.'.$column, [
                    'title_limit' => $limits['confession_title'], 'body_limit' => $limits['confession_body'],
                    'author_limit' => $limits['author_display_name'], 'author_header' => $authorHeader,
                ]) }}</dd>
            @endforeach
        </dl>

        @if($exampleLocale)
            <h2>{{ __('bulk_guide.prompt_title') }}</h2>
            <p>{{ __('bulk_guide.prompt_steps') }}</p>
            <div class="workspace-bulk-prompt-options" data-bulk-options hidden>
                <x-form-field :label="__('moderation.target_language')" name="bulk-prompt-locale">
                    <select id="bulk-prompt-locale" data-bulk-locale>
                        @foreach($allowedLocales as $language)
                            <option value="{{ $language['segment'] }}" data-language="{{ $language['native'] }}" @selected($language['code'] === $exampleLocale['code'])>{{ $language['segment'] }} · {{ $language['native'] }}</option>
                        @endforeach
                    </select>
                </x-form-field>
                <x-form-field :label="__('moderation.topic')" name="bulk-prompt-category">
                    <select id="bulk-prompt-category" data-bulk-category aria-describedby="bulk-prompt-topic-description">
                        @foreach($categories as $category)
                            <option value="{{ $category['key'] }}" data-label="{{ $category['labels'][$interface] }}" data-description="{{ $category['descriptions'][$interface] }}" @selected($category['key'] === $exampleTopic['key'])>{{ $category['key'] }} · {{ $category['labels'][$interface] }}</option>
                        @endforeach
                    </select>
                </x-form-field>
                <p id="bulk-prompt-topic-description" class="field-description" data-bulk-topic-description>{{ $exampleTopic['descriptions'][$interface] }}</p>
            </div>
            <template data-bulk-prompt-template>{{ $promptTemplate }}</template>
            <textarea class="workspace-bulk-prompt" aria-label="{{ __('bulk_guide.prompt_title') }}" data-bulk-prompt readonly rows="11">{{ strtr($promptTemplate, [
                '{locale}' => $exampleLocale['segment'], '{language}' => $exampleLocale['native'],
                '{category}' => $exampleTopic['key'], '{topic}' => $exampleTopic['labels'][$interface], '{description}' => $exampleTopic['descriptions'][$interface],
            ]) }}</textarea>
            <div class="moderation-actions">
                <button class="button button-secondary" type="button" data-bulk-copy data-copied="{{ __('bulk_guide.copied') }}" data-manual="{{ __('bulk_guide.copy_manually') }}" hidden>{{ __('bulk_guide.copy') }}</button>
                <span class="field-description" role="status" data-bulk-copy-status></span>
            </div>
        @endif
    </div>
</details>
