@once
<script>
    (() => {
        const purposes = ['analytics', 'ads'];
        const googleCmp = {{ \Illuminate\Support\Js::from(config('external_tags.provider') === 'google') }};
        const listeners = new Map();
        const revoked = new Set();
        const channelName = 'lavbe-consent-revoked';
        let generation = 0;
        let allowed = {};
        let cmpRequested = false;
        let tcfRegistered = false;
        let tcfAds = false;
        const cmp = {};

        function permitted(purpose) {
            return !revoked.has(purpose) && allowed[purpose] === true
                && document.visibilityState === 'visible' && navigator.onLine !== false;
        }
        function active(purpose) {
            return permitted(purpose) && cmp[purpose] === true;
        }
        function notify() {
            for (const [purpose, handler] of listeners) handler(active(purpose), revoked.has(purpose));
        }
        function revoke(purpose) {
            if (!purposes.includes(purpose) || revoked.has(purpose)) return;
            revoked.add(purpose);
            notify();
        }
        function withdraw(purpose) {
            revoke(purpose);
            try {
                const channel = new BroadcastChannel(channelName);
                channel.postMessage(purpose);
                channel.close();
            } catch { /* Storage fallback below. */ }
            try {
                localStorage.setItem(channelName, purpose);
                localStorage.removeItem(channelName);
            } catch { /* Storage may be blocked. */ }
        }
        function cmpChoice(purpose, accepted) {
            const wasGranted = cmp[purpose];
            cmp[purpose] = accepted;
            if (wasGranted && !accepted) withdraw(purpose);
        }
        function updateCmp() {
            if (googleCmp) {
                // Lavbe's explicit analytics choice is independent of the advertising CMP.
                cmpChoice('analytics', true);
                cmpChoice('ads', tcfAds);
                notify();
                return;
            }
            const choice = window.Cookiebot?.consent;
            const explicit = choice?.method === 'explicit';
            cmpChoice('analytics', explicit && choice.statistics === true);
            cmpChoice('ads', explicit && choice.marketing === true && tcfAds);
            notify();
        }
        function adsAllowed(data) {
            if (data?.cmpId !== (googleCmp ? 300 : 134) || data.cmpStatus !== 'loaded'
                || !['tcloaded', 'useractioncomplete'].includes(data.eventStatus)) return false;
            if (data.gdprApplies === false) return true;
            // TCF publisher restrictions are also evaluated by the ad provider.
            const google = 755;
            const vendor = data.vendor;
            const consent = data.purpose?.consents;
            return data.gdprApplies === true && typeof data.tcString === 'string' && data.tcString.length > 0
                && vendor?.disclosedVendors?.[google] === true && vendor.consents?.[google] === true
                && [1, 3, 4].every(id => consent?.[id] === true)
                && [2, 7, 9, 10].every(id => consent[id] === true
                    || (vendor.legitimateInterests?.[google] === true && data.purpose.legitimateInterests?.[id] === true));
        }
        function bindCmp() {
            const button = document.querySelector('[data-cmp-renew]');
            if (button && googleCmp && typeof window.googlefc?.showRevocationMessage === 'function') {
                button.hidden = false;
                button.onclick = () => window.googlefc.showRevocationMessage();
            } else if (button && !googleCmp && typeof window.Cookiebot?.renew === 'function') {
                button.hidden = false;
                button.onclick = () => window.Cookiebot.renew();
            }
            if (cmpRequested && !tcfRegistered && typeof window.__tcfapi === 'function') {
                tcfRegistered = true;
                try {
                    window.__tcfapi('addEventListener', 2, (data, success) => {
                        tcfAds = success === true && adsAllowed(data);
                        updateCmp();
                    });
                } catch { tcfAds = false; }
            }
            updateCmp();
        }
        function loadCmp() {
            if (cmpRequested) return;
            cmpRequested = true;
            if (googleCmp) {
                // The eligible unit loads the AdSense tag. Queue before attaching it.
                window.googlefc = window.googlefc || {};
                window.googlefc.callbackQueue = window.googlefc.callbackQueue || [];
                window.googlefc.callbackQueue.push({ CONSENT_API_READY: bindCmp });
                return;
            }
            @if(config('external_tags.provider') === 'cookiebot')
            window.gtag_enable_tcf_support = true;
            for (const name of ['CookiebotOnConsentReady', 'CookiebotOnAccept', 'CookiebotOnDecline']) {
                window.addEventListener(name, bindCmp);
            }
            const script = document.createElement('script');
            script.id = 'Cookiebot';
            script.src = 'https://consent.cookiebot.com/uc.js';
            script.dataset.cbid = {{ \Illuminate\Support\Js::from(config('external_tags.cookiebot_domain_group')) }};
            script.dataset.framework = 'TCF';
            script.async = true;
            script.referrerPolicy = 'no-referrer';
            script.onload = bindCmp;
            document.head.appendChild(script);
            @endif
        }
        function pause() {
            generation++;
            allowed = {};
            notify();
        }
        async function refresh() {
            pause();
            if (document.visibilityState !== 'visible' || navigator.onLine === false) return;
            const current = generation;
            try {
                const response = await fetch({{ \Illuminate\Support\Js::from(route('external-consent.check', ['locale' => request()->route('locale')], false)) }}, {
                    mode: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer'
                });
                if (!response.ok) return;
                const state = await response.json();
                if (generation !== current || !state) return;
                allowed = state;
                for (const key of purposes) if (state[key] !== true) revoked.add(key);
                if (!googleCmp && purposes.some(permitted)) loadCmp();
                updateCmp();
            } catch {
                // A later foreground or reconnect can retry. Never grant permission on a failed check.
            }
        }
        window.lavbeConsent = {
            active,
            canLoadAdScript: () => googleCmp ? permitted('ads') : active('ads'),
            prepareAdScript: loadCmp,
            watch(purpose, handler) {
                listeners.set(purpose, handler);
                handler(active(purpose), revoked.has(purpose));
            },
        };
        try {
            const channel = new BroadcastChannel(channelName);
            channel.onmessage = event => revoke(event.data);
        } catch { /* Storage events and server revalidation also cover older browsers. */ }
        window.addEventListener('storage', event => {
            if (event.key === channelName) revoke(event.newValue);
        });
        document.addEventListener('visibilitychange', refresh);
        window.addEventListener('offline', pause);
        window.addEventListener('online', refresh);
        window.addEventListener('pagehide', pause);
        window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
        document.addEventListener('DOMContentLoaded', bindCmp, { once: true });
        refresh();
    })();
</script>
@endonce
