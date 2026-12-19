import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../../resources/js/app.js', import.meta.url), 'utf8');

function setup(initial = {}, scope = 'guest', pageLanguage = 'az') {
    const stored = new Map(Object.entries(initial));
    const storage = {
        getItem: (key) => stored.get(key) ?? null,
        setItem: (key, value) => stored.set(key, value),
        removeItem: (key) => stored.delete(key),
    };
    const nodes = {};
    for (const key of ['optIn', 'clear', 'restore', 'conflict', 'body', 'title', 'contentLocale', 'topic', 'expectation', 'reviews', 'form', 'languagePicker']) {
        nodes[key] = {
            value: '', checked: false, hidden: key === 'restore' || key === 'conflict',
            listeners: {}, addEventListener(name, callback) {
                const previous = this.listeners[name];
                this.listeners[name] = (...args) => { previous?.(...args); callback(...args); };
            },
            dispatchEvent(event) { this.listeners[event.type]?.(event); },
        };
    }
    nodes.form.querySelector = (selector) => ({
        '[type="checkbox"][name="reviews_open"]': nodes.reviews,
        '[data-draft-controls]': { dataset: { draftRetentionMs: String(7 * 86400000), leave: 'Confirm' }, querySelector: (name) => ({
            '[data-draft-opt-in]': nodes.optIn, '[data-draft-clear]': nodes.clear,
            '[data-draft-restore]': nodes.restore, '[data-draft-conflict]': nodes.conflict,
        })[name] },
    })[selector];
    nodes.form.dataset = { confessionDraft: scope, defaultContentLanguage: pageLanguage };
    nodes.contentLocale.value = pageLanguage;
    nodes.contentLocale.options = ['az', 'de', 'pt-BR'].map((value) => ({ value }));
    nodes.topic.options = [{value:'family'}];
    nodes.expectation.options = [{value:'advice'}];
    nodes.form.elements = { namedItem: (name) => ({ category_key: nodes.topic, response_expectation: nodes.expectation, title: nodes.title, content_locale: nodes.contentLocale, idempotency_key: { value: 'test-key' } })[name] };
    nodes.body.closest = () => nodes.form;
    const document = {
        documentElement: {},
        querySelector: (selector) => ({ '[data-character-count-input]': nodes.body, '.language-picker': nodes.languagePicker })[selector] ?? null,
        querySelectorAll: () => [], addEventListener() {},
    };
    vm.runInNewContext(source, { document, navigator: {}, window: {confirm: () => false}, localStorage: storage,
        sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, Date,
        Event: class { constructor(type) { this.type = type; } } });
    return { nodes, stored };
}

test('draft remains private until the user opts in, then expires after seven days', () => {
    const { nodes, stored } = setup();
    nodes.body.value = 'A private sentence';
    nodes.body.listeners.input({ isComposing: false });
    assert.equal(stored.size, 0);
    nodes.optIn.checked = true;
    nodes.optIn.listeners.change();
    const draft = JSON.parse(stored.get('lavbe-confession-draft:guest'));
    assert.equal(draft.body, 'A private sentence');
    assert.ok(draft.expiresAt > Date.now() + 6 * 86400000);
    nodes.clear.listeners.click();
    assert.equal(stored.size, 0);
    assert.equal(nodes.body.value, '');
});

test('an unscoped legacy draft is erased without displaying or offering it', () => {
    const { nodes, stored } = setup({ 'lavbe-confession-draft': JSON.stringify({ title: 'Old title', body: 'Old body' }) });
    assert.equal(nodes.body.value, '');
    assert.equal(nodes.title.value, '');
    assert.equal(nodes.restore.hidden, true);
    assert.equal(stored.size, 0);
    assert.equal(nodes.optIn.checked, false);
});

test('expired opted-in draft is erased', () => {
    const { nodes, stored } = setup({ 'lavbe-confession-draft:guest': JSON.stringify({ version: 2, title: 'Expired', body: 'Expired', expiresAt: Date.now() - 1 }) });
    assert.equal(nodes.body.value, '');
    assert.equal(stored.size, 0);
});

