import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

function inlineScript(file, values) {
    const source = readFileSync(new URL('../../resources/views/components/' + file + '.blade.php', import.meta.url), 'utf8');
    return source.match(/<script>([\s\S]*?)<\/script>/)[1]
        .replace(/{{.*?}}/g, () => values.shift())
        .replace(/^[ \t]*@(if|endif).*$/gm, '');
}

function setupAd({ mobile = true, slot = 'mobile', status = 204, consent } = {}) {
    const events = {};
    const unit = { dataset: { adSlot: 'standard' }, remove() { this.removed = true; } };
    const container = { querySelector: () => unit, clientWidth: 320, getBoundingClientRect: () => ({ top: 820 }) };
    const scripts = [];
    const checks = [];
    const window = {
        innerHeight: 720,
        MutationObserver: class {
            constructor(callback) { events.result = callback; }
            observe() {}
            disconnect() { delete events.result; }
        },
        IntersectionObserver: class {
            constructor(callback) { events.observe = (isIntersecting) => callback([{ isIntersecting }]); }
            observe(node) { assert.equal(node, container); }
            disconnect() {}
        },
        addEventListener(name, callback) { events[name] = callback; },
        removeEventListener(name) { delete events[name]; },
        matchMedia() { return { matches: mobile }; },
    };
    const document = {
        currentScript: { previousElementSibling: container }, visibilityState: 'visible',
        createElement() { return { remove() { this.removed = true; } }; }, head: { appendChild(script) { scripts.push(script); } },
        addEventListener: window.addEventListener, removeEventListener: window.removeEventListener,
    };
    window.lavbeConsent = consent ?? consentMock(document);
    async function fetch(url, options) {
        checks.push({url, options});
        if (status === 'offline') throw new Error('offline');
        return { status: Array.isArray(status) ? status.shift() : status };
    }
    const source = inlineScript('story-ad', [JSON.stringify(slot), '"/check"', '"version"', 'synthetic']);
    runInNewContext(source, { window, document, fetch, IntersectionObserver: window.IntersectionObserver, MutationObserver: window.MutationObserver });
    return { events, scripts, checks, document, container, unit, window };
}

test('only one ad starts when a visible slot approaches and the server confirms the current choice', async () => {
    for (const scenario of [{}, { mobile: false }, { slot: null }]) {
        const { events, scripts, checks, document, container, unit, window } = setupAd(scenario);
        events.observe(false);
        document.visibilityState = 'hidden';
        events.observe(true);
        container.clientWidth = 180;
        document.visibilityState = 'visible';
        await events.visibilitychange();
        assert.equal(checks.length, 0);
        container.clientWidth = 320;
        await events.resize();
        events.observe(false);
        events.observe(true);
        assert.equal(checks.length, 1);
        assert.equal(checks[0].options.mode, 'same-origin');
        assert.equal(checks[0].options.cache, 'no-store');
        assert.equal(scripts.length, 1);
        assert.equal(scripts[0].referrerPolicy, 'no-referrer');
        assert.equal(unit.dataset.adSlot, scenario.mobile === false || scenario.slot === null ? 'standard' : 'mobile');
        assert.equal(window.adsbygoogle.length, 1);
    }
});

test('an unsuccessful permission check never appends the provider script', async () => {
    for (const status of [200, 404, 503, 'offline']) {
        const { events, scripts, window } = setupAd({ status });
        events.observe(true);
        await Promise.resolve();
        assert.equal(scripts.length, 0);
        assert.equal(window.adsbygoogle, undefined);
    }
});

test('empty units collapse only if there are no visible controls below them', async () => {
    for (const top of [400, 820]) {
        const { events, container, unit } = setupAd();
        container.getBoundingClientRect = () => ({ top });
        events.observe(true);
        await new Promise(resolve => setImmediate(resolve));
        unit.dataset.adStatus = 'unfilled';
        events.result();
        assert.equal(Boolean(container.hidden), top >= 720);
    }
});

function consentMock(document) {
    let allowed = true;
    let listener;
    return {
        active() { return allowed && document.visibilityState === 'visible'; },
        canLoadAdScript() { return this.active(); },
        prepareAdScript() {},
        watch(purpose, handler) { listener = handler; handler(this.active(), false); },
        revoke() { allowed = false; listener(false, true); },
    };
}

function setupAnalytics() {
    const source = inlineScript('public-analytics', ['"en"', '"confession"', '"https://example.test/en/confession"', '"Example"', '["en"]', '"G-SYNTHETIC"']);
    const events = {};
    const context = {
        document: {
            visibilityState: 'visible',
            createElement() { return { remove() {} }; }, head: { appendChild() {} },
            addEventListener(name, callback) { events[name] = callback; },
            removeEventListener(name) { delete events[name]; },
            querySelector() { return {}; },
        },
        IntersectionObserver: class {
            constructor(callback) { events.observe = (intersectionRatio) => callback([{ intersectionRatio }]); }
            observe() {}
            disconnect() { delete events.observe; }
        },
        setTimeout(callback, ms) { assert.equal(ms, 2000); events.timer = callback; return 1; },
        clearTimeout() { delete events.timer; },
    };
    context.lavbeConsent = consentMock(context.document);
    context.window = context;
    runInNewContext(source, context);
    events.DOMContentLoaded();
    return { events, context };
}

