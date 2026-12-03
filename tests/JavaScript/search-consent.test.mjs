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
