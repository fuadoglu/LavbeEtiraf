@extends('layouts.app')

@section('title', __('growth.title'))

@section('content')
    <x-moderation-shell :title="__('growth.title')">
        @php
            $params = ['locale' => request()->route('locale')];
            $unknown = __('growth.unknown');
            $minimum = (int) config('seo.category_min_public_items');
        @endphp
        <x-slot:actions>
            <a class="button button-secondary" href="{{ route('moderation.settings', ['locale' => request()->route('locale')]) }}"><x-icon name="settings-2" class="icon-small" />{{ __('moderation.settings_title') }}</a>
        </x-slot:actions>
        @include('moderation._evidence')
        <section class="moderation-panel growth-panel">
            <header class="moderation-panel-heading"><h2>{{ __('growth.health') }}</h2></header>
            <dl class="growth-stats">
                <div><dt>{{ __('moderation.state_public') }}</dt><dd>{{ array_sum(array_column($coverage, 'total')) }}</dd></div>
                <div><dt>{{ __('growth.approved') }}</dt><dd>{{ array_sum(array_column(array_column($coverage, 'ads'), 'approved')) }}</dd></div>
                <div><dt>{{ __('moderation.settings_ads') }}</dt><dd>{{ $adBlock ? __('growth.'.$adBlock) : __('moderation.workspace_enabled') }}</dd></div>
                <div><dt>{{ __('moderation.settings_ga4') }}</dt><dd>{{ __($analyticsBlock ?? 'moderation.workspace_enabled') }}</dd></div>
            </dl>
            <p class="field-description">{{ __('growth.consent') }}</p>
            @php($needsRecovery = $delivery->failed || collect($jobs)->contains(fn($job) => in_array($job['state'], ['late', 'failed'], true)))
            @if($issues || $needsRecovery)
                <div class="field-description" role="status">
                    <p>{{ __('panel.recovery') }}</p>
                    @foreach($issues as $code => $fields)
                        <p>
                            <a href="#growth-check-{{ $code }}" lang="{{ $code }}">{{ $coverage[$code]['name'] }}</a>
                            · {{ implode(' · ', array_map(fn ($field) => $field === 'indexnow' ? 'IndexNow' : __('growth.'.$field), $fields)) }}
                            <br><code>php artisan lavbe:seo-audit --locale={{ $code }}</code>
                        </p>
                    @endforeach
                </div>
            @endif
            <details @if($needsRecovery) open @endif>
                <summary>IndexNow · {{ __('growth.jobs') }}</summary>
                <dl class="growth-stats">
                    @foreach(['last_delivery', 'pending', 'retrying', 'failed', 'oldest'] as $key)
                        <div><dt>{{ __('growth.'.$key) }}</dt><dd>{{ $delivery->$key ?? '—' }}</dd></div>
                    @endforeach
                </dl>
                <dl class="growth-stats">
                    @foreach($jobs as $key => $info)
                        <div>
                            <dt>{{ match ($key) {
                                'indexnow' => 'IndexNow',
                                'heartbeat' => 'Cron',
                                'ai_generation' => __('automation.generate'),
                                'ai_review' => __('automation.review'),
                                'adsense' => 'AdSense API',
                                'costs' => 'OpenAI Costs API',
                                default => __('growth.'.$key),
                            } }}</dt>
                            <dd @class(['growth-alert' => in_array($info['state'], ['late', 'failed'], true)])>
                                {{ match ($info['state']) {
                                    'ok' => __('moderation.workspace_enabled'),
                                    'off' => __('moderation.workspace_disabled'),
                                    default => __('growth.'.$info['state']),
                                } }}
                                <br><small>{{ __('panel.last_success') }} · {{ $info['last'] ?? $unknown }}</small>
                            </dd>
                        </div>
                    @endforeach
                    <div><dt>{{ __('growth.restore') }}</dt><dd>{{ config('growth.restore_checked_on') ?: $unknown }}</dd></div>
                </dl>
            </details>
        </section>
        @include('moderation._discover')
        <section class="moderation-panel growth-panel">
            <header class="moderation-panel-heading"><h2>Search Console · AdSense</h2></header>
            <x-moderation-filters :action="route('moderation.growth', $params)">
                <x-form-field name="month" :label="__('growth.month')" :error="null">
                    <input type="month" name="month" id="month" required max="{{ now()->format('Y-m') }}" value="{{ $month }}">
                </x-form-field>
            </x-moderation-filters>
            <details id="growth-countries" @if(request()->hasAny(['country', 'language', 'countries_page'])) open @endif>
                <summary>{{ __('growth.countries') }} · {{ $month }}</summary>
                <p class="field-description">{{ __('growth.country_note') }}</p>
                <x-moderation-filters :action="route('moderation.growth', $params).'#growth-countries'">
                    <input type="hidden" name="month" value="{{ $month }}">
                    <x-form-field name="country" :label="__('growth.country')">
                        <select id="country" name="country">
                            <option value="">{{ __('growth.all_countries') }}</option>
                            @foreach($countryReport['countries'] as $key => $name)
                                <option value="{{ $key }}" @selected($countryReport['country'] === $key)>{{ $name }}</option>
                            @endforeach
                        </select>
                    </x-form-field>
                    @include('moderation._language', [
                        'allowed' => collect(array_keys($coverage)),
                        'selected' => $countryReport['language'],
                        'languageNames' => array_map(fn ($item) => $item['name'], $coverage),
                    ])
                </x-moderation-filters>
                @forelse($countryReport['rows'] as $row)
                    <article class="growth-country">
                        <header>
                            <strong>{{ $countryReport['countries'][$row->country] ?? $row->country }}</strong>
                            · <span lang="{{ $row->locale }}">{{ $coverage[$row->locale]['name'] }}</span>
                            <small>{{ __('growth.updated') }} · {{ $row->fetched_at }}</small>
                        </header>
                        <dl class="growth-stats">
                            <div><dt>{{ __('growth.clicks') }}</dt><dd>{{ $row->clicks }}</dd></div>
                            <div><dt>{{ __('growth.impressions') }}</dt><dd>{{ $row->impressions }}</dd></div>
                            <div><dt>CTR</dt><dd>{{ $row->impressions ? number_format(100 * $row->clicks / $row->impressions, 2).'%' : $unknown }}</dd></div>
                        </dl>
                    </article>
                @empty
                    <p>{{ $unknown }}</p>
                @endforelse
                <x-pagination :paginator="$countryReport['rows']" fragment="growth-countries" />
            </details>
            <details @if($errors->any() || old('_form_errors')) open @endif>
                <summary>{{ __('growth.import') }}</summary>
                <p class="field-description">{{ __('growth.instructions') }}</p>
                <p>{{ __('moderation.target_language') }} · {{ implode(', ', array_keys($coverage)) }}</p>
                <p>Search Console<br><code>{{ implode(',', \App\Support\Analytics\MonthlyReports::SEARCH) }}</code></p>
                <p>AdSense<br><code>{{ implode(',', \App\Support\Analytics\MonthlyReports::ADS) }}</code></p>
                <p>AdSense · Active View<br><code>{{ implode(',', \App\Support\Analytics\MonthlyReports::ADS_VIEWABILITY) }}</code></p>
                <p class="field-description">{{ __('monetization.metrics') }}</p>
                <form class="workspace-toolbar" method="post" action="{{ route('moderation.growth.import', $params) }}" enctype="multipart/form-data">
                    @csrf
                    <x-form-field name="month" id="upload-month" :label="__('growth.month')">
                        <input type="month" name="month" id="upload-month" required max="{{ now()->format('Y-m') }}" value="{{ $month }}" @if(old('_form_errors.month') || $errors->has('month')) aria-invalid="true" aria-describedby="upload-month-description" @endif>
                    </x-form-field>
                    <x-form-field name="report" :label="__('moderation.bulk_file')">
                        <input type="file" id="report" name="report" accept=".csv,text/csv" required @if(old('_form_errors.report') || $errors->has('report')) aria-invalid="true" aria-describedby="report-description" @endif>
                    </x-form-field>
                    <button class="button button-secondary">{{ __('growth.import') }}</button>
                </form>
            </details>
        </section>
        @if(config('operations.costs_enabled'))
            <section class="moderation-panel growth-panel">
                <header class="moderation-panel-heading"><h2>OpenAI · {{ $month }} UTC</h2></header>
                @if($providerCost)
                    @php($usd = static fn ($value) => number_format($value / (100 * \App\Support\Automation\Budget::MICROCENTS), 4).' USD')
                    <dl class="growth-stats">
                        <div><dt>OpenAI Costs API</dt><dd>{{ $usd($providerCost->reported_microcents) }}</dd></div>
                        <div><dt>{{ __('ai_budget.estimate') }}</dt><dd>{{ $providerCost->estimated_microcents === null ? $unknown : $usd($providerCost->estimated_microcents) }}</dd></div>
                        <div><dt>Δ</dt><dd>{{ $providerCost->estimated_microcents === null ? $unknown : $usd($providerCost->reported_microcents - $providerCost->estimated_microcents) }}</dd></div>
                        <div><dt>{{ __('growth.updated') }}</dt><dd>{{ $providerCost->checked_at }}</dd></div>
                    </dl>
                @else
                    <p>{{ $unknown }}</p>
                @endif
            </section>
        @endif
        @include('moderation.search-insights')
        @include('moderation._public-traffic', ['trafficMonth' => $month, 'trafficLocale' => $countryReport['language'] ?? null])
        @include('moderation.adsense-report')
        @include('moderation.staff-outcomes')
        <section class="moderation-panel growth-panel">
            <header class="moderation-panel-heading"><h2>SEO · {{ __('moderation.all_languages') }}</h2></header>
            <p class="field-description">{{ __('growth.topics', ['count' => $minimum]) }}</p>
            @foreach($coverage as $code => $data)
                <details>
                    <summary>
                        <strong lang="{{ $code }}">{{ $data['name'] }}</strong> · {{ $data['total'] }} ·
                        @if($data['ai']){{ __('automation.ai') }} {{ $data['ai'] }} · @endif
                        {{ __('moderation.topic') }} {{ $data['distinctTopics']->filter(fn ($n, $key) => $key && $n >= $minimum)->count() }}/{{ count($categories) }}
                    </summary>
                    <dl class="growth-stats">
                        @foreach($categories as $category)
                            @php($number = $data['distinctTopics'][$category['key']] ?? 0)
                            <div><dt>{{ $category['labels'][app()->getLocale()] }}</dt><dd @class(['growth-alert' => $number < $minimum])>{{ $number }}</dd></div>
                        @endforeach
                        @foreach(['titles', 'bodies'] as $field)
                            <div><dt>{{ __('growth.'.$field) }}</dt><dd>{{ $data[$field] }}</dd></div>
                        @endforeach
                    </dl>
                    @php($check = $data['check'])
                    <dl class="growth-stats">
                        <div>
                            <dt>{{ __('growth.inspection_sample') }}</dt>
                            <dd>{{ $data['sample'] ? $data['sample']->indexed_count.' / '.$data['sample']->checked_count : $unknown }}</dd>
                        </div>
                    </dl>
                    <h3 id="growth-check-{{ $code }}" tabindex="-1">SEO · {{ $check?->checked_at ?? $unknown }}</h3>
                    @if($check)
                        <dl class="growth-stats">
                            @foreach(['checked', 'unavailable', 'wrong_canonical', 'not_indexable', 'missing_link', 'sitemap_errors'] as $field)
                                <div><dt>{{ __('growth.'.$field) }}</dt><dd @class(['growth-alert' => $field !== 'checked' && $check->$field > 0])>{{ $check->$field }}</dd></div>
                            @endforeach
                        </dl>
                    @endif
                    <h3>{{ __('moderation.settings_ads') }}</h3>
                    <dl class="growth-stats">
                        @foreach(['language', 'form', 'pending', 'approved', 'rejected'] as $reason)
                            <div><dt>{{ __('growth.'.$reason) }}</dt><dd>{{ $data['ads'][$reason] ?? 0 }}</dd></div>
                        @endforeach
                    </dl>
                    @if($data['ads']['pending'] ?? 0)
                        <a href="{{ route('moderation.queue', ['locale' => request()->route('locale'), 'state' => 'ads', 'language' => $code]) }}">{{ __('moderation.queue_title') }}</a>
                    @endif
                    @php($metrics = $data['metrics'])
                    <h3>Search Console · AdSense · {{ $month }}</h3>
                    @if($metrics)
                        <dl class="growth-stats">
                            @foreach(['indexed_pages', 'impressions', 'clicks'] as $key)
                                <div><dt>{{ __('growth.'.$key) }}</dt><dd>{{ $metrics->$key ?? $unknown }}</dd></div>
                            @endforeach
                            <div><dt>CTR</dt><dd>{{ $metrics->impressions ? number_format(100 * $metrics->clicks / $metrics->impressions, 2).'%' : $unknown }}</dd></div>
                            <div><dt>{{ __('growth.measured') }}</dt><dd>{{ $metrics->measured_responses ?? $unknown }}</dd></div>
                            <div><dt>{{ __('growth.with_ad') }}</dt><dd>{{ $metrics->ad_responses ?? $unknown }}</dd></div>
                            <div><dt>AdSense · {{ __('growth.impressions') }}</dt><dd>{{ $metrics->ad_impressions ?? $unknown }}</dd></div>
                            <div><dt>AdSense · {{ __('monetization.page_views') }}</dt><dd>{{ $metrics->ad_page_views ?? $unknown }}</dd></div>
                            <div><dt>Page RPM</dt><dd>{{ $metrics->ad_page_views && $metrics->earnings !== null ? number_format(1000 * $metrics->earnings / $metrics->ad_page_views, 2).' '.$metrics->currency : $unknown }}</dd></div>
                            <div><dt>Active View</dt><dd>{{ $metrics->active_view_pct !== null ? number_format($metrics->active_view_pct, 2).'%' : $unknown }}</dd></div>
                            <div><dt>{{ __('growth.earnings') }}</dt><dd>{{ $metrics->earnings === null ? $unknown : $metrics->earnings.' '.$metrics->currency }}</dd></div>
                        </dl>
                    @else
                        <p>{{ $unknown }}</p>
                    @endif
                </details>
            @endforeach
        </section>
    </x-moderation-shell>
@endsection
