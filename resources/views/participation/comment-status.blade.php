@extends('layouts.app')

@section('title', __('participation.manage_comment').' · '.config('app.name'))
@section('page-icon', 'message-circle')

@section('content')
    <section class="write-page submission-result">
        <h1>{{ __('participation.manage_comment') }}</h1>
        @php($state = $comment->status === 'unpublished' ? ($comment->revisions->first()?->status ?? 'unpublished') : $comment->status)
        <p>{{ __('participation.comment_state', ['state' => __('state.'.$state)]) }}</p>
        @if($comment->status === 'hidden')<p><a href="{{ route('appeals.create', ['locale' => $lavbeLocale['segment'], 'type' => 'comment', 'targetPublicId' => $comment->public_id]) }}">{{ __('reports.appeal_title') }}</a></p>@endif
        @if($comment->revisions->isNotEmpty())
            <article class="owner-revision">
                <p class="submission-alias">{{ $comment->author_alias }}</p>
                <p lang="{{ $comment->confession->locale }}">{{ $comment->revisions->first()->body }}</p>
            </article>
        @endif
        <a href="{{ route('participation.comment.recovery.form', ['locale' => $lavbeLocale['segment'], 'commentPublicId' => $comment->public_id]) }}">{{ __('participation.recover_comment') }}</a>
        @if(auth()->check() && auth()->user()->hasVerifiedEmail() && ! $comment->ownership?->user_id)
            <form method="post" action="{{ route('account.comments.claim', ['locale' => $lavbeLocale['segment'], 'publicId' => $comment->public_id]) }}">@csrf<button class="button button-secondary" type="submit">{{ __('account.claim') }}</button></form>
        @endif
        @if(in_array($comment->status, ['unpublished', 'public', 'hidden'], true))
            <form method="post" action="{{ route('participation.comment.withdraw', ['locale' => $lavbeLocale['segment'], 'commentPublicId' => $comment->public_id]) }}">
                @csrf
                <input type="hidden" name="idempotency_key" value="{{ \App\Support\Security\IdempotencyKey::generate() }}">
                <x-form-field :label="__('participation.withdraw_comment_confirm')" name="confirm_withdraw"><input @if($errors->has('confirm_withdraw')) aria-describedby="confirm_withdraw-description" @endif aria-invalid="{{ $errors->has('confirm_withdraw') ? 'true' : 'false' }}" id="confirm_withdraw" type="checkbox" name="confirm_withdraw" value="1" required></x-form-field>
                <button class="button button-secondary" type="submit">{{ __('participation.withdraw_comment') }}</button>
            </form>
        @endif
        @if($comment->has_public_story)
            @php($storyLocale = app(\App\Support\Lavbe\LocaleRegistry::class)->urlSegment($comment->confession->locale))
            <a href="{{ route('confessions.public', ['locale' => $storyLocale, 'publicId' => $comment->confession->public_id]) }}#comments"><x-icon name="arrow-left" class="icon-small" />{{ __('reports.back_to_story') }}</a>
        @else
            <a href="{{ route('home', ['locale' => $lavbeLocale['segment']]) }}"><x-icon name="arrow-left" class="icon-small" />{{ __('ui.back') }}</a>
        @endif
    </section>
@endsection
