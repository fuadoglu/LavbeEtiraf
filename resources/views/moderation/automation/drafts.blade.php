<x-moderation-results :paginator="$items">{{ __('automation.'.$state) }}</x-moderation-results>
@forelse($items as $item)
    <article class="moderation-panel">
        <div class="moderation-card-meta"><span class="moderation-pill">{{ __('automation.'.$item->status) }}</span>{{ $topics[$item->category] }} · {{ __('automation.'.$item->kind) }} · {{ $item->created_at }}</div>
        @if($item->title)<h2>{{ $item->title }}</h2>@endif
        @if($item->body)<div class="confession-body">{{ $item->body }}</div>@endif
        @if($item->brief)
            @include('moderation.automation.brief', ['brief'=>$item->brief, 'expanded'=>false])
        @endif
        @if(in_array($item->status,['draft','published']))
            <form method="post" action="{{ route('moderation.automation.draft',$route) }}" class="studio-draft">
                @csrf
                <input type="hidden" name="id" value="{{ $item->id }}">
                <input type="hidden" name="batch" value="{{ $item->batch_id }}">
                <input type="hidden" name="language" value="{{ $language }}">
                @if($item->status === 'draft' && $item->body)
                    <label class="studio-assessment">
                        {{ __('ai_budget.editor') }}
                        <select name="assessment">
                            <option value="">{{ __('ai_budget.unrated') }}</option>
                            @foreach(\App\Support\Automation\Production\Studio::ASSESSMENTS as $assessment)
                                <option value="{{ $assessment }}">{{ __('ai_budget.'.$assessment) }} · {{ $assessment === 'natural' ? __('moderation.approve') : __('automation.skip') }}</option>
                            @endforeach
                        </select>
                    </label>
                @endif
                <label><input type="checkbox" name="confirm" value="1">{{ __('automation.confirm') }}</label>
                <div class="moderation-actions">
                    @foreach($item->status==='draft'?['publish','skip']:['withdraw','batch'] as $action)
                        <button class="button {{ $action==='publish'?'button-primary':'button-secondary' }}" type="submit" name="action" value="{{ $action }}" @disabled($action==='publish' && (! $canPublish || ! $item->body))>
                            {{ $action==='publish'?__('moderation.approve'):__('automation.'.$action) }}
                        </button>
                    @endforeach
                </div>
            </form>
        @endif
    </article>
@empty
    <x-moderation-empty>{{ __('moderation.workspace_empty') }}</x-moderation-empty>
@endforelse
<x-pagination :paginator="$items" />
