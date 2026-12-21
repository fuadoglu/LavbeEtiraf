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
const tags = new WeakMap<
    C,
    { nonce: string; measure: boolean; ads?: boolean }
>();
function permit(c: C, measure: boolean) {
    const active = tags.get(c);
    if (active) {
        active.measure ||= measure;
        return active.nonce;
    }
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
    const ads = state?.ads
        ? " https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net https://fundingchoicesmessages.google.com"
        : "";
    return (
        "default-src 'none'; worker-src 'self'; script-src 'self'" +
        scripts +
        (state?.ads
            ? "; frame-src" + ads + "; style-src-attr 'unsafe-inline'"
            : "") +
        "; style-src 'self'; img-src 'self' data:" +
        collectors +
        ads +
        "; font-src 'self'; connect-src 'self'" +
        collectors +
        ads +
        "; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
    );
}

// This first-party script contains no provider ID, receives no visitor data,
// and is present only on the page that handles consent withdrawal.
const withdraw = String.raw`
(() => {
    const channel = 'lavbe-consent-revoked';
    function revoke(purpose) {
        try {
            const bus = new BroadcastChannel(channel);
            bus.postMessage(purpose);
            bus.close();
        } catch {}
        try {
            localStorage.setItem(channel, purpose);
            localStorage.removeItem(channel);
        } catch {}
    }
    const form = document.querySelector('form[data-external-consent="analytics"]');
    const ads=document.querySelector('form[data-external-consent="ads"]');
    if (form?.dataset.declined === '1') revoke('analytics');
    if (ads?.dataset.declined === '1') revoke('ads');
    document.addEventListener('submit', event => {
        const choice = event.submitter?.value;
        if ((event.target === form && choice === 'decline') || choice === 'decline_all') revoke('analytics');
        if ((event.target === ads && choice === 'decline') || choice === 'decline_all') revoke('ads');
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
    // Only foreground intervals with recent trusted interaction count toward active time.
    let lastAction=0, tick=0, reading=0, reported=false;
    function countTime(){
        const now=Date.now();
        if(tick&&active&&visible()&&!stopped&&now-lastAction<=15000&&document.hasFocus())reading+=Math.min(1000,now-tick);
        tick=now;
        if(reading>=15000&&!reported&&active&&visible()&&!stopped){reported=true;send('active_read_15s');}
    }
    if(surface==='confession'&&typeof window.setInterval==='function'){
        for(const type of ['scroll','pointerdown','keydown'])document.addEventListener(type,e=>{if(e.isTrusted&&active&&visible())lastAction=Date.now();},{passive:true});
        window.setInterval(countTime,1000);
    }
    function pause() {
        tick=0;lastAction=0;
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

// A separate, default-off release gate requires operator confirmation of both
// publisher and certified CMP. No external requests occur before site consent.
const adSource = String.raw`
(()=>{
 const own=document.currentScript;
 const {client,slot,mobile,check,version,after,label}=own.dataset;
 const bus='lavbe-consent-revoked';
 let closed=false,box,observer,rendered=false;
 const revoke=purpose=>{
   if(purpose!=='ads'||closed)return;
   closed=true;observer?.disconnect();box?.remove();
   if(rendered)location.reload();
 };
 try{new BroadcastChannel(bus).onmessage=e=>revoke(e.data)}catch{}
 window.addEventListener('storage',e=>{if(e.key===bus)revoke(e.newValue)});
 window.addEventListener('pagehide',()=>{closed=true;box?.remove();observer?.disconnect()});
 async function allowed(){
   if(closed||document.hidden||navigator.globalPrivacyControl||navigator.doNotTrack==='1')return false;
   try{
    const r=await fetch(check,{credentials:'same-origin',mode:'same-origin',cache:'no-store',redirect:'error',headers:{'X-Ad-Version':version},referrerPolicy:'no-referrer'});
    return !closed&&!document.hidden&&r.status===204;
   }catch{return false;}
 }
 function load(src,onload){
   const el=document.createElement('script');
   el.async=true;el.crossOrigin='anonymous';el.referrerPolicy='no-referrer';el.nonce=own.nonce;el.src=src;el.onload=onload;
   el.onerror=()=>{if(!rendered)box?.remove()};document.head.appendChild(el);
 }
 async function show(){
  if(rendered||!await allowed()||rendered)return;
  rendered=true;
  const ins=document.createElement('ins');
  ins.className='adsbygoogle';ins.style.display='block';
  ins.dataset.adClient=client;
  ins.dataset.adSlot=matchMedia('(max-width: 767px)').matches&&mobile?mobile:slot;
  ins.dataset.adFormat='horizontal';ins.dataset.fullWidthResponsive='true';
  box.append(ins);
  load('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client='+client,()=>{
   if(!closed)(window.adsbygoogle=window.adsbygoogle||[]).push({});
  });
 }
 async function start(){
   if(!await allowed())return;
   load('https://fundingchoicesmessages.google.com/i/'+client+'?ers=1',()=>{
     if(closed||typeof window.__tcfapi!=='function')return;
     window.__tcfapi('addEventListener',2,(tc,ok)=>{
      if(!ok||!tc||!['tcloaded','useractioncomplete'].includes(tc.eventStatus))return;
      if(tc.gdprApplies===false||(tc.gdprApplies===true&&tc.purpose?.consents?.[1]&&tc.vendor?.consents?.[755]))void show();
      else revoke('ads');
     });
   });
 }
 document.addEventListener('DOMContentLoaded',()=>{
   const anchor=document.querySelectorAll('.story-card')[Number(after)-1];
   if(!anchor||closed||!('IntersectionObserver' in window))return;
   box=document.createElement('aside');box.setAttribute('aria-label',label);box.className='reader-ad';box.textContent=label;
   anchor.after(box);
   observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){observer.disconnect();void start()}},{rootMargin:'240px'});
   observer.observe(box);
 },{once:true});
})();`;
export function placementScript(
    c: C,
    l: Language,
    s: Settings,
    surface: "home" | "topic",
    version: string,
    check: string,
) {
    if (!publicAnalytics(c) || !c.env.SERVICES?.ads || !s.ads_enabled) return;
    const nonce = permit(c, false);
    tags.get(c)!.ads = true;
    return (
        <script
            nonce={nonce}
            data-client={s.adsense_client_id}
            data-slot={s[`${surface}_slot_id`]}
            data-mobile={s[`mobile_${surface}_slot_id`] ?? ""}
            data-version={version}
            data-check={check}
            data-after={catalog.staff.feedAfter}
            data-label={l.telemetry.ad}
        >
            {raw(adSource)}
        </script>
    );
}
