import { engines, framePolicy, measurementOrigin } from "./measurement-frame";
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
    const frame = framePolicy(c);
    if (frame) return frame;
    const state =
        c.res.status === 200 &&
        c.res.headers.get("Content-Type")?.startsWith("text/html")
            ? tags.get(c)
            : undefined;
    const scripts = state ? " 'nonce-" + state.nonce + "'" : "";
    const ads = state?.ads
        ? " https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net https://fundingchoicesmessages.google.com"
        : "";
    return (
        "default-src 'none'; worker-src 'self'; script-src 'self'" +
        scripts +
        (state?.ads || state?.measure
            ? "; frame-src" +
              (state?.measure ? " 'self' " + measurementOrigin : "") +
              ads
            : "") +
        (state?.ads ? "; style-src-attr 'unsafe-inline'" : "") +
        "; style-src 'self'; img-src 'self' data:" +
        ads +
        "; font-src 'self'; connect-src 'self'" +
        ads +
        "; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
    );
}

// This first-party script contains no provider ID, receives no visitor data,
// and is present only where a visitor can withdraw consent.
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

// Only the owner of this document handles trusted interactions. Nothing from
// the private DOM is serialized into the isolated provider frame.
const measure = String.raw`
(() => {
  const own = document.currentScript;
  const { id, code, segment, surface, version, languages, engines } = own.dataset;
  const limited = own.dataset.mode === 'limited';
  if (
    navigator.globalPrivacyControl ||
    navigator.doNotTrack === '1' ||
    location.hash ||
    document.prerendering
  )
    return;
  function source() {
    if (!document.referrer || location.search) return '';
    try {
      const ref = new URL(document.referrer);
      if (ref.username || ref.password || ref.hash || ref.search || ref.pathname !== '/')
        return '';
      return JSON.parse(engines).includes(ref.origin + '/') ? ref.origin + '/' : '';
    } catch {
      return '';
    }
  }
  const channel = 'lavbe-consent-revoked';
  let port,
    clock,
    recheck,
    started = false;
  const visible = () => document.visibilityState === 'visible' && navigator.onLine !== false;
  let active = false,
    stopped = false,
    script,
    generation = 0,
    timer,
    endVisible = false,
    observer;

  function send(name) {
    if (!limited && active && !stopped && visible() && started) port.postMessage({ kind: name });
  }
  function checkEnd() {
    clearTimeout(timer);
    if (!endVisible || !active || !started || !observer || !visible()) return;
    timer = setTimeout(() => {
      if (!endVisible || !active || !visible()) return;
      observer.disconnect();
      observer = undefined;
      send('story_end_visible');
    }, 2000);
  }
  // Only foreground intervals with recent trusted interaction count toward active time.
  let tick,
    activeUntil,
    reading = 0,
    reported = false;
  function stopReading() {
    tick = undefined;
  }
  function countTime(interaction = false) {
    if (reported || !active || !started || stopped || !visible() || !document.hasFocus())
      return stopReading();
    const now = Math.floor(performance.now());
    if (tick !== undefined) {
      // Timer drift is normal. Count elapsed time within the gesture window,
      // but never credit a suspended tab or a discontinuous clock.
      if (now >= tick && now - tick <= 2000) {
        reading += Math.min(now, activeUntil) - tick;
        tick = now < activeUntil ? now : undefined;
      } else stopReading();
    }
    if (interaction) {
      tick = now;
      activeUntil = now + 15000;
    }
    if (reading >= 15000) {
      reported = true;
      send('active_read_15s');
    }
  }
  if (!limited && surface === 'confession' && typeof window.setInterval === 'function') {
    window.addEventListener('blur', stopReading);
    for (const type of ['scroll', 'pointerdown', 'keydown'])
      document.addEventListener(
        type,
        (e) => {
          if (e.isTrusted) countTime(true);
        },
        { passive: true },
      );
    clock = window.setInterval(countTime, 1000);
  }
  function pause() {
    stopReading();
    generation++;
    active = false;
    clearTimeout(recheck);
    if (started) port.postMessage({ kind: 'pause' });
    clearTimeout(timer);
  }
  function suspend() {
    if (stopped) return;
    // A limited frame has already sent its single permitted page view.
    if (limited && started) revoke('analytics');
    else pause();
  }
  document.addEventListener('submit', event => {
    if (event.submitter?.value === 'decline_all') revoke('analytics');
  });
  function revoke(purpose) {
    if (purpose !== 'analytics' || stopped) return;
    stopped = true;
    pause();
    script?.remove();
    observer?.disconnect();
    port?.close();
    clearInterval(clock);
  }
  function activate() {
    if (!active || stopped || !visible() || !port) return;
    if (started) {
      port.postMessage({ kind: 'resume' });
      return;
    }
    started = true;
    port.postMessage({ kind: 'init', id, code, surface, limited, ref: limited ? '' : source() });
    checkEnd();
  }
  function start() {
    script = document.createElement('iframe');
    script.hidden = true;
    const remote = 'credentialless' in script && own.dataset.frameOrigin;
    if (remote) script.credentialless = true;
    script.setAttribute('sandbox', remote ? 'allow-scripts allow-same-origin' : 'allow-scripts');
    script.setAttribute('aria-hidden', 'true');
    script.referrerPolicy = 'no-referrer';
    script.src = (remote || '') + '/' + segment + '/external-consent/frame';
    script.onload = () => {
      if (stopped || port) return;
      const pipe = new MessageChannel();
      port = pipe.port1;
      // Only the opaque fallback requires a wildcard target.
      script.contentWindow.postMessage('lavbe-measure', remote || '*', [pipe.port2]);
      activate();
    };
    if (document.body) document.body.appendChild(script);
    else {
      script = undefined;
      pause();
    }
  }
  async function refresh() {
    if (stopped || (limited && started)) return;
    pause();
    if (!visible()) return;
    const token = generation;
    try {
      const response = await fetch(
        '/' + segment + '/external-consent/check?version=' + version,
        {
          mode: 'same-origin',
          credentials: 'same-origin',
          cache: 'no-store',
          redirect: 'error',
          referrerPolicy: 'no-referrer',
        },
      );
      if (!response.ok) {
        if (token === generation && started) revoke('analytics');
        return;
      }
      const state = await response.json();
      if (stopped || token !== generation || !visible()) return;
      // Do not upgrade a loaded limited frame or downgrade an active grant.
      if (limited ? state?.cookieless !== true || state?.analytics === true :
          state?.analytics !== true || state?.cookieless === true) return revoke('analytics');
      active = true;
      if (!script) start();
      else activate();
      recheck = limited ? setTimeout(() => revoke('analytics'), 15000) : setTimeout(refresh, 60000);
      checkEnd();
    } catch {
      if (token === generation) {
        if (started) revoke('analytics');
        else pause();
      }
    }
  }
  try {
    const bus = new BroadcastChannel(channel);
    bus.onmessage = (event) => revoke(event.data);
  } catch {}
  window.addEventListener('storage', (event) => {
    if (event.key === channel) revoke(event.newValue);
  });
  window.addEventListener('offline', suspend);
  window.addEventListener('online', refresh);
  window.addEventListener('pagehide', suspend);
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) refresh();
  });
  document.addEventListener('visibilitychange', () => visible() ? refresh() : suspend());
  document.addEventListener(
    'DOMContentLoaded',
    () => {
      const end =
        !limited && surface === 'confession' &&
        document.querySelector('.confession-detail .confession-stats');
      if (end && 'IntersectionObserver' in window) {
        observer = new IntersectionObserver(
          ([entry]) => {
            endVisible = entry.intersectionRatio >= 0.5;
            checkEnd();
          },
          { threshold: 0.5 },
        );
        observer.observe(end);
      }
    },
    { once: true },
  );
  document.addEventListener('click', (event) => {
    if (
      surface === 'confession' &&
      event.isTrusted &&
      !event.defaultPrevented &&
      event.target.closest?.('a.recommended-story-link')
    )
      send('next_confession');
  });
  document.addEventListener('submit', (event) => {
    const target = event.submitter?.lang;
    if (
      event.isTrusted &&
      !event.defaultPrevented &&
      event.target.matches('.language-picker') &&
      languages.split(',').includes(target) &&
      target !== code
    )
      send('locale_change');
  });
  if (document.body) refresh();
  else document.addEventListener('DOMContentLoaded', refresh, { once: true });
})();
`;
export function measurementScript(
    c: C,
    l: Language,
    s: Settings,
    surface: "home" | "topic" | "subtopic" | "confession",
    limited: boolean,
) {
    if (!publicAnalytics(c) || !s.ga4_enabled || !s.ga4_measurement_id) return;
    return (
        <script
            nonce={permit(c, true)}
            data-id={s.ga4_measurement_id}
            data-mode={limited ? "limited" : "full"}
            data-code={l.code}
            data-segment={l.segment}
            data-origin={productionOrigin}
            data-frame-origin={measurementOrigin}
            data-site={catalog.site}
            data-engines={JSON.stringify(engines)}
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
(() => {
  // The server never sees the fragment. Recheck the address at each async gate.
  const cleanAddress = () => !location.hash && !location.search;
  if (!cleanAddress()) return;
  const own = document.currentScript;
  const { client, slot, mobile, check, version, after, label } = own.dataset;
  const bus = 'lavbe-consent-revoked';
  const request = {
    credentials: 'same-origin',
    mode: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'X-Ad-Version': version },
    referrerPolicy: 'no-referrer',
  };
  const active = () =>
    !closed &&
    cleanAddress() &&
    !document.hidden &&
    navigator.onLine !== false &&
    !navigator.globalPrivacyControl &&
    navigator.doNotTrack !== '1';
  const pending = new AbortController(),
    scripts = [];
  let closed = false,
    near = false,
    started = false,
    loading = false,
    shown = false;
  let box, observer, fill, channel, listener, deadline, retry, confirmation;
  function stop() {
    if (closed) return;
    closed = true;
    clearTimeout(deadline);
    clearTimeout(retry);
    pending.abort();
    observer?.disconnect();
    fill?.disconnect();
    box?.remove();
    channel?.close();
    document.removeEventListener('visibilitychange', start);
    for (const el of scripts) {
      el.onload = el.onerror = null;
      el.remove();
    }
    if (listener != null)
      try {
        window.__tcfapi('removeEventListener', 2, () => {}, listener);
      } catch {}
  }
  function revoke(purpose) {
    if (purpose !== 'ads' || closed) return;
    stop();
    // The first cross-tab signal can precede the cookie update. A reload
    // before the server denies this slot would bootstrap it all over again.
    if (shown) {
      confirmation = new AbortController();
      void confirmWithdrawal(2);
    }
  }
  async function confirmWithdrawal(remaining) {
    try {
      const r = await fetch(check, { ...request, signal: confirmation.signal });
      if (confirmation.signal.aborted) return;
      if (r.status === 404) location.reload();
      else if (r.status === 204 && remaining)
        retry = setTimeout(() => confirmWithdrawal(remaining - 1), 500);
    } catch {}
  }
  try {
    channel = new BroadcastChannel(bus);
    channel.onmessage = (e) => revoke(e.data);
  } catch {}
  window.addEventListener('storage', (e) => {
    if (e.key === bus) revoke(e.newValue);
  });
  function shutdown() {
    stop();
    confirmation?.abort();
    clearTimeout(retry);
  }
  window.addEventListener('hashchange', () => {
    if (!shown && !cleanAddress()) stop();
  });
  window.addEventListener('offline', shutdown, { once: true });
  window.addEventListener('pagehide', shutdown, { once: true });
  async function allowed() {
    if (!active()) return false;
    try {
      const r = await fetch(check, { ...request, signal: pending.signal });
      return active() && r.status === 204;
    } catch {
      return false;
    }
  }
  function load(src, onload) {
    if (!active()) return stop();
    const el = document.createElement('script');
    scripts.push(el);
    el.async = true;
    el.crossOrigin = 'anonymous';
    el.referrerPolicy = 'no-referrer';
    el.nonce = own.nonce;
    el.src = src;
    el.onload = () => {
      if (active()) onload();
      else stop();
    };
    el.onerror = stop;
    document.head.appendChild(el);
  }
  async function show() {
    if (closed || loading) return;
    loading = true;
    if (!(await allowed()) || !active()) return stop();
    const ins = document.createElement('ins');
    ins.className = 'adsbygoogle';
    ins.style.display = 'block';
    ins.dataset.adClient = client;
    ins.dataset.adSlot = matchMedia('(max-width: 767px)').matches && mobile ? mobile : slot;
    ins.dataset.adFormat = 'horizontal';
    ins.dataset.fullWidthResponsive = 'true';
    box.append(ins);
    function checkFill(expired = false) {
      const status = ins.getAttribute('data-ad-status');
      // Missing status alone does not prove the provider left this unit empty.
      if (status === 'unfilled') return stop();
      if (expired && !status && !ins.hasChildNodes() &&
          box.childElementCount === 1 && box.firstElementChild === ins) return stop();
      if (status === 'filled' || status === 'unfill-optimized') {
        if (shown) clearTimeout(deadline);
        fill?.disconnect();
      }
    }
    if (typeof MutationObserver === 'function') {
      fill = new MutationObserver(() => checkFill());
      fill.observe(ins, { attributes: true, attributeFilter: ['data-ad-status'] });
    }
    load(
      'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + client,
      async () => {
        if (!(await allowed()) || !active() || shown) return stop();
        try {
          (window.adsbygoogle = window.adsbygoogle || []).push({});
          shown = true;
          clearTimeout(deadline);
          deadline = setTimeout(() => checkFill(true), 60000);
        } catch {
          stop();
        }
      },
    );
  }
  // The Worker loads only Google's CMP. Keep the TCF checks in sync with
  // external-consent-guard.blade.php, including the vendor disclosure.
  function googleAdsAllowed(tc) {
    if (tc.cmpId !== 300 || tc.cmpStatus !== 'loaded') return false;
    if (tc.gdprApplies === false) return true;
    const google = 755;
    const vendor = tc.vendor;
    const consent = tc.purpose?.consents;
    return tc.gdprApplies === true &&
      typeof tc.tcString === 'string' && tc.tcString.trim().length > 0 &&
      vendor?.disclosedVendors?.[google] === true &&
      vendor.consents?.[google] === true &&
      [1, 3, 4].every(id => consent?.[id] === true) &&
      [2, 7, 9, 10].every(id =>
        consent[id] === true ||
        (vendor.legitimateInterests?.[google] === true &&
          tc.purpose.legitimateInterests?.[id] === true)
      );
  }
  function listen(remaining) {
    if (!active()) return stop();
    // The CMP bootstrap may finish before its API is installed. Only retry
    // finding the API, never the network load or an explicit negative choice.
    if (typeof window.__tcfapi !== 'function') {
      if (!remaining) return stop();
      retry = setTimeout(() => listen(remaining - 1), 250);
      return;
    }
    try {
      window.__tcfapi('addEventListener', 2, (tc, ok) => {
        if (closed) return;
        if (tc?.listenerId != null) listener = tc.listenerId;
        if (ok !== true || !tc || tc.cmpStatus === 'error') return stop();
        if (!['tcloaded', 'useractioncomplete'].includes(tc.eventStatus)) {
          // A pending first decision may resolve before the deadline. Never
          // finish an in-flight placement on an earlier decision.
          if (loading) stop();
          return;
        }
        if (!googleAdsAllowed(tc)) return stop();
        void show();
      });
    } catch {
      stop();
    }
  }
  async function start() {
    if (!near || closed || started || document.hidden) return;
    started = true;
    observer.disconnect();
    deadline = setTimeout(stop, 60000);
    if (!(await allowed()) || !active()) return stop();
    load('https://fundingchoicesmessages.google.com/i/' + client + '?ers=1', () => listen(20));
  }
  document.addEventListener(
    'DOMContentLoaded',
    () => {
      const anchor = document.querySelectorAll('.story-card')[Number(after) - 1];
      if (!anchor || closed || !('IntersectionObserver' in window)) return;
      box = document.createElement('aside');
      box.setAttribute('aria-label', label);
      box.className = 'reader-ad';
      box.textContent = label;
      anchor.after(box);
      document.addEventListener('visibilitychange', start);
      observer = new IntersectionObserver(
        (entries) => {
          near = entries.some((e) => e.isIntersecting);
          void start();
        },
        { rootMargin: '240px' },
      );
      observer.observe(box);
    },
    { once: true },
  );
})();
`;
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
