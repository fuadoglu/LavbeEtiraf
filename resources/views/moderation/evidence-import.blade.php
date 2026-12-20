@php
    $uploadLocale = ['locale' => request()->route('locale')];
    $previewToken = session('evidence_preview');
    $previewRows = is_string($previewToken) ? app(\App\Support\Search\EvidenceImport::class)->review(request(), $previewToken) : null;
    $uploadError = session('evidence_error') ?: ($previewToken && ! $previewRows ? __('evidence.import_expired') : null);
@endphp
<details id="evidence-import" @if($uploadError || $previewRows || session('evidence_success')) open @endif>
    <summary>{{ __('evidence.import_title') }}</summary>
    @if($uploadError)
        <p class="field-description" role="alert">{{ $uploadError }}</p>
    @endif
    @if(session('evidence_success'))
        <p class="field-description" role="status">{{ session('evidence_success') }}</p>
    @endif
    @if($previewRows)
        <h3>{{ __('evidence.import_preview') }}</h3>
        <p role="status">{{ __('evidence.import_count', ['rows' => count($previewRows)]) }}</p>
        @foreach($previewRows as $observation)
            <article class="growth-country">
                <header>
                    <strong>{{ __('evidence.'.$observation['engine']) }} · {{ __('evidence.'.$observation['signal']) }}</strong>
                    <span>{{ $observation['locale'] }}</span>
                    @if($observation['value'] !== null)
                        <span>{{ __('evidence.value') }} · {{ $observation['value'] }}</span>
                    @endif
                </header>
                <p class="field-description"><bdi dir="ltr">{{ $observation['url'] }}</bdi></p>
                <time datetime="{{ $observation['at'] }}">{{ $observation['at'] }}</time>
            </article>
        @endforeach
        <form class="write-form" method="post" action="{{ route('moderation.growth.evidence.confirm', $uploadLocale) }}">
            @csrf
            <input type="hidden" name="evidence_preview" value="{{ $previewToken }}" autocomplete="off">
            <label class="age-confirmation">
                <input type="checkbox" name="evidence_verified" value="1" required>
                <span>{{ __('evidence.import_attest') }}</span>
            </label>
            <button type="submit" class="button button-primary">{{ __('evidence.import_confirm') }}</button>
        </form>
    @endif
    <p id="evidence-hint" class="field-description">{{ __('evidence.import_hint', ['rows' => config('seo.evidence.import_rows'), 'kb' => intdiv(config('seo.evidence.import_bytes'), 1024)]) }}</p>
    <p class="field-description"><code dir="ltr">{{ implode(',', \App\Support\Search\EvidenceImport::COLUMNS) }}</code></p>
    <ul class="field-description">
        <li>{{ __('evidence.engine') }} · <bdi dir="ltr">{{ implode(', ', \App\Support\Search\EvidenceStore::ENGINES) }}</bdi></li>
        <li>{{ __('evidence.locale') }} · <bdi dir="ltr">{{ implode(', ', array_column(app(\App\Support\Lavbe\LocaleRegistry::class)->all(), 'code')) }}</bdi></li>
        <li>{{ __('evidence.signal') }} · <bdi dir="ltr">{{ implode(', ', \App\Support\Search\EvidenceStore::SIGNALS) }}</bdi></li>
        <li>{{ __('evidence.observed_at') }} · <code dir="ltr">YYYY-MM-DDThh:mm:ssZ</code></li>
        <li>{{ __('evidence.value') }} · <code dir="ltr">observed, clicks ≥ 1</code></li>
    </ul>
    <form class="workspace-toolbar" method="post" action="{{ route('moderation.growth.evidence.preview', $uploadLocale) }}" enctype="multipart/form-data">
        @csrf
        <x-form-field name="evidence_file" :label="__('evidence.import_file')">
            <input type="file" id="evidence_file" name="evidence_file" accept=".csv,text/csv" aria-describedby="evidence-hint" required>
        </x-form-field>
        <button type="submit" class="button button-secondary">{{ __('evidence.import_preview') }}</button>
    </form>
</details>
