@php($measurementId ??= app(\App\Support\Analytics\ExternalTags::class)->analytics(request()))
@if($measurementId)
    <script>
        window.dataLayer = window.dataLayer || [];
        function gtag(){dataLayer.push(arguments);}
        (() => {
            const context = {
                content_locale: {{ \Illuminate\Support\Js::from(app()->getLocale()) }},
                page_type: {{ \Illuminate\Support\Js::from($pageType) }},
                page_location: {{ \Illuminate\Support\Js::from(rtrim(config('app.url'), '/').'/'.request()->route('locale').'/'.($pageType === 'confession' ? 'confession' : ($pageType === 'topic' ? 'topics' : '')) ) }},
                page_title: {{ \Illuminate\Support\Js::from(config('app.name')) }},
                page_referrer: ''
            };
            const languages = {{ \Illuminate\Support\Js::from(array_column(app(\App\Support\Lavbe\LocaleRegistry::class)->all(), 'code')) }};
            gtag('consent', 'default', {
                analytics_storage: 'denied', ad_storage: 'denied',
                ad_user_data: 'denied', ad_personalization: 'denied'
            });
            gtag('consent', 'update', { analytics_storage: 'granted' });
            gtag('set', 'ads_data_redaction', true);
            gtag('js', new Date());
            gtag('config', {{ \Illuminate\Support\Js::from($measurementId) }}, {
                ...context, send_page_view: false, ignore_referrer: true, allow_google_signals: false, allow_ad_personalization_signals: false
            });
            gtag('event', 'page_view', context);
            @if($pageType === 'confession')
            document.addEventListener('DOMContentLoaded', () => {
                const end = document.querySelector('.confession-detail .confession-stats');
                if (!end || !('IntersectionObserver' in window)) return;
                let visible = false;
                let timer;
                function check() {
                    clearTimeout(timer);
                    if (!visible || document.visibilityState !== 'visible') return;
                    timer = setTimeout(() => {
                        observer.disconnect();
                        document.removeEventListener('visibilitychange', check);
                        gtag('event', 'story_end_visible', context);
                    }, 2000);
                }
                const observer = new IntersectionObserver(([entry]) => {
                    visible = entry.intersectionRatio >= 0.5;
                    check();
                }, { threshold: 0.5 });
                observer.observe(end);
                document.addEventListener('visibilitychange', check);
            }, { once: true });
            @endif
            document.addEventListener('click', event => {
                if (event.isTrusted && !event.defaultPrevented && event.target.closest('a.recommended-story-link')) {
                    gtag('event', 'next_confession', context);
                }
            });
            document.addEventListener('submit', event => {
                const target = event.submitter?.lang;
                if (event.isTrusted && !event.defaultPrevented && event.target.matches('.language-picker')
                    && languages.includes(target) && target !== context.content_locale) {
                    gtag('event', 'locale_change', { ...context, target_locale: target });
                }
            });
        })();
    </script>
    <script async src="https://www.googletagmanager.com/gtag/js?id={{ urlencode($measurementId) }}" referrerpolicy="no-referrer"></script>
@endif
