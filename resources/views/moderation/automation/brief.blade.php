<details class="studio-brief" @if($expanded) open @endif>
    <summary>{{ __('studio.brief') }} · {{ $languages[$language] }}</summary>
    <div>
        @if(!empty($brief['subject']))
            <p>{{ __('topics.label') }} · <strong dir="auto" lang="{{ $language }}">{{ $brief['subject'] }}</strong></p>
        @endif
        <p class="studio-chips">
            @foreach(['voice','form'] as $key)
                @if($brief[$key])<span class="moderation-pill">{{ __('studio.'.$brief[$key]) }}</span>@endif
            @endforeach
            <span class="moderation-pill">{{ $brief['min_chars'] }}–{{ $brief['max_chars'] }} {{ __('studio.chars') }}</span>
        </p>
        @if($brief['setting'])<strong dir="auto" lang="{{ $language }}">{{ $brief['setting'] }}</strong>@endif
        <p dir="auto" lang="{{ $language }}">{{ $brief['register'] }}</p>
        @if(isset($brief['dialogue']))<p dir="auto" lang="{{ $language }}">{{ $brief['dialogue'] }}</p>@endif
        @if($brief['reference'] && str_starts_with($brief['reference'], 'https://'))
            <a href="{{ $brief['reference'] }}" target="_blank" rel="noopener noreferrer">{{ parse_url($brief['reference'], PHP_URL_HOST) }} ↗</a>
        @endif
        <small>{{ __('automation.'.($brief['voice'] ? 'story_label' : 'question_label')) }}</small>
    </div>
</details>
