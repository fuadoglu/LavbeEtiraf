import { productionOrigin } from "./workspace-runtime";
import type { ReaderContext as C } from "./grants";

// Both sandbox layers omit allow-same-origin. A URL document (not srcdoc)
// avoids inheriting the article's baseURI. It has no forms or reader data.
const isolated = String.raw`
(() => {
  const own = document.currentScript;
  const origin = own.dataset.origin;
  if (window === parent) return;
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
        const suffix = {
          home: '',
          topic: 'topics',
          subtopic: 'subtopic',
          confession: 'confession',
        }[m.surface];
        const ref = JSON.parse(own.dataset.engines).includes(m.ref) ? m.ref : '';
        fields = {
          page_location: origin + '/' + own.dataset.segment + '/' + suffix,
          page_referrer: ref,
          page_title: own.dataset.site,
          content_locale: m.code,
          page_type: m.surface,
        };
        // Opaque documents throw on cookie access. Present an empty,
        // non-writable cookie jar to the tag without relaxing either sandbox.
        Object.defineProperty(document, 'cookie', {
          get: () => '',
          set: () => {},
        });
        window.dataLayer = [];
        window['ga-disable-' + id] = blocked = false;
        // Consent to measurement has already been checked by the parent.
        // It does not grant persistent storage inside the frame.
        tag('consent', 'default', {
          analytics_storage: 'denied',
          ad_storage: 'denied',
          ad_user_data: 'denied',
          ad_personalization: 'denied',
        });
        tag('set', 'ads_data_redaction', true);
        tag('set', fields);
        tag('js', new Date());
        tag('config', id, {
          ...fields,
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
    const nonce = btoa(
        String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24))),
    );
    frames.set(
        c,
        "sandbox allow-scripts; default-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'; script-src 'nonce-" +
            nonce +
            "'; connect-src https://*.google-analytics.com https://analytics.google.com; img-src https://*.google-analytics.com https://analytics.google.com",
    );
    const attr = (s: string) =>
        s
            .replaceAll("&", "&amp;")
            .replaceAll('"', "&quot;")
            .replaceAll("<", "&lt;");
    return c.html(
        '<!doctype html><html><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>' +
            attr(site) +
            '</title></head><body><script nonce="' +
            nonce +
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
            "</script></body></html>",
    );
}
