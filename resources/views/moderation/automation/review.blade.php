<section class="moderation-panel">
    <header class="moderation-panel-heading">
        <h2>{{ __('automation.'.$state) }}</h2>
        <span class="moderation-pill">{{ __('automation.'.($metrics['stopped']?'stopped':($metrics['qualified']?'qualified':'evidence'))) }}</span>
    </header>
    <dl class="studio-stats">
        @foreach(['urgent','compared','disagreements','unsafe','approved','samples','median','p95','referred','hidden','restored'] as $key)
            <div><dt>{{ __('automation.'.($key==='samples'?'sample':$key)) }}</dt><dd>{{ $metrics[$key]??'—' }}</dd></div>
        @endforeach
    </dl>
    <p class="field-description">{{ __('automation.matched') }} · {{ $metrics['safe'] }} / {{ config('review.min_safe_comparisons') }} · {{ config('automation.policy') }}</p>
</section>
<x-moderation-results :paginator="$items">{{ __('automation.'.$kind) }}</x-moderation-results>
@forelse($items as $item)
    <article class="moderation-panel">
        <div class="moderation-card-meta"><span class="moderation-pill">{{ __('automation.'.$state) }}</span>{{ $languages[$item->locale] }} · {{ $item->created_at }}</div>
        <h2>{{ $item->title ?: $item->parent_title }}</h2>
        <div class="confession-body">{{ $item->body }}</div>
        <div class="moderation-actions">
            <a class="button button-secondary" href="{{ $item->kind==='confession' ? route('moderation.show',$route+['confessionId'=>$item->confession_id,'revision_id'=>$item->revision_id]) : route('moderation.participation',$route+['type'=>'comment','target'=>$item->target_id,'state'=>$state==='urgent'?'pending':'public','language'=>$language]) }}">{{ __('moderation.open_review') }}</a>
            @if($state==='sample')
                <form method="post" action="{{ route('moderation.automation.sample',$route+['id'=>$item->id]) }}">
                    @csrf
                    <input type="hidden" name="language" value="{{ $language }}">
                    <input type="hidden" name="kind" value="{{ $kind }}">
                    <button type="submit" class="button button-primary">{{ __('automation.sample_ok') }}</button>
                </form>
            @endif
        </div>
    </article>
@empty
    <x-moderation-empty>{{ __('moderation.workspace_empty') }}</x-moderation-empty>
@endforelse
<x-pagination :paginator="$items" />
