<section class="reader-consent-settings" aria-labelledby="external-consent-title">
    <h2 id="external-consent-title">{{ __('consent.external_title') }}</h2>
    <p>{{ __('consent.external_body') }}</p>
    @foreach(['analytics' => \App\Support\Analytics\ExternalTags::ANALYTICS_COOKIE, 'ads' => \App\Support\Analytics\ExternalTags::ADS_COOKIE] as $purpose => $cookieName)
        <form method="post" action="{{ route('external-consent.update', ['locale' => request()->route('locale')]) }}" class="reader-consent-actions" data-external-consent="{{ $purpose }}" data-declined="{{ request()->cookie($cookieName) === 'declined' ? '1' : '0' }}">
            @csrf
            <input type="hidden" name="purpose" value="{{ $purpose }}">
            <p>{{ __('consent.external_'.$purpose) }}: {{ request()->cookie($cookieName) === 'accepted' ? __('consent.status_accepted') : __('consent.status_declined') }}</p>
            <button class="button button-secondary" type="submit" name="choice" value="accept">{{ __('consent.allow') }}</button>
            <button class="button button-secondary" type="submit" name="choice" value="decline">{{ __('consent.decline') }}</button>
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
