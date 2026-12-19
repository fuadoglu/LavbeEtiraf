@extends('layouts.app')

@section('title', __('guest.write_recovery_success').' · '.config('app.name'))

@section('content')
    <section class="write-page submission-result">
        <h1>{{ __('guest.write_recovery_success') }}</h1>
        <p>{{ __('guest.write_recovery_once') }}</p>
        <code dir="ltr">{{ $recoveryCode }}</code>
        @if(isset($comment))
            <a href="{{ route('participation.comment.status', ['locale' => app(App\Support\Lavbe\LocaleRegistry::class)->urlSegment($comment->confession->locale), 'commentPublicId' => $comment->public_id]) }}">{{ __('participation.manage_comment') }}</a>
        @else
        <a href="{{ route('confessions.status', ['locale' => app(App\Support\Lavbe\LocaleRegistry::class)->urlSegment($confession->locale), 'publicId' => $confession->public_id]) }}">{{ __('guest.write_owner_link') }}</a>
        @endif
    </section>
@endsection
