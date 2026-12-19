@extends('layouts.app')

@section('title', __('participation.comment_pending').' · '.config('app.name'))

@section('content')
    <section class="write-page submission-result">
        <h1>{{ __('participation.comment_pending') }}</h1>
        @if($recoveryCode !== '')
            <div class="recovery-code" aria-labelledby="recovery-heading">
                <h2 id="recovery-heading">{{ __('participation.comment_recovery') }}</h2>
                <p>{{ __('participation.comment_recovery_note') }}</p>
                <code dir="ltr">{{ $recoveryCode }}</code>
            </div>
        @endif
        <a href="{{ route('participation.comment.status', ['locale' => $lavbeLocale['segment'], 'commentPublicId' => $comment->public_id]) }}">{{ __('participation.manage_comment') }}</a>
        <a href="{{ route('confessions.public', ['locale' => $lavbeLocale['segment'], 'publicId' => $confession->public_id]) }}#comments"><x-icon name="arrow-left" class="icon-small" />{{ __('reports.back_to_story') }}</a>
    </section>
@endsection
