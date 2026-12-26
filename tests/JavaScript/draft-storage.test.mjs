import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../../resources/js/app.js', import.meta.url), 'utf8');

function setup(initial = {}, scope = 'guest', pageLanguage = 'az', { tab = new Map(), receipt, fetch } = {}) {
    const stored = initial instanceof Map ? initial : new Map(Object.entries(initial));
    const storage = {
        getItem: (key) => stored.get(key) ?? null,
        setItem: (key, value) => stored.set(key, value),
        removeItem: (key) => stored.delete(key),
    };
    const nodes = {};
    for (const key of ['optIn', 'reviewChoice', 'clear', 'restore', 'conflict', 'body', 'title', 'contentLocale', 'topic', 'subtopic', 'expectation', 'reviews', 'remember', 'form', 'languagePicker']) {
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
    nodes.topic.options = [{value:''}, {value:'family'}, {value:'grief'}];
    const groups = [
        {dataset: {parent: 'family'}, options: [{value:'mother'}, {value:'father'}]},
        {dataset: {parent: 'grief'}, options: [{value:'motherhood'}, {value:'fatherhood'}]},
    ];
    nodes.subtopic.options = [{value:'', textContent:'Automatic'}];
    nodes.subtopic.dataset = {chooseParent: 'Choose a topic first'};
    nodes.subtopic.querySelectorAll = () => groups;
    nodes.subtopic.replaceChildren = (placeholder, group) => {
        nodes.subtopic.options = [placeholder, ...(group?.options ?? [])];
    };
    const picker = {querySelector: selector => selector === '[data-topic-parent]' ? nodes.topic : nodes.subtopic};
    nodes.expectation.options = [{value:'advice'}];
    nodes.form.elements = { namedItem: (name) => ({ category_key: nodes.topic, subtopic_key: nodes.subtopic, response_expectation: nodes.expectation, title: nodes.title, content_locale: nodes.contentLocale, remember_device: nodes.remember, idempotency_key: { value: 'test-key' } })[name] };
    nodes.body.closest = () => nodes.form;
    const document = {
        documentElement: {},
        querySelector: selector => ({
            '[data-clear-confession-draft]': receipt && { dataset: { clearConfessionDraft: scope, submission: receipt } },
            '[data-topic-picker]': picker,
            'input[name="ai_opt_in_since"]': nodes.reviewChoice,
            '[data-character-count-input]': nodes.body,
            '[data-character-count]': { dataset: { max: '6000' } },
            '.language-picker': nodes.languagePicker,
        })[selector] ?? null,
        querySelectorAll: () => [], addEventListener() {},
    };
    vm.runInNewContext(source, { document, navigator: {}, window: {fetch, confirm: () => false, addEventListener: nodes.form.addEventListener.bind(nodes.form)}, localStorage: storage,
        sessionStorage: {
            getItem: key => tab.get(key) ?? null,
            setItem: (key, value) => tab.set(key, value),
            removeItem: key => tab.delete(key),
        }, Date, AbortController, setTimeout, clearTimeout, URLSearchParams,
        FormData: class {
            *[Symbol.iterator]() {
                if (nodes.reviewChoice.checked) yield ['ai_opt_in_since', nodes.reviewChoice.value];
            }
        },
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

test('paste and IME edits save only the visible text and clearing resets device consent', () => {
    const { nodes, stored } = setup();
    nodes.optIn.checked = true;
    nodes.remember.checked = true;
    const key = 'lavbe-confession-draft:guest';
    nodes.body.value = '🙂'.repeat(6000);
    nodes.body.listeners.input({ isComposing: false });
    nodes.body.value += 'excluded';
    nodes.body.listeners.input({ isComposing: false });
    assert.equal(JSON.parse(stored.get(key)).body, '🙂'.repeat(6000));
    nodes.body.value = '語'.repeat(6100);
    nodes.body.listeners.compositionend();
    assert.equal(JSON.parse(stored.get(key)).body, '🙂'.repeat(6000));
    assert.equal(nodes.body.value, '語'.repeat(6100));
    nodes.body.value = '語'.repeat(6000);
    nodes.body.listeners.input({ isComposing: false });
    assert.equal(JSON.parse(stored.get(key)).body, nodes.body.value);
    nodes.clear.listeners.click();
    assert.equal(nodes.remember.checked, false);
    assert.equal(stored.has(key), false);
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

for (const scope of ['staff-first', 'guest']) test(scope + ' success requires a matching submission in this tab', () => {
    const marker = 'staff-marker';
    const key = 'lavbe-confession-draft:' + scope;
    const pendingKey = 'lavbe-pending-confession-draft:' + scope;
    const { nodes, stored } = setup({}, scope);
    nodes.form.dataset.draftMarker = marker;
    nodes.body.value = 'Synthetic content';
    nodes.optIn.checked = true;
    nodes.form.listeners.submit();
    const submitted = stored.get(key);
    assert.equal(JSON.parse(submitted).submission, marker);
    const storage = (map) => ({
        getItem: (name) => map.get(name) ?? null,
        removeItem: (name) => map.delete(name),
    });
    const confirm = (pending, receipt) => {
        const document = {
            documentElement: {},
            querySelector: (selector) => selector === '[data-clear-confession-draft]'
                ? { dataset: { clearConfessionDraft: scope, submission: receipt } } : null,
            querySelectorAll: () => [], addEventListener() {},
        };
        const tab = new Map([[pendingKey, pending]]);
        vm.runInNewContext(source, {
            document, navigator: {}, window: {}, localStorage: storage(stored), sessionStorage: storage(tab),
        });
        return tab.get(pendingKey);
    };
    assert.equal(confirm(marker, undefined), marker);
    assert.equal(confirm('other-tab', marker), 'other-tab');
    assert.equal(confirm(marker, 'older-submission'), marker);
    assert.equal(stored.get(key), submitted);
    nodes.body.value = 'A later edit';
    nodes.body.listeners.input({ isComposing: false });
    assert.equal(confirm(marker, marker), undefined);
    assert.equal(JSON.parse(stored.get(key)).body, 'A later edit');
    stored.set(key, submitted);
    assert.equal(confirm(marker, marker), undefined);
    assert.equal(stored.has(key), false);
});

test('one-time AI review is never persisted and resets on clear, language changes and return', () => {
    const { nodes, stored } = setup();
    nodes.reviewChoice.checked = true;
    nodes.reviewChoice.value = '2026-12-16 11:59:00';
    nodes.body.value = 'Synthetic draft';
    nodes.optIn.checked = true;
    nodes.optIn.listeners.change();
    const raw = stored.get('lavbe-confession-draft:guest');
    assert.ok(raw);
    assert.doesNotMatch(raw, /ai_opt_in_since|reviewChoice|2026-12-16 11:59:00/);
    assert.equal(setup(Object.fromEntries(stored)).nodes.reviewChoice.checked, false);
    nodes.contentLocale.value = 'de';
    nodes.contentLocale.listeners.change();
    assert.equal(nodes.reviewChoice.checked, false);
    nodes.reviewChoice.checked = true;
    nodes.form.listeners.pageshow({persisted: true});
    assert.equal(nodes.reviewChoice.checked, false);
    nodes.reviewChoice.checked = true;
    nodes.clear.listeners.click();
    assert.equal(nodes.reviewChoice.checked, false);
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
    nodes.languagePicker.listeners.submit({ currentTarget: nodes.languagePicker });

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

test('the subtopic selector follows the parent and opt-in draft, and clears on change', () => {
    const { nodes, stored } = setup();
    assert.equal(nodes.subtopic.disabled, true);
    assert.equal(nodes.subtopic.options[0].textContent, 'Choose a topic first');
    nodes.topic.value = 'grief';
    nodes.topic.listeners.change();
    assert.equal(nodes.subtopic.disabled, false);
    assert.equal(nodes.subtopic.options[0].textContent, 'Automatic');
    assert.deepEqual(nodes.subtopic.options.map(o => o.value), ['', 'motherhood', 'fatherhood']);
    nodes.body.value = 'Synthetic test';
    nodes.subtopic.value = 'motherhood';
    nodes.subtopic.listeners.change();
    assert.equal(stored.size, 0);
    nodes.optIn.checked = true;
    nodes.optIn.listeners.change();
    const after = setup(Object.fromEntries(stored), 'guest', 'de');
    assert.equal(after.nodes.topic.value, 'grief');
    assert.equal(after.nodes.subtopic.value, 'motherhood');
    after.nodes.topic.value = 'family';
    after.nodes.topic.listeners.change();
    assert.equal(after.nodes.subtopic.value, '');
    assert.deepEqual(after.nodes.subtopic.options.map(o => o.value), ['', 'mother', 'father']);
    assert.equal(JSON.parse(after.stored.get('lavbe-confession-draft:guest')).subtopic, '');
    after.nodes.clear.listeners.click();
    assert.equal(after.nodes.topic.value, '');
    assert.equal(after.nodes.subtopic.disabled, true);
    assert.equal(after.stored.size, 0);
});

test('unknown and mismatched stored subtopics never survive restoration', () => {
    for (const subtopic of ['retired', 'fatherhood', undefined]) {
        const saved = { version: 2, body:'Synthetic', title:'', topic:'family', subtopic, expiresAt:Date.now() + 86400000 };
        const {nodes} = setup({ 'lavbe-confession-draft:guest': JSON.stringify(saved) });
        assert.equal(nodes.subtopic.value, '');
        assert.equal(nodes.subtopic.disabled, false);
    }
});

test('an over-limit revision keeps the last saved draft and warns until corrected', () => {
    const { nodes, stored } = setup();
    nodes.body.value = 'Z'.repeat(6000);
    nodes.optIn.checked = true;
    nodes.optIn.listeners.change();
    const old = stored.get('lavbe-confession-draft:guest');
    nodes.body.value = '語' + nodes.body.value;
    nodes.body.listeners.input({});
    assert.equal(stored.get('lavbe-confession-draft:guest'), old);
    let warnings = 0;
    const leave = { preventDefault() { warnings++; } };
    nodes.languagePicker.listeners.submit(leave);
    assert.equal(warnings, 1);
    nodes.body.value = nodes.body.value.substring(1);
    nodes.body.listeners.input({});
    nodes.languagePicker.listeners.submit(leave);
    assert.equal(warnings, 1);
    nodes.optIn.checked = false;
    nodes.optIn.listeners.change();
    assert.equal(stored.size, 0);
    assert.equal(nodes.body.value, 'Z'.repeat(6000));
    nodes.languagePicker.listeners.submit(leave);
    assert.equal(warnings, 2);
});

function readerPage(stored, read = key => stored.get(key) ?? null) {
    const hooks = new Map();
    const listen = (name, callback) => hooks.set(name, [...(hooks.get(name) ?? []), callback]);
    const document = {
        documentElement: {}, hidden: false,
        querySelector: () => null, querySelectorAll: () => [],
        addEventListener: listen,
    };
    const localStorage = {
        get length() { return stored.size; },
        key: index => [...stored.keys()][index],
        getItem: read,
        removeItem: key => stored.delete(key),
    };
    vm.runInNewContext(source, {
        navigator: {}, document, window: {addEventListener: listen}, localStorage,
        sessionStorage: {removeItem() {}},
    });
    return (name, hidden = false) => {
        document.hidden = hidden;
        for (const listener of hooks.get(name) ?? []) listener({persisted: true});
    };
}

test('reader pages clean only expired Lavbe v2 drafts on load, resume, focus and visible return', () => {
    const prefix = 'lavbe-confession-draft:';
    const guest = prefix + 'guest';
    const [account, staff, calendar] = ['a', 'b', 'c'].map(letter => prefix + letter.repeat(64));
    const expired = JSON.stringify({version: 2, expiresAt: Date.now() - 1, body: 'Synthetic expired'});
    const fresh = JSON.stringify({version: 2, expiresAt: Date.now() + 86400000, body: 'Synthetic fresh'});
    const untouched = [
        ['unrelated', expired], [prefix + 'guest:other', expired], [prefix + 'staff', expired],
        [prefix + 'd'.repeat(64), '{'], [prefix + 'e'.repeat(64), '{"version":3,"expiresAt":1}'],
        [prefix + 'f'.repeat(64), '{"version":2,"expiresAt":null}'], [calendar, fresh],
    ];
    const stored = new Map([...untouched, [guest, expired], [account, expired], [staff, expired]]);
    const fire = readerPage(stored);
    assert.deepEqual([...stored], untouched);
    for (const event of ['pageshow', 'focus', 'visibilitychange']) {
        stored.set(account, expired);
        fire('visibilitychange', true);
        assert.equal(stored.get(account), expired);
        fire(event);
        assert.deepEqual([...stored], untouched);
    }
});

test('a second tab replacing an expired draft during cleanup keeps its new text', () => {
    const key = 'lavbe-confession-draft:guest';
    const old = JSON.stringify({version: 2, expiresAt: Date.now() - 1});
    const next = JSON.stringify({version: 2, expiresAt: Date.now() + 60000, body: 'Synthetic replacement'});
    const stored = new Map([[key, old]]);
    let changed = false;
    readerPage(stored, name => {
        const raw = stored.get(name) ?? null;
        if (name === key && !changed) {
            changed = true;
            stored.set(key, next);
        }
        return raw;
    });
    assert.equal(stored.get(key), next);
    const denied = readerPage(stored, () => { throw new Error('Denied'); });
    assert.doesNotThrow(() => denied('focus'));
    assert.equal(stored.get(key), next);
});

test('calendar form and redirect share storage across two tabs but only consume their own matching success', () => {
    const scope = 'c'.repeat(64);
    const key = 'lavbe-confession-draft:' + scope;
    const pending = 'lavbe-pending-confession-draft:' + scope;
    const browser = new Map();
    const first = new Map();
    const second = new Map();
    const editor = (tab, receipt) => setup(browser, scope, 'az', {tab, receipt}).nodes;
    const send = (nodes, marker, body) => {
        nodes.body.value = body;
        nodes.optIn.checked = true;
        nodes.form.dataset.draftMarker = marker;
        nodes.form.listeners.submit();
    };
    send(editor(first), 'first', 'First synthetic submission');
    assert.equal(first.get(pending), 'first');
    const other = editor(second, 'first');
    assert.equal(other.body.value, 'First synthetic submission');
    send(other, 'second', 'Newer synthetic submission');
    assert.equal(editor(first, 'first').body.value, 'Newer synthetic submission');
    assert.equal(first.has(pending), false);
    assert.equal(second.get(pending), 'second');
    assert.equal(editor(second).body.value, 'Newer synthetic submission');
    assert.equal(editor(second, 'second').body.value, '');
    assert.equal(browser.has(key), false);
    assert.equal(second.has(pending), false);
});

test('only an opted-in guest carries an unresolved submission across language changes', () => {
    const key = 'lavbe-confession-draft:guest';
    for (const allowed of [false, true]) {
        const tab = new Map();
        const {nodes, stored} = setup({}, 'guest', 'az', {tab});
        nodes.form.dataset.draftMarker = 'synthetic-receipt';
        nodes.form.dataset.draftAttempt = 'synthetic-reference';
        nodes.body.value = 'Synthetic pending draft';
        nodes.optIn.checked = allowed;
        nodes.form.listeners.submit();
        if (!allowed) {
            assert.equal(stored.size, 0);
            continue;
        }
        const saved = JSON.parse(stored.get(key));
        assert.equal(saved.attempt, 'synthetic-reference');
        assert.equal(stored.get(key).includes('test-key'), false);
        const restored = setup(stored, 'guest', 'de', {tab}).nodes;
        assert.equal(restored.contentLocale.value, 'az');
        restored.body.value = 'Changed text';
        restored.body.listeners.input({isComposing: false});
        assert.equal(JSON.parse(stored.get(key)).attempt, 'synthetic-reference');
        restored.optIn.checked = false;
        restored.optIn.listeners.change();
        assert.equal(tab.size, 0);
        assert.equal(stored.size, 0);
        restored.clear.listeners.click();
        assert.equal(stored.size, 0);
    }
});


test('a network failure consumes AI opt-in only for the captured request', async () => {
    const requests = [];
    const { nodes } = setup({}, 'guest', 'az', {
        fetch: async (_, init) => {
            requests.push(new URLSearchParams(init.body).get('ai_opt_in_since'));
            throw new Error('simulated network failure');
        },
    });
    nodes.form.isConnected = true;
    nodes.form.dataset.draftMarker = 'test';
    nodes.reviewChoice.checked = true;
    nodes.reviewChoice.value = '2026-12-16 11:59:00';
    nodes.form.listeners.submit({ preventDefault() {} });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(nodes.reviewChoice.checked, false);
    nodes.form.listeners.submit({ preventDefault() {} });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(requests, ['2026-12-16 11:59:00', null]);
});
