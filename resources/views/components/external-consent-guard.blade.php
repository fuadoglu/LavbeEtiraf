@once
<script>
    (() => {
        const purposes = ['analytics', 'ads'];
        const listeners = new Map();
        const revoked = new Set();
        const channelName = 'lavbe-consent-revoked';
        let generation = 0;
        let allowed = {};

        function active(purpose) {
            return !revoked.has(purpose) && allowed[purpose] === true
                && document.visibilityState === 'visible' && navigator.onLine !== false;
        }
        function notify() {
            for (const [purpose, handler] of listeners) handler(active(purpose), revoked.has(purpose));
        }
        function revoke(purpose) {
            if (!purposes.includes(purpose) || revoked.has(purpose)) return;
            revoked.add(purpose);
            notify();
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
                notify();
            } catch {
                // A later foreground or reconnect can retry. Never grant permission on a failed check.
            }
        }
        window.lavbeConsent = {
            active,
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
        refresh();
    })();
</script>
@endonce
