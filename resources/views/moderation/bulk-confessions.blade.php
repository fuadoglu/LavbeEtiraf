@extends('layouts.app')
@section('title', __('moderation.bulk_title'))

@section('content')
    <x-moderation-shell :title="__('moderation.bulk_title')">
        @if(isset($errorsList))
            <x-status tone="danger">
                <ul>@foreach($errorsList as $problem)<li>{{ $problem }}</li>@endforeach</ul>
            </x-status>
        @endif
        @if(isset($published))
            <x-status tone="success">{{ __('moderation.bulk_published', ['count' => $count]) }}</x-status>
            <ul class="workspace-published-links">
                @foreach($published as $item)
                    <li><a href="{{ route('confessions.public', ['locale' => app(\App\Support\Lavbe\LocaleRegistry::class)->urlSegment($item->locale), 'publicId' => $item->public_id]) }}">{{ $item->title }}</a></li>
                @endforeach
            </ul>
            <a class="button button-secondary" href="{{ route('moderation.bulk.create', ['locale' => request()->route('locale')]) }}">{{ __('moderation.bulk_title') }}</a>
        @elseif(isset($rows))
            <div class="workspace-results">
                <h2>{{ __('moderation.bulk_preview') }}</h2>
                <span>{{ __('moderation.workspace_results', ['count' => count($rows)]) }}</span>
            </div>
            <div class="moderation-list">
                @foreach($rows as $row)
                    <article class="moderation-card">
                        <p>{{ $row['locale'] }} · {{ collect($categories)->firstWhere('key', $row['category_key'])['labels'][app()->getLocale()] }}</p>
                        <h2>{{ $row['title'] }}</h2>
                        @if($row['author_display_name'])<p>{{ $row['author_display_name'] }}</p>@endif
                        <div class="confession-body">{!! nl2br(e($row['body'])) !!}</div>
                    </article>
                @endforeach
            </div>
            <form class="moderation-decision-form" method="post" action="{{ route('moderation.bulk.publish', ['locale' => request()->route('locale')]) }}">
                @csrf
                <input type="hidden" name="preview" value="{{ $token }}">
                <div class="moderation-actions moderation-decision-actions">
                    <button class="button button-primary" type="submit">{{ __('moderation.bulk_publish', ['count' => count($rows)]) }}</button>
                    <button class="button button-secondary" type="submit" name="intent" value="edit">{{ __('moderation.bulk_paste') }}</button>
                </div>
            </form>
        @else
            <section class="moderation-panel workspace-bulk-entry">
                <p>{{ __('moderation.bulk_intro', ['limit' => config('moderation.bulk.max_rows')]) }}</p>
                <details class="workspace-inline-details">
                    <summary>{{ __('moderation.bulk_file') }}</summary>
                    <div class="workspace-csv-guide">
                        <code>locale,category,title,body</code>
                        <p>{{ __('moderation.bulk_optional_author') }}</p>
                        <p>{{ __('moderation.target_language') }} · {{ implode(', ', $allowed) }}</p>
                        <p>{{ __('moderation.topic') }} · {{ implode(', ', array_column($categories, 'key')) }}</p>
                    </div>
                </details>
                <form class="moderation-decision-form" method="post" enctype="multipart/form-data" action="{{ route('moderation.bulk.preview', ['locale' => request()->route('locale')]) }}">
                    @csrf
                    <x-form-field name="csv" :label="__('moderation.bulk_paste')"><textarea id="csv" name="csv" rows="9" spellcheck="false">{{ $csv ?? '' }}</textarea></x-form-field>
                    <x-form-field name="csv_file" :label="__('moderation.bulk_file')"><input id="csv_file" name="csv_file" type="file" accept=".csv,text/csv,text/plain"></x-form-field>
                    <label class="age-confirmation"><input type="checkbox" name="age_confirmed" value="1" required><span>{{ __('moderation.bulk_attest') }} <a class="write-rules-link" href="{{ route('legal.page', ['locale' => request()->route('locale'), 'page' => 'community']) }}">{{ __('guest.write_rules') }}</a></span></label>
                    <button class="button button-primary" type="submit">{{ __('moderation.bulk_preview') }}</button>
                </form>
            </section>
        @endif
    </x-moderation-shell>
@endsection
