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
        let requested = false;
        let script;

        // Collapsing a visible slot could slide a control under a reader’s finger.
        function hideIfBelowFold() {
            if (container.getBoundingClientRect().top >= window.innerHeight) container.hidden = true;
        }

        async function load() {
            if (requested || !nearby || !window.lavbeConsent?.active('ads') || container.clientWidth < 250) return;
            requested = true;
            observer?.disconnect();
            document.removeEventListener('visibilitychange', load);
            window.removeEventListener('resize', load);
            try {
                const permission = await fetch({{ \Illuminate\Support\Js::from(route('confessions.ad-check', ['locale' => $localeRecord['segment'], 'publicId' => $confession->public_id], false)) }}, {
                    mode: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
                    headers: { 'X-Ad-Version': {{ \Illuminate\Support\Js::from($adSlot['version']) }} }
                });
                if (permission.status !== 204 || !window.lavbeConsent.active('ads') || container.clientWidth < 250) {
                    hideIfBelowFold();
                    return;
                }
            } catch {
                hideIfBelowFold();
                return;
            }
            if (mobile && window.matchMedia('(max-width: 47.99rem)').matches) {
                unit.dataset.adSlot = mobile;
            }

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
                result.disconnect();
                hideIfBelowFold();
            };
            document.head.appendChild(script);
            (window.adsbygoogle = window.adsbygoogle || []).push({});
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
                observer?.disconnect();
                script?.remove();
                unit.remove();
                hideIfBelowFold();
            } else if (enabled) {
                load();
            }
        });
    })();
</script>
