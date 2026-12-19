@php
    use App\Support\Lavbe\BulkConfessionPlan;

    $interface = app()->getLocale();
    $defaultLocale = $allowedLocales->firstWhere('code', $interface) ?? $allowedLocales->first();
    $defaultCategory = 'family';
    $subtopicHeader = implode(',', $subtopicCsvColumns);
    $baseHeader = implode(',', $csvColumns);
    $maxRows = (int) config('moderation.bulk.max_rows');
    $selection = $selection ?? ['languages' => array_filter([$defaultLocale['segment'] ?? null]), 'topics' => [$defaultCategory], 'total' => $maxRows];
    $selectedLanguages = $selection['languages'];
    $selectedTopics = $selection['topics'];
    $count = filter_var($selection['total'], FILTER_VALIDATE_INT);
    $selectedSubtopics = $selection['subtopics'] ?? [];
    $minimum = BulkConfessionPlan::minimum($selectedLanguages, $selectedTopics, $selectedSubtopics);
    $withinLimit = $count !== false && $count >= 1 && $count <= $maxRows;
    $pairRows = $withinLimit ? BulkConfessionPlan::pairs($selectedLanguages, $selectedTopics, $count, $selectedSubtopics) : [];
    $bands = config('moderation.bulk.length_bands');
    $lengthCounts = BulkConfessionPlan::lengthCounts($pairRows === [] ? 0 : $count, $bands);
    $limits = config('lavbe.limits');
    $languageOptions = $allowedLocales->keyBy('segment')->map(fn ($language) => [
        'name' => $language['native'],
        'title' => __('bulk_guide.sample_title', [], $language['code']),
        'body' => __('bulk_guide.sample_body', [], $language['code']),
        'sample' => __('bulk_plan.sample_text', [], $language['code']),
    ])->all();
    $topicOptions = collect($categories)->keyBy('key')->map(fn ($category) => $topicLabels[$category['key']] + [
        'description' => $category['descriptions'][$interface],
        'labels' => $allowedLocales->mapWithKeys(fn ($language) => [$language['segment'] => $category['labels'][$language['code']]])->all(),
        'localized' => $allowedLocales->mapWithKeys(fn ($language) => [$language['segment'] => $catalog->labels($category['key'], $language['code'])])->all(),
    ])->all();
    $messages = [
        'empty' => __('bulk_plan.select_required'),
        'limit' => __('bulk_plan.count_limit', ['limit' => $maxRows]),
        'min' => __('bulk_plan.count_min', ['min' => '{min}']),
        'sample' => __('panel.example', ['count' => '{total}']),
        'automatic' => __('topics.automatic'),
        'instruction' => __('bulk_plan.subtopic_prompt'),
    ];
    $bandNames = array_map(fn ($key) => __('bulk_plan.'.$key), array_keys($bands));
    $bandRanges = array_values($bands);
    $params = ['count' => '{total}', 'header' => '{header}', 'title_limit' => $limits['confession_title'], 'body_limit' => $limits['confession_body']];
    $template = __('bulk_guide.prompt', $params);
    $labelPair = fn ($lang, $topic, $key) => $languageOptions[$lang]['name'].' ('.$lang.') · '.$topicOptions[$topic]['name'].' ('.$topic.')'
        .($key === null ? '' : ' · '.($key === '' ? $messages['automatic'] : $topicOptions[$topic]['localized'][$lang][$key].' ('.$key.')'));
    $bandLabel = fn ($index) => $bandNames[$index].' ('.$bandRanges[$index][0].'–'.$bandRanges[$index][1].')';
    $exampleHeader = $selectedSubtopics ? $subtopicHeader : $baseHeader;
    $prompt = $pairRows === [] ? '' : strtr($template, [
        '{header}' => $exampleHeader,
        '{total}' => (string) $count,
        '{pairs}' => __('bulk_plan.distribution')."\n".implode("\n", array_map(fn ($pair) => $labelPair($pair[0], $pair[1], $pair[3] ?? null).' — '.$pair[2], $pairRows))
            .($selectedSubtopics ? "\n".$messages['instruction'] : ''),
        '{topics}' => implode("\n", array_map(fn ($topic) => $topicOptions[$topic]['name'].' ('.$topic.') — '.$topicOptions[$topic]['description'], $selectedTopics)),
        '{lengths}' => __('bulk_plan.lengths')."\n".implode("\n", array_map(fn ($index) => $bandLabel($index).' — '.$lengthCounts[$index], array_keys($bandRanges))),
    ]);
    $quote = fn (string $value): string => '"'.str_replace('"', '""', $value).'"';
    $example = $exampleHeader;
    foreach ($pairRows as $pair) {
        [$language, $topic, $amount] = $pair;
        $key = $pair[3] ?? '';
        $familySample = $topic === $defaultCategory && $key === '';
        $sampleTitle = $familySample ? $languageOptions[$language]['title'] : ($topicOptions[$topic]['localized'][$language][$key] ?? $topicOptions[$topic]['labels'][$language]);
        $sampleBody = $familySample ? $languageOptions[$language]['body'] : $languageOptions[$language]['sample'];
        for ($number = 1; $number <= $amount; $number++) {
            $suffix = $familySample && $number === 1 ? '' : ' · '.$sampleTitle.' #'.$number;
            $example .= "\n".$language.','.$topic.','.($selectedSubtopics ? $key.',' : '').$quote($sampleTitle).','.$quote($sampleBody.$suffix);
        }
    }
    $planner = [
        'template' => $template, 'header' => $baseHeader, 'subtopicHeader' => $subtopicHeader, 'limit' => $maxRows, 'messages' => $messages,
        'languages' => $languageOptions, 'topics' => $topicOptions, 'family' => $defaultCategory,
        'bands' => $bandRanges, 'bandNames' => $bandNames,
        'distributionTitle' => __('bulk_plan.distribution'), 'lengthTitle' => __('bulk_plan.lengths'),
    ];