test('the GA4 end-of-story signal requires continuous visibility and fires once', () => {
    const { events, context } = setupAnalytics();
    events.observe(0.45);
    assert.equal(events.timer, undefined);
    events.observe(1);
    context.document.visibilityState = 'hidden';
    events.visibilitychange();
    assert.equal(events.timer, undefined);
    context.document.visibilityState = 'visible';
    events.visibilitychange();
    events.timer();
    assert.equal(events.observe, undefined);
    assert.equal(events.visibilitychange, undefined);
    assert.deepEqual(Array.from(context.dataLayer).filter(item => item[0] === 'event').map(item => item[1]), ['page_view', 'story_end_visible']);
});

test('analytics revocation disables GA4 and suppresses queued timer, click and locale change', () => {
    const { events, context } = setupAnalytics();
    events.observe(1);
    const timer = events.timer;
    context.lavbeConsent.revoke();
    timer();
    events.click({ isTrusted: true, target: { closest: () => true } });
    events.submit({ isTrusted: true, submitter: { lang: 'en' }, target: { matches: () => true } });
    assert.equal(context['ga-disable-G-SYNTHETIC'], true);
    assert.equal(context.dataLayer.length, 0);
});

test('ad withdrawal removes a loaded unit and defeats an in-flight permission check', async () => {
    for (const loaded of [true, false]) {
        const { events, scripts, window, unit } = setupAd();
        events.observe(true);
        if (loaded) await new Promise(resolve => setImmediate(resolve));
        window.lavbeConsent.revoke();
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(scripts.length, loaded ? 1 : 0);
        if (loaded) assert.equal(scripts[0].removed, true);
        assert.equal(unit.removed, true);
    }
});

function setupConsent(google = false) {
    const events = {};
    const add = (name, cb) => { events[name] = cb; };
    const scripts = [];
    const document = {
        visibilityState: 'visible', addEventListener: add,
        createElement() { return { dataset: {} }; }, querySelector() { return null; },
        head: { appendChild(script) { scripts.push(script); } },
    };
    const window = { addEventListener: add };
    const navigator = { onLine: true };
    let channel;
    let reply;
    class BroadcastChannel {
        constructor() { channel = this; }
        postMessage() {}
        close() {}
    }
    const fetch = (url, options) => {
        assert.equal(options.cache, 'no-store');
        return new Promise(resolve => { reply = body => resolve({ ok: true, json: async () => body }); });
    };
    const settle = () => new Promise(resolve => setImmediate(resolve));
    runInNewContext(inlineScript('external-consent-guard', [String(google), '"synthetic"', '"/check"']), { window, document, navigator, fetch, BroadcastChannel });
    const { active } = window.lavbeConsent;
    const both = { analytics: true, ads: true };
    const bind = () => {
        window.Cookiebot = { consent: { statistics: true, marketing: true, method: 'explicit' } };
        window.__tcfapi = (operation, version, callback) => {
            assert.equal(operation, 'addEventListener');
            assert.equal(version, 2);
            events.tcf = callback;
        };
        if (google) window.googlefc.callbackQueue[0].CONSENT_API_READY();
        else scripts[0].onload();
    };
    return { window, events, active, settle, both, bind, scripts, channel, get reply() { return reply; } };
}

test('Google mode accepts a fresh analytics choice alone without requesting an advertising CMP', async () => {
    const api = setupConsent(true);
    assert.equal(api.active('analytics'), false);
    api.reply({analytics: true, ads: false});
    await api.settle();
    assert.equal(api.active('analytics'), true);
    assert.equal(api.active('ads'), false);
    assert.equal(api.window.googlefc, undefined);
    assert.equal(api.scripts.length, 0);
    api.events.pagehide();
    api.events.pageshow({persisted: true});
    assert.equal(api.active('analytics'), false);
    api.reply({analytics: false, ads: false});
    await api.settle();
    assert.equal(api.active('analytics'), false);
});

