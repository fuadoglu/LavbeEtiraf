@include('components.external-consent-guard')
<aside class="confession-ad-slot" aria-label="{{ __('monetization.ad') }}" data-nosnippet>
    <span aria-hidden="true">{{ __('monetization.ad') }}</span>
    <ins class="adsbygoogle" data-ad-client="{{ $adSlot['client'] }}" data-ad-slot="{{ $adSlot['slot'] }}"></ins>
</aside>
<script>
    (() => {
        const container = document.currentScript.previousElementSibling;
        const unit = container.querySelector('ins');
        const mobile = {{ \Illuminate\Support\Js::from($adSlot['mobile']) }};
        let observer;
        let nearby = !('IntersectionObserver' in window);
        let checking = false;
        let finished = false;
        let script;

        // Collapsing a visible slot could slide a control under a reader’s finger.
        function hideIfBelowFold() {
            if (container.getBoundingClientRect().top >= window.innerHeight) container.hidden = true;
        }

        function stop() {
            finished = true;
            observer?.disconnect();
            document.removeEventListener('visibilitychange', load);
            window.removeEventListener('resize', load);
        }

        async function load() {
            const consent = window.lavbeConsent;
            if (checking || finished || !nearby || container.clientWidth < 250 || !consent?.canLoadAdScript()) return;
            if (script && !consent.active('ads')) return;
            checking = true;
            try {
                const permission = await fetch({{ \Illuminate\Support\Js::from($adSlot['check']) }}, {
                    mode: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
                    headers: { 'X-Ad-Version': {{ \Illuminate\Support\Js::from($adSlot['version']) }} }
                });
                if (permission.status !== 204) {
                    stop();
                    hideIfBelowFold();
                    return;
                }
            } catch {
                stop();
                hideIfBelowFold();
                return;
            } finally {
                checking = false;
            }
            if (finished || !nearby || !consent.canLoadAdScript() || container.clientWidth < 250) return;
            if (!script) {
                consent.prepareAdScript();
                attachScript();
                // Google publishes its CMP via this tag. Wait for TCF, then recheck the slot.
                if (!consent.active('ads')) return;
            }
            if (finished || !consent.active('ads')) return;
            stop();
            if (mobile && window.matchMedia('(max-width: 47.99rem)').matches) {
                unit.dataset.adSlot = mobile;
            }
            (window.adsbygoogle = window.adsbygoogle || []).push({});
        }

        function attachScript() {
            script = document.createElement('script');
            script.async = true;
            script.crossOrigin = 'anonymous';
            script.referrerPolicy = 'no-referrer';
            script.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client={{ urlencode($adSlot['client']) }}';
            const result = new MutationObserver(() => {
                if (unit.dataset.adStatus === 'unfilled') hideIfBelowFold();
                result.disconnect();
            });
            result.observe(unit, { attributes: true, attributeFilter: ['data-ad-status'] });
            script.onerror = () => {
                stop();
                result.disconnect();
                hideIfBelowFold();
            };
            document.head.appendChild(script);
        }

        if (!nearby) {
            observer = new IntersectionObserver(([entry]) => {
                nearby = entry.isIntersecting;
                load();
            }, { rootMargin: '300px 0px' });
            observer.observe(container);
        }
        document.addEventListener('visibilitychange', load);
        window.addEventListener('resize', load);
        window.lavbeConsent?.watch('ads', (enabled, revoked) => {
            if (revoked) {
                stop();
                script?.remove();
                unit.remove();
                hideIfBelowFold();
            } else {
                load();
            }
        });
    })();
</script>
