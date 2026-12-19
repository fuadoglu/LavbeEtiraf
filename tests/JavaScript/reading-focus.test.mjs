import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const app = readFileSync(new URL('../../resources/js/app.js', import.meta.url), 'utf8');

function setup({ bannerPosition = 'fixed', bannerTop = 248 } = {}) {
    const header = { getBoundingClientRect: () => ({ bottom: 72 }) };
    const navigation = { position: 'fixed', getBoundingClientRect: () => ({ top: 498 }) };
    const banner = { position: bannerPosition, getBoundingClientRect: () => ({ top: bannerTop }) };
    const insets = new Map();
    const scrolls = [];
    const listeners = new Map();
    const document = {
        documentElement: { clientHeight: 568, style: { setProperty: (key, value) => insets.set(key, value) } },
        querySelector: (selector) => ({ '.site-header': header, '.primary-nav': navigation, '.reader-consent-banner': banner })[selector] ?? null,
        querySelectorAll: () => [],
        addEventListener: (name, callback) => listeners.set(name, callback),
    };
    const window = {
        requestAnimationFrame: (callback) => callback(),
        getComputedStyle: (element) => ({ position: element.position }),
        addEventListener() {},
        scrollBy: (parameters) => scrolls.push(parameters.top),
    };
    vm.runInNewContext(app, { document, navigator: {}, window });

    return {
        insets,
        scrolls,
        focus(top, height, { dialog = false, landmark = false } = {}) {
            const target = {
                getBoundingClientRect: () => ({ top, height }),
                closest: (selector) => selector === 'dialog' ? dialog : true,
                parentElement: { closest: () => landmark ? null : {} },
            };
            document.activeElement = target;
            listeners.get('focusin')({ target });
        },
    };
}

test('keyboard focus clears the fixed consent notice and navigation', () => {
    const { insets, scrolls, focus } = setup();
    assert.equal(insets.get('--page-scroll-start'), '80px');
    assert.equal(insets.get('--page-scroll-end'), '328px');
    focus(90, 48);
    focus(320, 48);
    assert.deepEqual(scrolls, [128]);
});

test('an oversized writing field aligns at the top of the available area', () => {
    const { focus, scrolls } = setup();
    focus(120, 270);
    assert.deepEqual(scrolls, [40]);
});

test('an inline banner and focus inside a dialog do not scroll the reading page', () => {
    const { focus, insets, scrolls } = setup({ bannerPosition: 'static' });
    assert.equal(insets.get('--page-scroll-end'), '78px');
    focus(320, 48);
    focus(510, 48, { dialog: true });
    assert.deepEqual(scrolls, []);
});

test('a pointer-induced focus on the main landmark does not scroll to its start', () => {
    const { focus, scrolls } = setup();
    focus(-1120, 1720, { landmark: true });
    assert.deepEqual(scrolls, []);
});

test('a staff return centers the selected queue case without stealing a later focus', () => {
    const events = [];
    const row = {
        focus: ({ preventScroll }) => events.push(['focus', preventScroll]),
        closest: (selector) => selector === '.workspace-queue-row' ? {
            scrollIntoView: ({ block }) => events.push(['scroll', block]),
        } : null,
    };
    const body = {};
    const document = {
        body, activeElement: body, documentElement: {},
        querySelector: (selector) => ({ '[data-moderation-menu]': {}, '[data-queue-focus]': row })[selector] ?? null,
        querySelectorAll: () => [], addEventListener() {},
    };
    let restore;
    const window = { requestAnimationFrame: (callback) => { restore = callback; }, addEventListener() {} };
    vm.runInNewContext(app, { document, navigator: {}, window });
    restore();
    assert.deepEqual(events, [['focus', true], ['scroll', 'center']]);
    document.activeElement = {};
    restore();
    assert.equal(events.length, 2);
});