@endphp

<fieldset class="workspace-bulk-modes" aria-label="{{ __('moderation.bulk_title') }}">
    <label><input type="radio" name="import_mode" value="planned" @checked(($importMode ?? 'planned') === 'planned')> {{ __('bulk_plan.planned') }}</label>
    <label><input type="radio" name="import_mode" value="direct" @checked(($importMode ?? 'planned') === 'direct')> {{ __('bulk_plan.direct') }}</label>
</fieldset>

<section class="workspace-csv-guide" data-bulk-guide aria-labelledby="bulk-plan-heading">
    <script type="application/json" data-bulk-config>@json($planner)</script>
    <h2 id="bulk-plan-heading">{{ __('bulk_plan.plan') }}</h2>
    <p>{{ __('bulk_guide.prompt_steps') }}</p>
    <div class="workspace-bulk-prompt-options">
        <details class="workspace-bulk-picker">
            <summary>{{ __('bulk_plan.languages') }} <span data-bulk-selected="languages">{{ implode(', ', $selectedLanguages) }}</span></summary>
            <fieldset class="workspace-bulk-choices" aria-label="{{ __('bulk_plan.languages') }}">
                @foreach($languageOptions as $code => $language)
                    <label><input type="checkbox" name="languages[]" value="{{ $code }}" @checked(in_array($code, $selectedLanguages, true))> <span>{{ $language['name'] }} <small>{{ $code }}</small></span></label>
                @endforeach
            </fieldset>
        </details>
        <details class="workspace-bulk-picker">
            <summary>{{ __('bulk_plan.topics') }} <span data-bulk-selected="topics">{{ implode(', ', array_map(fn ($code) => $topicOptions[$code]['name'], $selectedTopics)) }}</span></summary>
            <fieldset class="workspace-bulk-choices" aria-label="{{ __('bulk_plan.topics') }}">
                @foreach($topicOptions as $code => $topic)
                    <label><input type="checkbox" name="topics[]" value="{{ $code }}" @checked(in_array($code, $selectedTopics, true))> <span>{{ $topic['name'] }} <small>{{ $code }}</small></span></label>
                @endforeach
            </fieldset>
        </details>
    </div>
    <section class="workspace-subtopic-plan" aria-labelledby="bulk-subtopic-heading">
        <h3 id="bulk-subtopic-heading">{{ __('bulk_plan.subtopics') }}</h3>
        <p class="field-description">{{ __('bulk_plan.subtopic_help') }}</p>
        <p data-bulk-no-parent @if($selectedTopics) hidden @endif>{{ __('topics.choose_parent') }}</p>
        @foreach($topicOptions as $code => $topic)
            @php($active = in_array($code, $selectedTopics, true))
            <fieldset class="workspace-bulk-choices" data-bulk-parent="{{ $code }}" @disabled(!$active) @if(!$active) hidden @endif>
                <legend>{{ $topic['name'] }}</legend>
                @foreach($topic['children'] as $key => $label)
                    <label>
                        <input type="checkbox" name="subtopics[{{ $code }}][]" value="{{ $key }}" @checked(in_array($key, $selectedSubtopics[$code] ?? [], true))>
                        <span>{{ $label }}</span>
                    </label>
                @endforeach
            </fieldset>
        @endforeach
    </section>
    <div class="workspace-bulk-count">
        <x-form-field name="bulk-total" :label="__('bulk_plan.count')">
            <input type="number" id="bulk-total" name="total" min="1" max="{{ $maxRows }}" step="1" value="{{ $selection['total'] }}" aria-describedby="bulk-limit">
        </x-form-field>
        <div class="moderation-actions" data-bulk-quick hidden>
            @foreach(array_intersect(config('moderation.bulk.quick_counts'), range(1, $maxRows)) as $quickCount)
                <button type="button" class="button button-secondary" data-bulk-count="{{ $quickCount }}">{{ $quickCount }}</button>
            @endforeach
        </div>
    </div>
    <p id="bulk-limit" class="field-description">{{ $messages['limit'] }}</p>
    <p data-bulk-error role="status">{{ $minimum === 0 ? $messages['empty'] : ($withinLimit && $count < $minimum ? __('bulk_plan.count_min', ['min' => $minimum]) : (! $withinLimit ? $messages['limit'] : '')) }}</p>
    <button class="button button-secondary" type="submit" name="intent" value="plan" formnovalidate data-bulk-refresh>{{ __('bulk_plan.refresh') }}</button>

    <div class="workspace-bulk-output" data-bulk-output @if($pairRows === []) hidden @endif>
        <div class="workspace-bulk-matrices">
            @include('moderation._bulk-pair-table', ['pairRows' => $pairRows, 'verified' => false])
            <table class="workspace-bulk-table">
                <caption>{{ __('bulk_plan.lengths') }}</caption>
                <tbody data-bulk-lengths>
                    @foreach($lengthCounts as $index => $amount)
                        <tr><th scope="row">{{ $bandLabel($index) }}</th><td>{{ $amount }}</td></tr>
                    @endforeach
                </tbody>
            </table>
        </div>
        <details class="workspace-inline-details">
            <summary>{{ __('bulk_guide.prompt_title') }}</summary>
            <textarea class="workspace-bulk-prompt" aria-label="{{ __('bulk_guide.prompt_title') }}" data-bulk-prompt readonly rows="10">{{ $prompt }}</textarea>
        </details>
        <div class="moderation-actions" data-bulk-copy-tools hidden>
            <button class="button button-secondary" type="button" data-bulk-copy="prompt">{{ __('bulk_guide.copy') }}</button>
            <button class="button button-secondary" type="button" data-bulk-copy="example">{{ __('bulk_plan.copy_csv') }}</button>
            <span class="field-description" role="status" data-bulk-copy-status data-copied="{{ __('bulk_guide.copied') }}" data-manual="{{ __('bulk_guide.copy_manually') }}"></span>
        </div>
        <details class="workspace-inline-details">
            <summary>{{ __('bulk_guide.example') }}</summary>
            <p data-bulk-sample-note>{{ __('panel.example', ['count' => $count]) }}</p>
            <pre class="workspace-csv-example" tabindex="0" data-csv-example><code>{{ $example }}</code></pre>
        </details>
    </div>
