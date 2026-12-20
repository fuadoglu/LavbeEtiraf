import { raw } from "hono/html";
import catalog from "../.generated/catalog.json";
import { publicRequest, productionOrigin } from "./workspace-runtime";
import type { Settings } from "./ads-check";
import type { Language } from "./data";
import type { ReaderContext as C } from "./grants";

export function publicAnalytics(c: C) {
    return (
        c.env.PUBLIC_ANALYTICS === true &&
        publicRequest(c.env, new URL(c.req.url).origin)
    );
}

// Only an eligible HTML response can create a nonce. Revalidation and
// cookie settings never acquire a Google script or network permission.
const tags = new WeakMap<C, { nonce: string; measure: boolean }>();
function permit(c: C, measure: boolean) {
    const nonce = btoa(
        String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24))),
    );
    tags.set(c, { nonce, measure });
    c.header("Cache-Control", "private, no-store");
    return nonce;
}
export function measurementPolicy(c: C) {
    const state =
        c.res.status === 200 &&
        c.res.headers.get("Content-Type")?.startsWith("text/html")
            ? tags.get(c)
            : undefined;
    const scripts = state ? " 'nonce-" + state.nonce + "'" : "";
    const collectors = state?.measure
        ? " https://*.google-analytics.com https://analytics.google.com"
        : "";
    return (
        "default-src 'none'; worker-src 'self'; script-src 'self'" +
        scripts +
        "; style-src 'self'; img-src 'self' data:" +
        collectors +
        "; font-src 'self'; connect-src 'self'" +
        collectors +
        "; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
    );
}

// This first-party script contains no provider ID, receives no visitor data,
// and is present only on the page that handles consent withdrawal.
const withdraw = String.raw`
(() => {
    const channel = 'lavbe-consent-revoked';
    function revoke() {
        try {
            const bus = new BroadcastChannel(channel);
            bus.postMessage('analytics');
            bus.close();
        } catch {}
        try {
            localStorage.setItem(channel, 'analytics');
            localStorage.removeItem(channel);
        } catch {}
    }
    const form = document.querySelector('form[data-external-consent="analytics"]');
    if (form?.dataset.declined === '1') revoke();
    document.addEventListener('submit', event => {
        const choice = event.submitter?.value;
        if ((event.target === form && choice === 'decline') || choice === 'decline_all') revoke();
    });
})();
`;
export function withdrawalScript(c: C) {
    if (!publicAnalytics(c)) return null;
    return <script nonce={permit(c, false)}>{raw(withdraw)}</script>;
}

// All dynamic values live in escaped attributes. Never read the visitor's
// URL, title, referrer, selected text, link targets or form field values.
const measure = String.raw`
(() => {
    const own = document.currentScript;
    const {id, code, segment, surface, site, origin, version, languages} = own.dataset;
    const context = {
        page_location: origin + '/' + segment + '/' + ({home:'',topic:'topics',confession:'confession'})[surface],
        page_title: site, page_referrer:'', content_locale:code, page_type:surface
    };
    const channel='lavbe-consent-revoked';
    const block='ga-disable-'+id;
    const visible=()=>document.visibilityState==='visible' && navigator.onLine!==false;
    let active=false, stopped=false, script, generation=0, timer, endVisible=false, observer;
    function gtag() { window.dataLayer.push(arguments); }
    function send(name, extra) {
        if (active && !stopped && visible()) gtag('event',name,{...context,...extra});
    }
    function checkEnd() {
        clearTimeout(timer);
        if (!endVisible || !active || !observer || !visible()) return;
        timer=setTimeout(()=>{
            if (!endVisible || !active || !visible()) return;
            observer.disconnect();
            observer=undefined;
            send('story_end_visible');
        },2000);
    }
    function pause() {
        generation++;
        active=false;
        window[block]=true;
        clearTimeout(timer);
    }
    function revoke(purpose) {
        if (purpose !== 'analytics' || stopped) return;
        stopped=true;
        pause();
        script?.remove();
        observer?.disconnect();
        if (window.dataLayer) window.dataLayer.length=0;
    }
    function start() {
        window.dataLayer=window.dataLayer||[];
        gtag('consent','default',{analytics_storage:'denied',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'});
        gtag('consent','update',{analytics_storage:'granted'});
        gtag('set','ads_data_redaction',true);
        gtag('set',context);
        gtag('js',new Date());
        gtag('config',id,{...context,send_page_view:false,ignore_referrer:true,allow_google_signals:false,allow_ad_personalization_signals:false});
        send('page_view');
        script=document.createElement('script');
        script.async=true;
        script.nonce=own.nonce;
        script.referrerPolicy='no-referrer';
        script.src='https://www.googletagmanager.com/gtag/js?id='+encodeURIComponent(id);
        document.head.appendChild(script);
    }
    async function refresh() {
        pause();
        if (stopped || !visible()) return;
        const token=generation;
        try {
            const response=await fetch('/'+segment+'/external-consent/check?version='+version,{
                mode:'same-origin', credentials:'same-origin', cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'
            });
            if (!response.ok) return;
            const state=await response.json();
            if (stopped || token!==generation || !visible()) return;
            if (state?.analytics !== true) return revoke('analytics');
            active=true;
            window[block]=false;
            if(!script) start();
            checkEnd();
        } catch { if(token===generation) pause(); }
    }
    try {
        const bus=new BroadcastChannel(channel);
        bus.onmessage=event=>revoke(event.data);
    } catch {}
    window.addEventListener('storage',event=>{if(event.key===channel) revoke(event.newValue);});
    window.addEventListener('offline',pause);
    window.addEventListener('online',refresh);
    window.addEventListener('pagehide',pause);
    window.addEventListener('pageshow',event=>{if(event.persisted)refresh();});
    document.addEventListener('visibilitychange',refresh);
    document.addEventListener('DOMContentLoaded',()=>{
        const end=surface==='confession' && document.querySelector('.confession-detail .confession-stats');
        if(end && 'IntersectionObserver' in window) {
            observer=new IntersectionObserver(([entry])=>{
                endVisible=entry.intersectionRatio>=0.5;
                checkEnd();
            },{threshold:0.5});
            observer.observe(end);
        }
    },{once:true});
    document.addEventListener('click',event=>{
        if (surface==='confession' && event.isTrusted && !event.defaultPrevented && event.target.closest?.('a.recommended-story-link')) send('next_confession');
    });
    document.addEventListener('submit',event=>{
        const target=event.submitter?.lang;
        if (event.isTrusted && !event.defaultPrevented && event.target.matches('.language-picker') && languages.split(',').includes(target) && target!==code) send('locale_change',{target_locale:target});
    });
    refresh();
})();
`;
export function measurementScript(
    c: C,
    l: Language,
    s: Settings,
    surface: "home" | "topic" | "confession",
) {
    if (!publicAnalytics(c) || !s.ga4_enabled || !s.ga4_measurement_id) return;
    return (
        <script
            nonce={permit(c, true)}
            data-id={s.ga4_measurement_id}
            data-code={l.code}
            data-segment={l.segment}
            data-origin={productionOrigin}
            data-site={catalog.site}
            data-surface={surface}
            data-version={s.lock_version}
            data-languages={catalog.languages
                .map((item) => item.code)
                .join(",")}
        >
            {raw(measure)}
        </script>
    );
}
