@extends('layouts.app')

@section('title', $schedule ? __('calendar.title') : __('guest.write_title'))

@section('content')
    @php($locale = request()->route('locale'))
    <x-moderation-shell :title="$schedule ? __('calendar.title') : __('guest.write_title')">
        @if($canSchedule)
            <div class="moderation-actions">
                <a href="{{ route($schedule ? 'moderation.confessions.create' : 'moderation.calendar', $locale) }}" class="button button-secondary">
                    <x-icon :name="$schedule ? 'pen-line' : 'calendar-days'" class="icon-small" />
                    {{ $schedule ? __('guest.write_title') : __('calendar.title') }}
                </a>
            </div>
        @endif
        @if($schedule)
            @if(session('calendar_status'))
                <p role="status" class="moderation-panel"
                    @if(session('calendar_status') === 'scheduled' && session('calendar_submission'))
                        data-clear-confession-draft="{{ \App\Support\Security\DraftScope::key(request()) }}"
                        data-submission="{{ session('calendar_submission') }}"
                    @endif
                >{{ __('calendar.'.session('calendar_status')) }}</p>
            @endif
            @if($calendar->count())
                <section class="moderation-panel">
                    <h2>{{ __('calendar.scheduled') }} · {{ $calendar->total() }}</h2>
                    @foreach($calendar as $item)
                        <form class="calendar-item" method="post" action="{{ route('moderation.calendar.cancel', [$locale, $item->id]) }}">
                            @csrf
                            <div>
                                <time datetime="{{ str_replace(' ', 'T', $item->publish_at) }}Z">{{ substr($item->publish_at, 0, 16) }} UTC</time>
                                · {{ $item->locale }} · {{ $categories->firstWhere('key', $item->category_key)['label'] }}
                                @if(!empty($item->subtopic_key))
                                    · {{ app(\App\Support\Lavbe\Subtopics::class)->label($item->category_key, $item->subtopic_key, app()->getLocale()) }}
                                @endif
                                <strong dir="auto">{{ $item->title }}</strong>
                            </div>
                            <button class="button button-secondary" type="submit">{{ __('calendar.cancel') }}</button>
                        </form>
                    @endforeach
                    <x-pagination :paginator="$calendar" />
                </section>
            @endif
        @endif
        <section class="moderation-compose">
            @include('confessions._form', ['formAction' => route($schedule ? 'moderation.calendar.store' : 'moderation.confessions.store', $locale)])
        </section>
    </x-moderation-shell>
@endsection
