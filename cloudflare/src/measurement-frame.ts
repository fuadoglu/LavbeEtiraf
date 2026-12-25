import { productionOrigin } from "./workspace-runtime";
import type { ReaderContext as C } from "./grants";

// The alias has no application pages. Only an ephemeral, credentialless
// document on this distinct origin can opt in to the in-memory mode.
export const measurementOrigin = productionOrigin.replace(
    "https://",
    "https://www.",
);
const isolated = String.raw`
(() => {
  const own = document.currentScript;
  const origin = own.dataset.origin;
  if (window === parent) return;
  const memory = own.dataset.frameOrigin !== undefined;
  if (memory && (
    window.credentialless !== true ||
    window.origin !== own.dataset.frameOrigin ||
    window.origin === origin
  )) return;
  function connect(e) {
    if (
      e.source !== parent ||
      e.origin !== origin ||
      e.data !== 'lavbe-measure' ||
      e.ports.length !== 1
    )
      return;
    window.removeEventListener('message', connect);
    const port = e.ports[0];
    let id,
      fields,
      limited = true,
      blocked = true;
    const sent = new Set();
    const tag = function () {
      window.dataLayer.push(arguments);
    };
    port.onmessage = ({ data: m }) => {
      if (!m) return;
      if (m.kind === 'init' && !id) {
        if (
          !/^G-[A-Z0-9]{6,20}$/.test(m.id) ||
          !['home', 'topic', 'subtopic', 'confession'].includes(m.surface) ||
          m.code !== own.dataset.code
        )
          return;
        id = m.id;
        limited = m.limited !== false;
        const suffix = {
          home: '',
          topic: 'topics',
          subtopic: 'subtopic',
          confession: 'confession',
        }[m.surface];
        const ref = !limited && JSON.parse(own.dataset.engines).includes(m.ref) ? m.ref : '';
        fields = {
          page_location: origin + '/' + own.dataset.segment + '/' + suffix,
          page_referrer: ref,
          page_title: own.dataset.site,
          content_locale: m.code,
          page_type: m.surface,
        };
        // Never access the browser cookie jar. Only the two analytics
        // values can survive in RAM until this frame is destroyed.
        const values = new Map();
        const names = ['_ga', '_ga_' + id.slice(2)];
        Object.defineProperty(document, 'cookie', {
          get: () => [...values.values()].join('; '),
          set: (raw) => {
            if (limited || !memory || typeof raw !== 'string') return;
            const pair = raw.split(';', 1)[0];
            const eq = pair.indexOf('=');
            const key = pair.slice(0, eq);
            if (eq < 1 || !names.includes(key) || pair.length > 512) return;
            if (pair === key + '=') values.delete(key);
            else values.set(key, pair);
          },
        });
        window.dataLayer = [];
        window['ga-disable-' + id] = blocked = false;
        // Always establish all four v2 defaults before config. A limited
        // frame cannot upgrade, store identifiers or emit engagement events.
        tag('consent', 'default', {
          analytics_storage: 'denied',
          ad_storage: 'denied',
          ad_user_data: 'denied',
          ad_personalization: 'denied',
        });
        if (memory && !limited) tag('consent', 'update', { analytics_storage: 'granted' });
        tag('set', 'ads_data_redaction', true);
        tag('set', fields);
        tag('js', new Date());
        tag('config', id, {
          ...fields,
          cookie_domain: 'none',
          cookie_update: false,
          send_page_view: false,
          ignore_referrer: !ref,
          allow_google_signals: false,
          allow_ad_personalization_signals: false,
        });
        tag('event', 'page_view', fields);
        const s = document.createElement('script');
        s.async = true;
        s.nonce = own.nonce;
        s.referrerPolicy = 'no-referrer';
        s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(id);
        document.head.appendChild(s);
        return;
      }
      if (!id) return;
      if (m.kind === 'pause' || m.kind === 'resume') {
        window['ga-disable-' + id] = blocked = m.kind === 'pause';
        return;
      }
      if (
        limited ||
        blocked ||
        !['active_read_15s', 'story_end_visible', 'next_confession', 'locale_change'].includes(
          m.kind,
        )
      )
        return;
      if (m.kind !== 'locale_change' && fields.page_type !== 'confession') return;
      if (m.kind === 'story_end_visible' || m.kind === 'active_read_15s') {
        if (sent.has(m.kind)) return;
        sent.add(m.kind);
      }
      tag('event', m.kind, fields);
    };
  }
  window.addEventListener('message', connect);
})();
`;
export const engines = [
    "https://www.google.com/",
    "https://www.google.az/",
    "https://www.google.de/",
    "https://www.google.fr/",
    "https://www.google.co.uk/",
    "https://www.google.co.jp/",
    "https://www.google.co.kr/",
    "https://www.google.com.tr/",
    "https://www.google.com.br/",
    "https://www.bing.com/",
    "https://search.yahoo.com/",
    "https://duckduckgo.com/",
];
const frames = new WeakMap<C, string>();
export const framePolicy = (c: C) => frames.get(c);
export function isolatedFrame(
    c: C,
    segment: string,
    code: string,
    site: string,
) {
    const frame = frameDocument(segment, code, site, false);
    frames.set(c, frame.policy);
    return c.html(frame.html);
}

export function frameDocument(
    segment: string,
    code: string,
    site: string,
    ephemeral: boolean,
) {
    const nonce = btoa(
        String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24))),
    );
    const policy =
        "sandbox allow-scripts" +
        (ephemeral ? " allow-same-origin" : "") +
        "; default-src 'none'; frame-ancestors " +
        (ephemeral ? productionOrigin : "'self'") +
        "; base-uri 'none'; form-action 'none'; script-src 'nonce-" +
        nonce +
        "'; connect-src https://*.google-analytics.com https://analytics.google.com; img-src https://*.google-analytics.com https://analytics.google.com";
    const attr = (s: string) =>
        s
            .replaceAll("&", "&amp;")
            .replaceAll('"', "&quot;")
            .replaceAll("<", "&lt;");
    const html =
        '<!doctype html><html><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>' +
        attr(site) +
        '</title></head><body><script nonce="' +
        nonce +
        (ephemeral ? '" data-frame-origin="' + measurementOrigin : "") +
        '" data-code="' +
        attr(code) +
        '" data-segment="' +
        attr(segment) +
        '" data-site="' +
        attr(site) +
        '" data-origin="' +
        productionOrigin +
        '" data-engines="' +
        attr(JSON.stringify(engines)) +
        '">' +
        isolated +
        "</script></body></html>";
    return { html, policy };
}
