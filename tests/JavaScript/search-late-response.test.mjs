import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../../resources/js/app.js', import.meta.url), 'utf8');
const origin = 'https://example.test';

for (const type of ['input', 'change']) {
    test('editing the search via ' + type + ' invalidates pending results even after response headers', async () => {
        const events = {};
        let busy = false, focused = 0, replaced = 0, retries = 0;
        const page = {
            addEventListener(name, callback) { events[name] = callback; },
            setAttribute() { busy = true; },
            removeAttribute() { busy = false; },
            replaceChildren() { replaced++; },
            querySelector(selector) { return selector.includes('summary') ? { focus() { focused++; } } : null; },
        };
        const document = {
            documentElement: {}, addEventListener() {}, querySelectorAll: () => [],
            querySelector: s => s === '[data-search-page]' ? page : null,
        };
        class HTMLFormElement {
            method = 'post';
            action = origin + '/az/search';
            submit() { retries++; }
        }
        const requests = [];
        class DOMParser {
            parseFromString() {
                return { querySelector: s => s === '[data-search-page]' ? { childNodes: [] } : null };
            }
        }
        vm.runInNewContext(source, {
            document, navigator: {}, window: {}, location: { origin }, URL, AbortController,
            HTMLFormElement, DOMParser, FormData: class {},
            fetch: async (_, { signal }) => {
                const body = Promise.withResolvers();
                requests.push({ signal, body });
                return { ok: true, text: () => body.promise };
            },
        });
        const send = () => events.submit({ target: new HTMLFormElement(), preventDefault() {} });
        const first = send();
        await new Promise(resolve => setImmediate(resolve));
        assert.ok(busy);
        events[type]({ target: { matches: selector => selector === 'select', closest: () => page } });
        assert.equal(requests[0].signal.aborted, true);
        assert.equal(busy, false);
        const second = send();
        requests[0].body.resolve('old');
        await first;
        assert.deepEqual([busy, replaced, focused, retries], [true, 0, 0, 0]);
        requests[1].body.resolve('new');
        await second;
        assert.deepEqual([busy, replaced, focused, retries], [false, 1, 1, 0]);
    });
}
