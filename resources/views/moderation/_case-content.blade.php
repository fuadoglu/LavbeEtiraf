<article class="moderation-story">
    <div class="moderation-story-label">{{ __('moderation.state') }} · {{ __(match ($target?->status) {
        'public' => 'moderation.state_public', 'hidden' => 'moderation.state_hidden', 'withdrawn' => 'moderation.state_withdrawn', default => 'moderation.state_closed',
    }) }}</div>
    @if($lastDecision)
        <p class="moderation-card-meta">
            <strong>{{ __('staffflow.last') }}</strong>
            <span>{{ __('moderation.'.str_replace('_comment', '', $lastDecision->decision)) }}</span>
            @if($lastDecision->reason_code && \Illuminate\Support\Facades\Lang::has('moderation.reason_'.$lastDecision->reason_code))
                <span>{{ __('moderation.reason_'.$lastDecision->reason_code) }}</span>
            @endif
            <time datetime="{{ $lastDecision->created_at->toAtomString() }}">{{ $lastDecision->created_at->translatedFormat('d M Y H:i') }}</time>
        </p>
    @endif
    @if($target)
        <h2>{{ $target->title ?: $target->publicRevision?->title ?: __('moderation.untitled') }}</h2>
        @if($target instanceof \App\Models\Confession && $target->publicRevision)
            <p class="moderation-card-meta">{{ __('staffflow.byline') }} · <bdi>{{ $target->publicRevision->author_display_name ?: $target->author_alias }}</bdi></p>
        @endif
        <div class="confession-body">{!! nl2br(e($target->body ?: $target->publicRevision?->body)) !!}</div>
    @endif
</article>