</section>

<details class="workspace-inline-details">
    <summary>{{ __('bulk_guide.guide') }}</summary>
    <div class="workspace-csv-guide">
        <p>{{ __('bulk_guide.format') }}</p>
        <dl class="workspace-csv-fields">
            @foreach([...$subtopicCsvColumns, $authorColumn] as $column)
                <dt><code>{{ $column }}</code></dt>
                <dd>{{ __('bulk_guide.fields.'.$column, [
                    'title_limit' => $limits['confession_title'], 'body_limit' => $limits['confession_body'],
                    'author_limit' => $limits['author_display_name'], 'author_header' => $baseHeader.','.$authorColumn,
                ]) }}</dd>
            @endforeach
        </dl>
        <p><strong>{{ __('bulk_plan.languages') }}</strong> · <code>{{ implode(', ', array_keys($languageOptions)) }}</code></p>
        <p><code>{{ $baseHeader }}</code><br><code>{{ $subtopicHeader }}</code></p>
        <h3>{{ __('bulk_plan.topics') }} · {{ __('bulk_plan.subtopics') }}</h3>
        @foreach($topicOptions as $code => $topic)
            <details class="workspace-bulk-picker">
                <summary>{{ $topic['name'] }} <span>{{ $code }}</span></summary>
                <dl class="workspace-topic-codes">
                    @foreach($topic['children'] as $key => $label)
                        <dt>{{ $label }}</dt><dd><code>{{ $key }}</code></dd>
                    @endforeach
                </dl>
            </details>
        @endforeach
    </div>
</details>
