<section class="moderation-panel studio-health">
    <header class="moderation-panel-heading">
        <h2>OpenAI</h2>
        <span class="moderation-pill">{{ $ready ? __('automation.available') : __('moderation.workspace_disabled') }}</span>
    </header>
    <dl class="studio-checks">
        @foreach($checks as $label=>$ok)
            <div>
                <dt>{{ __($label === 'monthly' ? 'ai_budget.monthly' : 'studio.'.$label) }}</dt>
                <dd class="{{ $ok ? 'studio-ok' : 'studio-wait' }}">{{ $ok ? __('automation.available') : (in_array($label, ['server', 'monthly'], true) ? __('moderation.workspace_disabled') : __('studio.missing')) }}</dd>
            </div>
        @endforeach
    </dl>
    <p class="field-description">{{ \App\Support\Automation\Engine::today() }} · {{ __('studio.input') }} {{ $tokens->total_in ?? '—' }} · {{ __('studio.output') }} {{ $tokens->total_out ?? '—' }}</p>
</section>
<form method="post" action="{{ route('moderation.automation.settings',$route) }}" class="studio-settings">
    @csrf
    <input type="hidden" name="version" value="{{ $controls->version }}">
    <section class="moderation-panel">
        <header class="moderation-panel-heading"><h2>{{ __('automation.settings') }}</h2></header>
        <div class="studio-fields">
            <label>{{ __('automation.writer') }}
                <select name="story_model" aria-describedby="studio-rates">
                    @if($controls->story_model !== null && !isset(config('automation.story_profiles')[$controls->story_model]))
                        <option selected disabled>{{ __('studio.missing') }}</option>
                    @endif
                    <option value="">{{ __('automation.shared_model') }}</option>
                    @foreach(config('automation.story_profiles') as $model => $rates)
                        <option value="{{ $model }}" @selected($controls->story_model === $model)>{{ $model }} · {{ $rates['input'] }} / {{ $rates['output'] }}</option>
                    @endforeach
                </select>
            </label>
            <label for="studio-model">{{ __('automation.checker') }}
            <select id="studio-model" name="model_profile" aria-describedby="studio-rates">
                @if($controls->model_profile !== null && !isset(config('automation.profiles')[$controls->model_profile]))
                    <option selected disabled>{{ __('studio.missing') }}</option>
                @endif
                <option value="">{{ __('studio.server') }} · {{ config('automation.model') ? __('automation.available') : __('studio.missing') }}</option>
                @foreach(config('automation.profiles') as $model => $rates)
                    <option value="{{ $model }}" @selected($controls->model_profile === $model)>{{ $model }} · {{ $rates['input'] }} / {{ $rates['output'] }}</option>
                @endforeach
            </select>
            </label>
        </div>
        <p class="field-description" id="studio-rates">{{ __('studio.pricing') }} · {{ __('studio.input') }} / {{ __('studio.output') }} · {{ __('automation.cents') }} / 1 000 000</p>
        <div class="studio-switches">
            <input type="hidden" name="story_rotation" value="0">
            <label><input type="checkbox" name="story_rotation" value="1" @checked($controls->story_rotation)>
                <span>{{ __('automation.rotation') }}<small>{{ __('automation.rotation_hint') }}</small></span>
            </label>
            @foreach(['generate','publish','review','approve'] as $purpose)
                @php($allowed=$ready && match($purpose){'review'=>\App\Support\Automation\Engine::reviewDisclosed(),'approve'=>\App\Support\Automation\Engine::reviewDisclosed() && config('automation.auto_approve'),'publish'=>config('automation.auto_publish'),default=>true})
                <label><input type="checkbox" name="purposes[]" value="{{ $purpose }}" @checked($controls->$purpose)>
                    <span>{{ __('automation.'.($purpose==='review'?'shadow':$purpose)) }}<small>{{ $allowed ? __('automation.available') : __('moderation.workspace_disabled') }}</small></span>
                </label>
            @endforeach
        </div>
        <div class="studio-fields studio-cost">
            <label>{{ __('ai_budget.monthly') }} · {{ __('automation.cents') }}
                <input type="number" min="0" max="{{ config('automation.max_monthly_cents') }}" name="monthly_budget" required value="{{ $month['cap'] }}">
                <small>{{ __('automation.maximum') }} · {{ config('automation.max_monthly_cents') }}</small>
            </label>
            <div class="studio-capacity">
                <strong id="studio-monthly-budget">{{ $month['month'] }} · {{ __('ai_budget.committed') }} {{ $month['reserved'] }} / {{ $month['cap'] }}</strong>
                @if($month['cap'] > 0)
                    <progress aria-labelledby="studio-monthly-budget" value="{{ min($month['reserved'], $month['cap']) }}" max="{{ $month['cap'] }}"></progress>
                @else
                    <small>{{ __('moderation.workspace_disabled') }}</small>
                @endif
                @if($month['threshold'])
                    <strong role="status" class="studio-wait">{{ __('ai_budget.threshold') }} ≥ {{ $month['threshold'] }}%</strong>
                @endif
            </div>
            @foreach(['generation','review'] as $channel)
                @php($name=$channel.'_budget')
                <label>{{ __('automation.'.$name) }} · {{ __('automation.cents') }}
                    <input type="number" min="0" max="{{ config('automation.max_daily_cents') }}" name="{{ $name }}" required value="{{ $controls->$name }}">
                    <small>{{ __('ai_budget.committed') }} · {{ $spent[$channel] }}</small>
                </label>
            @endforeach
        </div>
    </section>
    <section class="moderation-panel">
        <header class="moderation-panel-heading"><h2>{{ __('automation.pilot') }}</h2></header>
        <p class="field-description">{{ __('automation.pilot_hint') }}</p>
        <p class="field-description">{{ __('ai_budget.sample_rule', ['count' => config('production.editor_samples'), 'days' => config('production.editor_days')]) }}</p>
        @foreach($languages as $code=>$name)
            <div class="studio-locale">
                <label><input type="checkbox" name="languages[]" value="{{ $code }}" @checked(in_array($code,$controls->languages,true))>{{ $name }}</label>
                @foreach(\App\Support\Automation\Engine::KINDS as $k)
                    <label><input type="checkbox" aria-label="{{ $name }} · {{ __('automation.'.$k) }}" name="pilot[]" value="{{ $code.'|'.$k }}" @checked(in_array($code.'|'.$k,$controls->pilot,true))>{{ __('automation.'.$k) }}
                        <small>{{ __('ai_budget.editor') }} {{ $samples[$code.'|'.$k] ?? 0 }}/{{ config('production.editor_samples') }}</small>
                    </label>
                @endforeach
            </div>
        @endforeach
        <button type="submit" class="button button-primary" name="action" value="save">{{ __('moderation.settings_save') }}</button>
    </section>
</form>
@include('moderation.automation.costs')
<section class="moderation-panel">
    <header class="moderation-panel-heading"><h2>{{ __('automation.activity') }}</h2></header>
    @forelse($last as $entry)
        <div class="studio-log">
            <div>
                <strong>{{ $languages[$entry->locale] }} · {{ __('automation.'.$entry->purpose) }}</strong>
                <small>{{ $entry->created_at }} · {{ $entry->reserved_cents }} {{ __('automation.cents') }}</small>
            </div>
            <span class="{{ $entry->failure_code ? 'studio-wait' : '' }}">
                {{ __('automation.'.$entry->status) }}
                @if($entry->failure_code)
                    · {{ str_starts_with($entry->failure_code, 'http_') ? 'HTTP '.substr($entry->failure_code, 5) : __('studio.'.$entry->failure_code) }}
                @endif
            </span>
        </div>
    @empty
        <x-moderation-empty compact>{{ __('moderation.workspace_empty') }}</x-moderation-empty>
    @endforelse
</section>
