@extends('layouts.app')

@section('title', __('moderation.queue_title'))

@section('content')
    @php
        $locale = request()->route('locale');
        $writerLocale = $isAdmin || $allowed->containsStrict(app()->getLocale())
            ? $locale
            : (app(\App\Support\Lavbe\LocaleRegistry::class)->resolveTag((string) $allowed->first())['segment'] ?? $locale);
        $measures = [
            ['review', 'state_review', 'book-open', 'moderation.queue', ['state' => 'review']],
            ['urgent', 'workspace_urgent', 'triangle-alert', 'moderation.reports', ['priority' => 'urgent']],
            ['reports', 'reports_queue', 'message-circle', 'moderation.reports', []],
            ['appeals', 'appeals_queue', 'route', 'moderation.appeals', []],
        ];
        $states = ['review' => 'state_review', 'public' => 'state_public', 'hidden' => 'state_hidden', 'withdrawn' => 'state_withdrawn', 'closed' => 'state_closed']
            + ($isAdmin ? ['ads' => 'ads_review_required'] : []);
    @endphp
    <x-moderation-shell :title="__('moderation.queue_title')">
        <x-slot:actions>
            <a class="button button-secondary" href="{{ route('moderation.bulk.create', ['locale' => $locale]) }}"><x-icon name="layers" class="icon-small" />{{ __('moderation.bulk_action') }}</a>
            <a class="button button-primary" href="{{ route('moderation.confessions.create', ['locale' => $writerLocale]) }}"><x-icon name="pen-line" class="icon-small" />{{ __('navigation.write') }}</a>
        </x-slot:actions>

        <nav class="workspace-metrics" aria-label="{{ __('moderation.workspace_review') }}">
            @foreach($measures as [$key, $label, $icon, $route, $params])
                <a href="{{ route($route, ['locale' => $locale] + $params) }}" @class(['workspace-metric', 'workspace-metric--urgent' => $key === 'urgent' && $counts[$key] > 0])>
                    <span class="workspace-metric-icon"><x-icon :name="$icon" /></span>
                    <strong>{{ $counts[$key] }}</strong>
                    <span class="workspace-metric-label">{{ __('moderation.'.$label) }}</span>
                </a>
            @endforeach
        </nav>

        <details class="workspace-queue-filters" data-workspace-filters @if(request()->routeIs('moderation.queue.search')) data-filters-applied @endif open>
            <summary><x-icon name="list-filter" class="icon-small" />{{ __('moderation.workspace_filters') }} <x-icon name="chevron-down" class="icon-small" /></summary>
            <form class="workspace-toolbar workspace-toolbar--queue" method="post" action="{{ route('moderation.queue.search', ['locale' => $locale]) }}">
                @csrf
                <x-form-field :label="__('moderation.search_moderation')" name="q">
                    <input id="q" name="q" type="search" value="{{ $search }}" maxlength="{{ config('lavbe.limits.confession_title') }}">
                </x-form-field>
                @if($allowed->count() > 1)
                    <x-form-field name="language" :label="__('moderation.target_language')">
                        <select id="language" name="language">
                            <option value="">{{ __('moderation.all_languages') }}</option>
                            @foreach($allowed as $language)
                                <option value="{{ $language }}" @selected($selected === $language)>{{ $languageNames[$language] ?? $language }}</option>
                            @endforeach
                        </select>
                    </x-form-field>
                @endif
                <x-form-field name="state" :label="__('moderation.state')">
                    <select id="state" name="state">
                        @foreach($states as $state => $label)
                            <option value="{{ $state }}" @selected($selectedState === $state)>{{ __('moderation.'.$label) }}</option>
                        @endforeach
                    </select>
                </x-form-field>
                <x-moderation-assignment-filter :value="$assignment" />
                <button class="button button-secondary" type="submit">{{ __('moderation.workspace_filter') }}</button>
            </form>
        </details>

        <div class="workspace-results">
            <h2>{{ __('moderation.'.$states[$selectedState]) }}</h2>
            <span>{{ __('moderation.workspace_results', ['count' => $items->total()]) }}</span>
        </div>
        <div class="moderation-list">
            @forelse($items as $item)
                @php($category = $item->category_key ? app(\App\Support\Lavbe\LocaleRegistry::class)->category($item->category_key) : null)
                <x-moderation-case class="workspace-queue-row" :title="$item->title ?: __('moderation.untitled')">
                    <x-slot:meta>
                        <span class="moderation-pill">{{ $languageNames[$item->locale] ?? $item->locale }}</span>
                        <span>{{ $category['labels'][app()->getLocale()] ?? '—' }}</span>
                        <time datetime="{{ $item->created_at }}">{{ \Illuminate\Support\Carbon::parse($item->created_at)->translatedFormat('d M Y') }}</time>
                        @if($selectedState === 'review')
                            <span class="workspace-owner"><x-icon name="user-round" class="icon-small" />{{ $item->staff_assignee_name ?? __('moderation.assignment_unassigned') }}</span>
                        @endif
                    </x-slot:meta>
                    <x-slot:action>
                        <a class="button button-secondary moderation-open" href="{{ route('moderation.show', ['locale' => $locale, 'confessionId' => $item->id, 'revision_id' => $item->revision_id]) }}">
                            {{ __('moderation.open_review') }} <x-icon name="arrow-left" class="icon-small" />
                        </a>
                    </x-slot:action>
                </x-moderation-case>
            @empty
                <x-moderation-empty>{{ __('moderation.workspace_empty') }}</x-moderation-empty>
            @endforelse
        </div>
        @if(request()->routeIs('moderation.queue.search'))
            <x-pagination :paginator="$items" method="post" :action="route('moderation.queue.search', ['locale' => $locale])"
                :fields="['q' => $search, 'state' => $selectedState, 'language' => $selected ?: null, 'assignment' => $assignment]" />
        @else
            <x-pagination :paginator="$items" />
        @endif
    </x-moderation-shell>
@endsection