test('Google CMP loads on an eligible slot only, requires the correct TCF signal and rechecks before pushing once', async () => {
    for (const status of [[204, 204], [204, 404], [404]]) {
        const [first, second] = status;
        const api = setupConsent(true);
        const ad = setupAd({consent: api.window.lavbeConsent, status});
        ad.events.observe(true);
        assert.equal(ad.checks.length, 0);
        api.reply(api.both);
        await api.settle();
        assert.equal(ad.scripts.length, first === 204 ? 1 : 0);
        assert.equal(ad.window.adsbygoogle, undefined);
        if (first !== 204) {
            assert.equal(api.window.googlefc, undefined);
            continue;
        }
        api.bind();
        const signal = {
            cmpId: 300, cmpStatus: 'loaded', eventStatus: 'tcloaded', gdprApplies: true, tcString: 'example',
            vendor: { disclosedVendors: {755: true}, consents: {755: true} },
            purpose: { consents: {1: true, 2: true, 3: true, 4: true, 7: true, 9: true, 10: true} },
        };
        for (const overrides of [{cmpId: 134}, {gdprApplies: undefined}, {eventStatus: 'cmpuishown'}, {vendor: {}}, {purpose: {}}]) {
            api.events.tcf({...signal, ...overrides}, true);
            assert.equal(api.active('ads'), false);
            assert.equal(api.active('analytics'), true);
            assert.equal(ad.checks.length, 1);
        }
        api.events.tcf(signal, true);
        api.events.tcf(signal, true);
        await api.settle();
        assert.equal(ad.checks.length, 2);
        assert.equal(ad.scripts.length, 1);
        assert.equal(ad.window.adsbygoogle?.length ?? 0, second === 204 ? 1 : 0);
        api.events.tcf({...signal, purpose: {}}, true);
        assert.equal(ad.unit.removed, true);
        assert.equal(api.active('analytics'), true);
    }
});

test('withdrawing local permission while Google is loading defeats subsequent callbacks', async () => {
    const api = setupConsent(true);
    const ad = setupAd({consent: api.window.lavbeConsent});
    api.reply({analytics: false, ads: true});
    await api.settle();
    assert.equal(ad.scripts.length, 0);
    ad.events.observe(true);
    await api.settle();
    api.channel.onmessage({data: 'ads'});
    api.bind();
    api.events.tcf({cmpId: 300, gdprApplies: false, eventStatus: 'tcloaded', cmpStatus: 'loaded'}, true);
    await api.settle();
    assert.equal(ad.scripts[0].removed, true);
    assert.equal(ad.window.adsbygoogle, undefined);
    assert.equal(api.active('analytics'), false);
});

test('stale permissions cannot override revocation on broadcast, storage, reconnect or history restoration', async () => {
    const api = setupConsent();
    const { events, active, settle, both, channel } = api;
    assert.equal(active('ads'), false);
    api.reply(both);
    await settle();
    api.bind();
    events.tcf({ cmpId: 134, cmpStatus: 'loaded', gdprApplies: false, eventStatus: 'tcloaded' }, true);
    assert.equal(active('analytics'), true);
    events.pagehide();
    events.pageshow({ persisted: true });
    assert.equal(active('analytics'), false);
    channel.onmessage({ data: 'analytics' });
    api.reply(both);
    await settle();
    assert.equal(active('analytics'), false);
    assert.equal(active('ads'), true);
    events.offline();
    assert.equal(active('ads'), false);
    events.online();
    const stale = api.reply;
    events.visibilitychange();
    stale(both);
    await settle();
    assert.equal(active('ads'), false);
    api.reply(both);
    await settle();
    assert.equal(active('ads'), true);
    events.storage({ key: 'lavbe-consent-revoked', newValue: 'ads' });
    assert.equal(active('ads'), false);
});

test('pending, incomplete or untrusted CMP signals never authorise a Google ad, and withdrawal is sticky', async () => {
    const api = setupConsent();
    const { events, active, both, window, settle, scripts } = api;
    assert.equal(scripts.length, 0);
    api.reply(both);
    await settle();
    assert.equal(active('analytics'), false);
    assert.equal(active('ads'), false);
    assert.equal(scripts[0].dataset.framework, 'TCF');
    assert.equal(scripts[0].referrerPolicy, 'no-referrer');
    api.bind();
    assert.equal(active('analytics'), true);
    const data = {
        cmpId: 134, cmpStatus: 'loaded', eventStatus: 'useractioncomplete', tcString: 'synthetic', gdprApplies: true,
        vendor: { disclosedVendors: {755: true}, consents: {755: true}, legitimateInterests: {755: true} },
        purpose: { consents: {1: true, 3: true, 4: true}, legitimateInterests: {2: true, 7: true, 9: true, 10: true} },
    };
    for (const overrides of [{cmpId: 17}, {gdprApplies: undefined}, {cmpStatus: 'stub'}, {eventStatus: 'cmpuishown'},
        {purpose: {}}, {vendor: {...data.vendor, disclosedVendors: {}}}, {tcString: ''}]) {
        events.tcf({...data, ...overrides}, true);
        assert.equal(active('ads'), false);
    }
    events.tcf(data, false);
    assert.equal(active('ads'), false);
    events.tcf(data, true);
    assert.equal(active('ads'), true);
    window.Cookiebot.consent = { marketing: false, method: 'implied', statistics: true };
    events.CookiebotOnDecline();
    assert.equal(active('analytics'), false);
    assert.equal(active('ads'), false);
    events.tcf(data, true);
    assert.equal(active('ads'), false);
});