test('staff drafts restore only in their own account and role scope', () => {
    const { nodes, stored } = setup({}, 'staff-first');
    nodes.body.value = 'Synthetic staff draft';
    nodes.title.value = 'Synthetic title';
    nodes.optIn.checked = true;
    nodes.optIn.listeners.change();
    const initial = Object.fromEntries(stored);
    assert.equal(setup(initial, 'staff-first').nodes.title.value, 'Synthetic title');
    assert.equal(setup(initial, 'staff-second').nodes.title.value, '');
    assert.equal(setup(initial, 'account-first').nodes.title.value, '');
    assert.equal(setup(initial).nodes.title.value, '');
});

test('an opted-in draft retains its content language across reload and resets it on clear', () => {
    const { nodes, stored } = setup();
    nodes.body.value = 'Um texto particular';
    nodes.optIn.checked = true;
    nodes.optIn.listeners.change();
    nodes.contentLocale.value = 'pt-BR';
    nodes.contentLocale.listeners.change();

    const restored = setup(Object.fromEntries(stored), 'guest', 'de');
    assert.equal(restored.nodes.body.value, 'Um texto particular');
    assert.equal(restored.nodes.contentLocale.value, 'pt-BR');
    restored.nodes.clear.listeners.click();
    assert.equal(restored.nodes.contentLocale.value, 'de');
    assert.equal(restored.stored.size, 0);
});

test('a draft using the default content language follows a language switch', () => {
    const { nodes, stored } = setup();
    nodes.body.value = 'Synthetic text';
    nodes.title.value = 'Synthetic title';
    nodes.optIn.checked = true;
    nodes.optIn.listeners.change();

    const restored = setup(Object.fromEntries(stored), 'guest', 'de');
    assert.equal(restored.nodes.body.value, 'Synthetic text');
    assert.equal(restored.nodes.title.value, 'Synthetic title');
    assert.equal(restored.nodes.contentLocale.value, 'de');
});

test('a legacy draft matching the page language follows the next topbar language on navigation', () => {
    const key = 'lavbe-confession-draft:guest';
    const legacy = JSON.stringify({
        version: 2, body: 'Synthetic text', title: '', contentLanguage: 'az', expiresAt: Date.now() + 86400000,
        revision: 'legacy-revision', sourceTab: 'legacy-tab',
    });
    const { nodes, stored } = setup({ [key]: legacy });
    nodes.languagePicker.listeners.submit();

    const restored = setup(Object.fromEntries(stored), 'guest', 'de');
    assert.equal(restored.nodes.body.value, 'Synthetic text');
    assert.equal(restored.nodes.contentLocale.value, 'de');
});

test('language switch and clear allow cancelling unsaved loss, saved drafts preserve choices', () => {
    const {nodes, stored} = setup();
    nodes.body.value = 'Synthetic example';
    nodes.clear.title = 'Clear';
    nodes.clear.listeners.click();
    assert.equal(nodes.body.value, 'Synthetic example');
    let prevented = false;
    nodes.languagePicker.listeners.submit({preventDefault(){ prevented = true; }});
    assert.ok(prevented);
    nodes.optIn.checked = true;
    nodes.optIn.listeners.change();
    nodes.topic.value = 'family';
    nodes.expectation.value = 'advice';
    nodes.expectation.listeners.change();
    nodes.languagePicker.listeners.submit({preventDefault(){ assert.fail('saved content should survive'); }});
    const after = setup(Object.fromEntries(stored), 'guest', 'de').nodes;
    assert.equal(after.topic.value, 'family');
    assert.equal(after.expectation.value, 'advice');
    assert.equal(after.contentLocale.value, 'de');
});

test('a stale tab cannot overwrite, uncheck or clear a newer draft before the storage event arrives', () => {
    const key = 'lavbe-confession-draft:guest';
    for (const action of ['input', 'clear', 'uncheck', 'submit']) {
        const { nodes, stored } = setup();
        nodes.body.value = 'Older text';
        nodes.optIn.checked = true;
        nodes.optIn.listeners.change();
        const newer = JSON.stringify({...JSON.parse(stored.get(key)), revision: 'newer', body: 'Other tab'});
        stored.set(key, newer);
        if (action === 'input') nodes.body.listeners.input({});
        if (action === 'clear') nodes.clear.listeners.click();
        if (action === 'uncheck') {
            nodes.optIn.checked = false;
            nodes.optIn.listeners.change();
        }
        if (action === 'submit') nodes.form.listeners.submit();
        assert.equal(stored.get(key), newer);
        assert.equal(nodes.conflict.hidden, false);
        assert.equal(nodes.body.value, 'Older text');
    }
});
