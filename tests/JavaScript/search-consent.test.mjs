import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../../resources/js/app.js', import.meta.url), 'utf8');

test('an asynchronous search refreshes the consent form with the result page', async () => {
    const origin = 'http://localhost';
    const results = [{ textContent: 'Synthetic results on page 2' }];
    const consentForm = { action: origin + '/az/search', query: 'example', category: 'family', page: 2 };
    let submit;
    const searchPage = {
        addEventListener(name, callback) { if (name === 'submit') submit = callback; },
        setAttribute() {},
        removeAttribute() {},
        replaceChildren(...children) { this.children = children; },
        querySelector() { return null; },
    };
    const banner = {
        children: [{ action: origin + '/az/reader-consent' }],
        replaceChildren(...children) { this.children = children; },
    };
    const document = {
        documentElement: {},
        querySelector: (selector) => ({
            '[data-search-page]': searchPage,
            '.reader-consent-banner': banner,
        })[selector] ?? null,
        querySelectorAll: () => [],
        addEventListener() {},
    };
    class HTMLFormElement {
        method = 'post';
        action = origin + '/az/search';
    }
    class DOMParser {
        parseFromString() {
            return {
                querySelector: (selector) => ({
                    '[data-search-page]': { childNodes: results },
                    '.reader-consent-banner': { childNodes: [consentForm] },
                })[selector] ?? null,
            };
        }
    }
    vm.runInNewContext(source, {
        document, navigator: {}, window: {}, location: { origin },
        URL, AbortController, HTMLFormElement, DOMParser, FormData: class {},
        fetch: async () => ({ ok: true, redirected: false, text: async () => '' }),
    });

    await submit({ target: new HTMLFormElement(), preventDefault() {} });

    assert.deepEqual(searchPage.children, results);
    assert.deepEqual(banner.children, [consentForm]);
});

test('failed searches keep the form and only retry after another submit', async () => {
    const origin = 'https://example.test';
    let submit, requests = 0, native = 0, focused = 0, busy = false;
    const error = {
        dataset: { limited: 'wait', expired: 'expired', refresh: 'refresh', failure: 'retry' },
        focus() { focused++; },
    };
    const page = {
        addEventListener(name, fn) { if (name === 'submit') submit = fn; },
        querySelector: selector => selector === '[data-search-error]' ? error : null,
        setAttribute() { busy = true; },
        removeAttribute() { busy = false; },
    };
    class HTMLFormElement {
        method = 'post';
        action = origin + '/az/search';
        submit() { native++; }
    }
    const document = {
        documentElement: {}, addEventListener() {}, querySelectorAll: () => [],
        querySelector: selector => selector === '[data-search-page]' ? page : null,
    };
    const form = new HTMLFormElement();
    let status;
    vm.runInNewContext(source, {
        document, navigator: {}, window: {}, location: { origin }, URL, AbortController,
        HTMLFormElement, FormData: class {},
        fetch: async () => {
            requests++;
            if (!status) throw new Error('offline');
            return { status, ok: false };
        },
    });
    for (const [code, expected] of [[429, 'wait'], [503, 'retry'], [419, 'expired'], [403, 'refresh'], [0, 'retry']]) {
        const before = requests;
        status = code;
        await submit({ target: form, preventDefault() {} });
        assert.deepEqual([requests, native, busy, focused], [before + 1, 0, false, requests]);
        assert.equal(error.hidden, false);
        assert.equal(error.textContent, expected);
    }
});
