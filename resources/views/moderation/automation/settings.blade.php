<form method="post" action="{{ route('moderation.automation.settings',$route) }}" class="studio-settings">
    @csrf
    <input type="hidden" name="version" value="{{ $controls->version }}">
    <section class="moderation-panel">
        <header class="moderation-panel-heading"><h2>{{ __('automation.settings') }}</h2></header>
        <div class="studio-switches">
            @foreach(['generate','publish','review','approve'] as $purpose)
                @php($allowed=$ready && match($purpose){'review'=>\App\Support\Automation\Engine::reviewDisclosed(),'approve'=>\App\Support\Automation\Engine::reviewDisclosed() && config('automation.auto_approve'),'publish'=>config('automation.auto_publish'),default=>true})
                <label><input type="checkbox" name="purposes[]" value="{{ $purpose }}" @checked($controls->$purpose)>
                    <span>{{ __('automation.'.($purpose==='review'?'shadow':$purpose)) }}<small>{{ $allowed ? __('automation.available') : __('moderation.workspace_disabled') }}</small></span>
                </label>
            @endforeach
        </div>
        <div class="studio-fields studio-cost">
            @foreach(['generation','review'] as $channel)
                @php($name=$channel.'_budget')
                <label>{{ __('automation.'.$name) }} · {{ __('automation.cents') }}
                    <input type="number" min="0" max="{{ config('automation.max_daily_cents') }}" name="{{ $name }}" required value="{{ $controls->$name }}">
                    <small>{{ __('automation.spent') }} · {{ $spent[$channel] }}</small>
                </label>
            @endforeach
        </div>
    </section>
    <section class="moderation-panel">
        <header class="moderation-panel-heading"><h2>{{ __('automation.pilot') }}</h2></header>
        <p class="field-description">{{ __('automation.pilot_hint') }}</p>
        @foreach($languages as $code=>$name)
            <div class="studio-locale">
                <label><input type="checkbox" name="languages[]" value="{{ $code }}" @checked(in_array($code,$controls->languages,true))>{{ $name }}</label>
                @foreach(\App\Support\Automation\Engine::KINDS as $k)
                    <label><input type="checkbox" aria-label="{{ $name }} · {{ __('automation.'.$k) }}" name="pilot[]" value="{{ $code.'|'.$k }}" @checked(in_array($code.'|'.$k,$controls->pilot,true))>{{ __('automation.'.$k) }}</label>
                @endforeach
            </div>
        @endforeach
        <button type="submit" class="button button-primary" name="action" value="save">{{ __('moderation.settings_save') }}</button>
    </section>
</form>
<section class="moderation-panel">
    <header class="moderation-panel-heading"><h2>{{ __('automation.activity') }}</h2></header>
    @forelse($last as $entry)
        <p class="moderation-card-meta">{{ $entry->created_at }} · {{ $languages[$entry->locale] }} · {{ __('automation.'.$entry->purpose) }} · {{ __('automation.'.$entry->status) }} · {{ $entry->reserved_cents }} {{ __('automation.cents') }}</p>
    @empty
        <x-moderation-empty compact>{{ __('moderation.workspace_empty') }}</x-moderation-empty>
    @endforelse
</section>
