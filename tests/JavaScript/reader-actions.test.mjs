import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../../resources/js/app.js', import.meta.url), 'utf8');

function element(attrs = {}) {
    const handlers = {};
    return {
        attrs, handlers,
        addEventListener(name, fn) { handlers[name] = fn; },
        getAttribute(name) { return attrs[name]; },
        setAttribute(name, value) { attrs[name] = value; },
        removeAttribute(name) { delete attrs[name]; },
        hasAttribute(name) { return Object.hasOwn(attrs, name); },
        replaceChildren(...children) { this.childNodes = children; },
    };
}

test('the reader theme follows another tab, history restoration and system changes until explicitly overridden', () => {
    const root = { dataset: { theme: 'day' } };
    const button = Object.assign(element(), { dataset: { labelNight: 'Night', labelDay: 'Day' } });
    const color = { dataset: { night: 'dark', day: 'light' } };
    const media = Object.assign(element(), { matches: false });
    const window = Object.assign(element(), { matchMedia: () => media });
    const document = {
        documentElement: root,
        querySelector: s => ({'[data-theme-toggle]': button, 'meta[name="theme-color"]': color})[s],
        querySelectorAll: () => [],
    };
    let saved = 'night';
    vm.runInNewContext(source, { document, navigator: {}, window, localStorage: { getItem: () => saved } });
    window.handlers.storage({ key: 'lavbe-theme' });
    assert.equal(button.attrs['aria-pressed'], 'true');
    assert.equal(color.content, 'dark');
    media.handlers.change();
    assert.equal(root.dataset.theme, 'night');
    saved = 'day';
    window.handlers.pageshow({ persisted: true });
    assert.equal(button.attrs['aria-pressed'], 'false');
    assert.equal(button.attrs['aria-label'], 'Night');
    saved = null;
    media.matches = true;
    media.handlers.change();
    assert.equal(root.dataset.theme, 'night');
});

function reaction({ ok = true, readerReaction = 'support' } = {}) {
    const location = new URL('https://synthetic.example/az/confession/example');
    const button = element({ 'aria-pressed': 'false' });
    const next = Object.assign(element({ 'aria-pressed': 'true', 'aria-label': '1' }), { childNodes: ['updated'] });
    const action = { name: 'action', value: 'support' };
    const key = { name: 'idempotency_key', value: 'first' };
    const errors = [];
    let calls = 0;
    let count;
    const form = Object.assign(element({ action: location.pathname + '/support' }), {
        dataset: { readerReaction, failure: 'Failed' },
        action, querySelector: () => button, querySelectorAll: () => [action, key],
        parentElement: { after: node => errors.push(node.textContent) },
    });
    const returned = {
        dataset: form.dataset, querySelector: () => next,
        elements: { namedItem: name => ({ value: name === 'action' ? 'unsupport' : 'second' }) },
    };
    const document = {
        documentElement: {},
        querySelector: selector => selector === '.confession-stats [data-support-stat]' ? { replaceWith: node => { count = node; } } : null,
        querySelectorAll: selector => selector === '[data-reader-reaction]' ? [form] : [],
        createElement: tag => tag === 'template' ? { content: { querySelectorAll: () => [returned], querySelector: () => '1' } } : element(),
    };
    const fetch = async () => {
        calls++;
        return { ok, url: location.href, text: async () => 'synthetic' };
    };
    vm.runInNewContext(source, { document, navigator: {}, location, window: { fetch }, fetch, URL, FormData: class {} });
    return {
        submit: () => form.handlers.submit({ preventDefault() {} }),
        state: () => ({ errors, calls, count, key: key.value, action: action.value, pressed: button.attrs['aria-pressed'], busy: button.attrs['aria-busy'] }),
    };
}

test('a reaction updates server-confirmed state and rotates its key without navigating or sending duplicate requests', async () => {
    for (const readerReaction of ['support', 'comment']) {
        const ui = reaction({ readerReaction });
        await Promise.all([ui.submit(), ui.submit()]);
        assert.deepEqual(ui.state(), { errors: [], calls: 1, count: readerReaction === 'support' ? '1' : undefined,
            key: 'second', action: 'unsupport', pressed: 'true', busy: undefined });
    }
});

test('a failed reaction keeps the previous state and never replays the submission automatically', async () => {
    const ui = reaction({ ok: false });
    await ui.submit();
    assert.deepEqual(ui.state(), { errors: ['Failed'], calls: 1, count: undefined, key: 'first',
        action: 'support', pressed: 'false', busy: undefined });
});
