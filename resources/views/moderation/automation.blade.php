@extends('layouts.app')
@section('title', __($admin ? 'automation.title' : 'automation.review'))
@section('content')
    @php
        $route = ['locale' => $locale];
        $view = ['language' => $language, 'kind' => $kind, 'topic' => $topic, 'section' => $section];
        $url = fn(array $args) => route('moderation.automation', $route + $args + $view);
        $tabs = ['plan' => 'calendar-days', 'drafts' => 'layers', 'review' => 'shield-check', 'settings' => 'settings-2'];
        $active = $admin && ($controls->generate || $controls->review);
    @endphp
    <x-moderation-shell :title="__($admin ? 'automation.title' : 'automation.review')">
        @if($active)
            <x-slot:actions>
                <form method="post" action="{{ route('moderation.automation.settings',$route) }}">
                    @csrf
                    <input type="hidden" name="version" value="{{ $controls->version }}">
                    <button class="button button-secondary" name="action" value="stop"><x-icon name="circle-x" class="icon-small" />{{ __('automation.stop') }}</button>
                </form>
            </x-slot:actions>
        @endif
        <div class="studio">
            @if($admin)
                <nav class="studio-tabs" aria-label="{{ __('automation.title') }}">
                    @foreach($tabs as $tab=>$icon)
                        <a href="{{ $url(['section'=>$tab]) }}" @if($section===$tab) aria-current="page" @endif>
                            <x-icon :name="$icon" class="icon-small" /><span>{{ __('automation.'.$tab) }}</span>
                        </a>
                    @endforeach
                </nav>
            @endif
            @if($errors->any())<x-status tone="error">{{ $errors->first() }}</x-status>@endif
            @if($admin && ! $ready)
                <div class="studio-notice">
                    <x-icon name="shield-check" class="icon-small" />
                    <span>{{ __('automation.offline') }}</span>
                    @if($section!=='settings')<a href="{{ $url(['section'=>'settings']) }}">OpenAI</a>@endif
                </div>
            @endif
            @if($section !== 'settings')
                <form method="get" class="studio-fields studio-filter" action="{{ route('moderation.automation',$route) }}">
                    <input type="hidden" name="section" value="{{ $section }}">
                    <label>{{ __('moderation.target_language') }}
                        <select name="language">
                            @foreach($languages as $code=>$name)<option value="{{ $code }}" @selected($language===$code)>{{ $name }}</option>@endforeach
                        </select>
                    </label>
                    @if($section==='plan')
                        <label>{{ __('moderation.topic') }}
                            <select name="topic">
                                @foreach($topics as $key=>$name)<option value="{{ $key }}" @selected($topic===$key)>{{ $name }}</option>@endforeach
                            </select>
                        </label>
                    @endif
                    @if($section!=='drafts')
                        <label>{{ __('automation.kind') }}
                            <select name="kind">
                                @foreach(\App\Support\Automation\Engine::KINDS as $key)<option value="{{ $key }}" @selected($kind===$key)>{{ __('automation.'.$key) }}</option>@endforeach
                            </select>
                        </label>
                    @endif
                    @if(in_array($section,['review','drafts']))
                        <label>{{ __('moderation.state') }}
                            <select name="state">
                                @foreach($states ?? ['urgent','sample'] as $key)<option value="{{ $key }}" @selected($state===$key)>{{ __('automation.'.$key) }}</option>@endforeach
                            </select>
                        </label>
                    @endif
                    <button type="submit" class="button button-secondary">{{ __('moderation.workspace_filter') }}</button>
                </form>
            @endif
            @include('moderation.automation.'.$section)
        </div>
    </x-moderation-shell>
@endsection
