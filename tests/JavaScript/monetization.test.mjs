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

function setupAd({ mobile = true, slot = 'mobile', status = 204 } = {}) {
    const events = {};
    const unit = { dataset: { adSlot: 'standard' } };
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
        createElement() { return {}; }, head: { appendChild(script) { scripts.push(script); } },
        addEventListener: window.addEventListener, removeEventListener: window.removeEventListener,
    };
    async function fetch(url, options) {
        checks.push({url, options});
        if (status === 'offline') throw new Error('offline');
        return { status };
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

test('the GA4 end-of-story signal requires continuous visibility and fires once', () => {
    const source = inlineScript('public-analytics', ['"en"', '"confession"', '"https://example.test/en/confession"', '"Example"', '["en"]', '"G-SYNTHETIC"']);
    const events = {};
    const context = {
        document: {
            visibilityState: 'visible',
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
    context.window = context;
    runInNewContext(source, context);
    events.DOMContentLoaded();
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
