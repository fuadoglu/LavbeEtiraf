@extends('layouts.app')

@section('title', __('moderation.staff_published'))

@section('content')
    <x-moderation-shell :title="__('moderation.staff_published')">
        <section class="moderation-panel submission-result" data-submission="{{ hash_hmac('sha256', (string) request()->input('idempotency_key'), config('app.key')) }}" data-clear-confession-draft="{{ \App\Support\Security\DraftScope::key(request()) }}">
            <p>{{ __('moderation.staff_published_body') }}</p>
            <p class="submission-alias">{{ $confession->author_alias }}</p>
            <div class="moderation-actions">
                <a class="button button-secondary" href="{{ route('confessions.public', ['locale' => app(\App\Support\Lavbe\LocaleRegistry::class)->urlSegment($confession->locale), 'publicId' => $confession->public_id]) }}">{{ __('guest.read_published') }}</a>
                <a class="button button-primary" href="{{ route('confessions.status', ['locale' => request()->route('locale'), 'publicId' => $confession->public_id]) }}">{{ __('guest.write_owner_link') }}</a>
                <a class="button button-secondary" href="{{ route('moderation.queue', ['locale' => request()->route('locale')]) }}">{{ __('moderation.back_to_queue') }}</a>
            </div>
        </section>
    </x-moderation-shell>
@endsection
