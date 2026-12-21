@php
    $traffic = \App\Support\Analytics\PublicTraffic::enabled();
    $purposes = ['analytics' => \App\Support\Analytics\ExternalTags::ANALYTICS_COOKIE, 'ads' => \App\Support\Analytics\ExternalTags::ADS_COOKIE];
    if ($traffic || request()->cookie(\App\Support\Analytics\PublicTraffic::COOKIE)) {
        $purposes['traffic'] = \App\Support\Analytics\PublicTraffic::COOKIE;
    }
@endphp
<section class="reader-consent-settings" aria-labelledby="external-consent-title">
    <h2 id="external-consent-title">{{ __('placements.choices') }}</h2>
    <p>{{ __('consent.external_body') }}</p>
    @if(app(\App\Support\Analytics\ExternalTags::class)->enabled())
        <p>{{ __(config('external_tags.provider') === 'google' ? 'placements.google_cmp' : 'placements.cmp') }}</p>
    @endif
    @foreach($purposes as $purpose => $cookieName)
        @php($status = in_array(request()->cookie($cookieName), ['accepted', 'declined'], true) ? request()->cookie($cookieName) : 'unset')
        @if($purpose === 'traffic')<p>{{ __('placements.notice') }}</p>@endif
        <form method="post" action="{{ route('external-consent.update', ['locale' => request()->route('locale')]) }}" class="reader-consent-actions" data-external-consent="{{ $purpose }}" data-declined="{{ request()->cookie($cookieName) === 'declined' ? '1' : '0' }}">
            @csrf
            <input type="hidden" name="purpose" value="{{ $purpose }}">
            <p id="choice-{{ $purpose }}">{{ __($purpose === 'traffic' ? 'placements.traffic' : 'consent.external_'.$purpose) }} · {{ __('placements.'.$status) }}</p>
            @if($purpose === 'analytics')<p class="field-description">{{ __('telemetry.coverage') }}</p>@endif
            @if($purpose !== 'traffic' || $traffic)
                <button class="button button-secondary" type="submit" name="choice" value="accept" aria-describedby="choice-{{ $purpose }}" aria-pressed="{{ $status === 'accepted' ? 'true' : 'false' }}">{{ __('consent.allow') }}</button>
            @endif
            <button class="button button-secondary" type="submit" name="choice" value="decline" aria-describedby="choice-{{ $purpose }}" aria-pressed="{{ $status === 'declined' ? 'true' : 'false' }}">{{ __('consent.decline') }}</button>
        </form>
    @endforeach
</section>
<script>
    (() => {
        function revoke(purpose) {
            const name = 'lavbe-consent-revoked';
            try {
                const channel = new BroadcastChannel(name);
                channel.postMessage(purpose);
                channel.close();
            } catch { /* Storage may still be available. */ }
            try {
                localStorage.setItem(name, purpose);
                localStorage.removeItem(name);
            } catch { /* Tabs recheck the server when they resume. */ }
        }
        document.querySelectorAll('[data-external-consent]').forEach(form => {
            if (form.dataset.declined === '1') revoke(form.dataset.externalConsent);
            form.addEventListener('submit', event => {
                if (event.submitter?.value === 'decline') revoke(form.dataset.externalConsent);
            });
        });
    })();
</script>
