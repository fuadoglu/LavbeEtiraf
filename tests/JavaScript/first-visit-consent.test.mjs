import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const app = readFileSync(new URL('../../resources/js/app.js', import.meta.url), 'utf8');
const key = 'lavbe-cookie-notice-until';

function visit(storage, visibilityState = 'visible', noticeScope) {
    const events = new Map();
    const listen = (name, callback) => {
        const previous = events.get(name);
        events.set(name, event => {
            previous?.(event);
            callback(event);
        });
    };
    const notice = {
        dataset: { cookieNotice: '365', noticeScope },
        addEventListener: listen,
        get visible() { return this.dataset.ready === '' && !this.removed; },
        remove() { this.removed = true; },
    };
    const document = {
        documentElement: {},
        visibilityState,
        addEventListener: listen,
        removeEventListener: (name) => events.delete(name),
        querySelector: selector => selector === '[data-cookie-notice]' ? notice : null,
        querySelectorAll: () => [],
    };
    const localStorage = {
        getItem: name => storage.get(name),
        setItem: (name, value) => storage.set(name, value),
    };
    vm.runInNewContext(app, { document, localStorage, window: { addEventListener: listen }, navigator: {} });
    return { events, document, notice };
}

test('the first visible visit records only the display expiry, and does not repeat across pages', () => {
    const storage = new Map();
    const { events, document, notice } = visit(storage, 'hidden');
    assert.equal(storage.size, 0);
    document.visibilityState = 'visible';
    events.get('visibilitychange')();
    assert.equal(notice.visible, true);
    assert.deepEqual([...storage.keys()], [key]);
    assert.equal(Number(storage.get(key)), Math.floor(Date.now() / 86400000) + 365);
    events.get('click')({ target: { closest: selector => selector === '[data-dismiss-notice]' } });
    assert.equal(notice.visible, false);
    assert.equal(visit(storage).notice.visible, false);
    storage.set(key, '1');
    assert.equal(visit(storage).notice.visible, true);
});

test('a restored page or a preference from another tab hides a stale notice', () => {
    for (const [name, event] of [['pageshow', { persisted: true }], ['storage', { key, newValue: '1' }]]) {
        const { notice, events } = visit(new Map());
        assert.equal(notice.visible, true);
        events.get(name)(event);
        assert.equal(notice.visible, false);
    }
});

test('blocked storage leaves a usable, dismissible form', () => {
    const { notice, events } = visit(null);
    assert.equal(notice.visible, true);
    events.get('keydown')({ key: 'Escape' });
    assert.equal(notice.visible, false);
});

test('a previously dismissed notice cannot hide a newly enabled measurement mode', () => {
    const storage = new Map();
    for (const mode of [undefined, 'delivery', 'ga4', 'ga4-delivery']) {
        assert.equal(visit(storage, 'visible', mode).notice.visible, true);
        assert.equal(visit(storage, 'visible', mode).notice.visible, false);
    }
    assert.equal(storage.size, 4);
});
