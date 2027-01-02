import { existsSync } from "node:fs";
import { chromium, webkit, type Browser } from "@playwright/test";
import { parseHTML } from "linkedom";
import { describe, expect, test, beforeEach, afterEach } from "vitest";
import { insert, lab, origin, values } from "./lab";
import { languages } from "../src/data";
import { searchSuggestion } from "../src/search-suggestions";
import { preview, searchQuery } from "../src/search";
import catalog from "../.generated/catalog.json";
import previewCases from "../../tests/Fixtures/search-preview.json";

const term = "cafe%_!";
const size = catalog.size;
const astral = "\u{20BB7}";
const fullQuery = astral.repeat(120);
const row = (i: number) => ({
    locale: "az",
    category_key: "family",
    subtopic: "mother",
    title: "Story " + i,
    public_id: "synthetic-" + i,
    body: "<b>Café%_!</b> sample",
    status: "public",
    published_at: "2026-12-14 00:00:00",
});
const ranked = {
    ...row(0),
    title: "Café%_! in title",
    body: "No term in body",
    published_at: "2026-11-10 00:00:00",
};
const retryStory = {
    ...row(-9),
    category_key: "friends",
    subtopic: "betrayal",
    body: "Dostum mənə kitab verdi.",
};
const rows = [
    ranked,
    retryStory,
    ...Array.from({ length: size * 5 }, (_, i) => row(i + 1)),
    { ...row(-1), locale: "en" },
    { ...row(-2), category_key: "money", subtopic: "salary" },
    { ...row(-3), subtopic: "siblings" },
    { ...row(-4), status: "hidden" },
    { ...row(-5), published_at: "2026-12-20 00:00:00" },
    { ...row(-6), status: "unpublished" },
    { ...row(-7), body: "cafeX! wildcard decoy" },
    { ...row(-8), locale: "ja", body: "家族の物語" },
];

const url = origin + "/az/search";
test("each complete label resolves to its own category in every locale", () => {
    for (const language of languages) {
        for (const [key, topic] of Object.entries(language.categories)) {
            for (const { label } of [
                topic,
                ...Object.values(topic.subtopics),
            ]) {
                expect(
                    searchSuggestion(language, label)?.key,
                    language.code + " " + label,
                ).toBe(key);
            }
        }
    }
});

describe("Private reader search", () => {
    let env: Awaited<ReturnType<typeof lab>>;
    let csrf: string;
    // Each scenario has its own reader, search quota and fixture revisions.
    beforeEach(async () => {
        env = await lab(rows);
        const r = await env.mf.dispatchFetch(url);
        const form = parseHTML(await r.text()).document.querySelector(
            ".search-form",
        );
        csrf =
            form?.querySelector("input[name=_token]")?.getAttribute("value") ??
            "";
        expect(csrf.length).toBeGreaterThan(0);
    });
    afterEach(async () => {
        await env?.mf.dispose();
    });

    async function post(fields: Record<string, string>, target = url) {
        const response = await env.mf.dispatchFetch(target, {
            method: "POST",
            headers: {
                "Content-Type": "application/x-www-form-urlencoded",
                Origin: origin,
                Cookie: "__Host-lavbe-csrf=" + csrf,
            },
            body: new URLSearchParams({ ...fields, _token: csrf }).toString(),
        });
        expect(response.headers.get("X-Robots-Tag")).toContain("noindex");
        expect(response.headers.get("Cache-Control")).toContain("no-store");
        expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
        expect(response.headers.has("Location")).toBe(false);
        return {
            status: response.status,
            document: parseHTML(await response.text()).document,
        };
    }

    const formFields = (form: Element) =>
        Object.fromEntries(
            [...form.querySelectorAll("input")].map((input) => [
                input.getAttribute("name")!,
                input.getAttribute("value")!,
            ]),
        );

    test("every locale offers 12 topics and all 72 subtopics even without JS, and discards query strings", async () => {
        for (const l of catalog.languages) {
            const path = "/" + l.segment + "/search";
            const response = await env.mf.dispatchFetch(
                origin + path + "?q=ignored-private&category=family",
            );
            const html = await response.text();
            expect(response.status).toBe(200);
            expect(html.includes("ignored-private")).toBe(false);
            const { document: d } = parseHTML(html);
            expect(
                d.querySelector('meta[name="robots"]')?.getAttribute("content"),
            ).toBe("noindex,nofollow");
            expect(response.headers.get("Cache-Control")).toContain("no-store");
            expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
            expect(response.headers.get("X-Robots-Tag")).toContain("noindex");
            expect(d.querySelector("#feed-search")?.getAttribute("value")).toBe(
                "",
            );
            expect(d.querySelector("#search-hint")?.textContent).toContain(
                l.searchPage.search_limit.replace(
                    ":limit",
                    String(catalog.queryLimit),
                ),
            );
            expect(
                d
                    .querySelector("#feed-search")
                    ?.getAttribute("data-search-limit"),
            ).toBe(String(catalog.queryLimit));
            expect(d.querySelector("#search-title")?.textContent).toBe(
                l.search,
            );
            expect(
                d.querySelectorAll(".search-topics a.topic-chip").length,
            ).toBe(12);
            expect(
                d.querySelectorAll("[data-topic-parent] option").length,
            ).toBe(13);
            expect(
                d.querySelectorAll("[data-topic-child] optgroup").length,
            ).toBe(12);
            expect(
                d.querySelectorAll("[data-topic-child] optgroup option").length,
            ).toBe(72);
            expect(d.querySelector(".search-form button")?.textContent).toBe(
                l.searchPage.search_submit,
            );
            expect(d.querySelector(".search-form input[name=page]")).toBeNull();
            expect(d.querySelector("article")).toBeNull();
            expect(d.querySelector(".search-suggestions")).toBeNull();
        }
    });

    test("literal match, title priority, inferred parent, escaped highlights and bounded POST pagination", async () => {
        const request = { q: term, subtopic: "mother" };
        const { status, document: d } = await post(
            request,
            url + "?q=ignored-private&category=work",
        );
        expect(status).toBe(200);
        expect(
            d.querySelector("#search-results-summary strong")?.textContent,
        ).toBe(String(5 * size + 1));
        expect(d.querySelectorAll("article").length).toBe(size);
        expect(d.querySelector("article h2")?.textContent.trim()).toBe(
            ranked.title,
        );
        expect(d.querySelector("article mark")?.textContent).toBe("Café%_!");
        expect(d.querySelector("article .story-excerpt b")).toBeNull();
        expect(
            d.querySelector("article mark")?.parentElement?.textContent,
        ).toContain("<b>Café%_!</b>");
        expect(
            d
                .querySelector("#search-category [selected]")
                ?.getAttribute("value"),
        ).toBe("family");
        expect(
            d
                .querySelector("#search-subtopic [selected]")
                ?.getAttribute("value"),
        ).toBe("mother");
        expect(d.querySelector(".search-topics")).toBeNull();
        expect(d.querySelector(".search-suggestions")).toBeNull();
        expect(d.querySelector(".pagination a")).toBeNull();
        expect(
            d.querySelector(
                "[href*='?q='],[href*='?category='],[href*='?subtopic=']",
            ),
        ).toBeNull();
        expect(d.querySelector(".pagination-ellipsis")).not.toBeNull();
        const forms = [...d.querySelectorAll(".pagination form")];
        expect(forms.length).toBe(3);
        for (const form of forms) {
            expect(form.getAttribute("action")).toBe(url);
            expect(form.getAttribute("method")).toBe("post");
            expect(
                form.querySelector("input[name=q]")?.getAttribute("value"),
            ).toBe(term);
            expect(
                form
                    .querySelector("input[name=category]")
                    ?.getAttribute("value"),
            ).toBe("family");
            expect(
                form
                    .querySelector("input[name=subtopic]")
                    ?.getAttribute("value"),
            ).toBe("mother");
        }
        const { document: end } = await post({ ...request, page: "6" });
        expect(end.querySelectorAll("article").length).toBe(1);
        expect(end.querySelector("article h2")?.textContent.trim()).toBe(
            "Story 1",
        );
        expect(
            end.querySelector(".pagination [aria-current]")?.textContent,
        ).toBe("6");
        expect((await post({ ...request, page: "7" })).status).toBe(404);
    });

    test("POST pagination preserves 120 supplementary characters and rejects 121 privately", async () => {
        await env.db.batch(
            Array.from({ length: size + 1 }, (_, i) =>
                env.db
                    .prepare(insert)
                    .bind(...values({ ...row(-100 - i), body: fullQuery })),
            ),
        );
        const first = await post({ q: fullQuery });
        expect(first.status).toBe(200);
        expect(first.document.querySelectorAll("article").length).toBe(size);
        const form = first.document.querySelector(".pagination form")!;
        expect(form.getAttribute("method")).toBe("post");
        expect(form.getAttribute("action")).toBe(url);
        const fields = formFields(form);
        expect(fields._token === csrf).toBe(true);
        expect(fields.q).toBe(fullQuery);
        expect(fields.page).toBe("2");
        const second = await post(fields);
        expect(second.status).toBe(200);
        expect(second.document.querySelectorAll("article").length).toBe(1);
        expect(second.document.querySelector("mark")?.textContent).toBe(
            fullQuery,
        );
        expect(
            second.document
                .querySelector("#feed-search")
                ?.getAttribute("value"),
        ).toBe(fullQuery);
        const denied = await post({ q: fullQuery + astral });
        expect(denied.status).toBe(422);
        expect(denied.document.toString()).not.toContain(astral);
    });

    test("a miss offers a public parent and a private, filtered retry without a redirect", async () => {
        const filters = { category: "friends", subtopic: "betrayal" };
        const { document: d } = await post({ q: "DÓSTLUQ", ...filters });
        expect(d.querySelector("article")).toBeNull();
        expect(d.querySelector("#feed-search")?.getAttribute("value")).toBe(
            "DÓSTLUQ",
        );
        const box = d.querySelector(".search-empty .search-suggestions")!;
        expect(
            box
                .querySelector("a.search-suggestion-topic")
                ?.getAttribute("href"),
        ).toBe(origin + "/az/topics/friends");
        expect(box.querySelector("a strong")?.textContent).toBe(
            "Dostluq və etibar",
        );
        expect(d.querySelectorAll(".search-topics a.topic-chip").length).toBe(
            12,
        );
        const form = box.querySelector("form")!;
        expect(form.getAttribute("method")).toBe("post");
        expect(form.getAttribute("action")).toBe(url);
        expect(
            form.querySelector(".search-suggestion-retry strong")?.textContent,
        ).toBe("dost");
        const fields = formFields(form);
        expect(fields).toEqual({ _token: csrf, q: "dost", ...filters });
        const { document: retried } = await post(fields);
        expect(retried.querySelector("article h2")?.textContent.trim()).toBe(
            retryStory.title,
        );
        expect(retried.querySelector(".search-suggestions")).toBeNull();
    });

    test("only localized label matches suggest a parent, even without a subtopic archive", async () => {
        for (const [locale, q, parent, retry] of [
            ["az", "aile", "family", "ailə"],
            ["az", "AILE", "family", "ailə"],
            ["az", "Birtərəfli dostluq", "friends", null],
            ["en", "Mental health", "wellbeing", null],
            ["de", "Korper", "wellbeing", null],
            ["ja", "友情", "friends", null],
            ["ja", "罪悪感", "values", null], // Exact, despite 親としての罪悪感 under parenthood.
            ["ko", "질투", "relationships", null],
        ] as const) {
            const { document: d } = await post(
                { q },
                origin + "/" + locale + "/search",
            );
            expect(
                d
                    .querySelector(".search-suggestion-topic")
                    ?.getAttribute("href"),
            ).toBe(origin + "/" + locale + "/topics/" + parent);
            expect(
                d
                    .querySelector(".search-suggestions [name=q]")
                    ?.getAttribute("value") ?? null,
            ).toBe(retry);
        }
        for (const q of [
            "",
            "constructor",
            "__proto__",
            "dostluq <private-input>",
        ]) {
            const { document: d } = await post({ q });
            expect(d.querySelector(".search-suggestions")).toBeNull();
            expect(d.querySelector("private-input")).toBeNull();
        }
        const wrongLocale = await post({ q: "dostluq" }, origin + "/en/search");
        expect(
            wrongLocale.document.querySelector(".search-suggestions"),
        ).toBeNull();
        const tied = await post({ q: "秘密" }, origin + "/ja/search");
        expect(tied.document.querySelector(".search-suggestions")).toBeNull();
    });

    test("empty results, category-only, child-only, CJK and immediate withdrawal", async () => {
        const { document: empty } = await post({ q: "<unsafe-query>" });
        expect(empty.querySelector("unsafe-query")).toBeNull();
        expect(empty.querySelector(".search-empty")).not.toBeNull();
        expect(
            empty.querySelectorAll(".search-topics a.topic-chip").length,
        ).toBe(12);
        const { document: money } = await post({ category: "money" });
        expect(money.querySelector("article h2")?.textContent.trim()).toBe(
            "Story -2",
        );
        expect(money.querySelector("mark")).toBeNull();
        const { document: siblings } = await post({ subtopic: "siblings" });
        expect(
            siblings.querySelector("#search-results-summary strong")
                ?.textContent,
        ).toBe("1");
        const { document: ja } = await post(
            { q: "家族" },
            origin + "/ja/search",
        );
        expect(ja.querySelector("article mark")?.textContent).toBe("家族");
        await env.db
            .prepare("UPDATE stories SET status='withdrawn' WHERE public_id=?")
            .bind("synthetic--3")
            .run();
        expect(
            (
                await post({ subtopic: "siblings", q: term })
            ).document.querySelector("article"),
        ).toBeNull();
    });

    test("invalid filters, brackets, unknown keys, mismatches and bad page numbers are rejected", async () => {
        for (const fields of [
            { category: "unknown" },
            { category: "__proto__" },
            { category: "family", subtopic: "salary" },
            { subtopic: "constructor" },
            { "q[]": "foo" },
            { "category[0]": "family" },
            { "subtopic[]": "mother" },
            { q: "a".repeat(catalog.queryLimit + 1) },
            { choice: "invalid" },
        ]) {
            expect((await post(fields)).status).toBe(422);
        }
        for (const page of ["0", "-1", "01", "1.5", "999999999999999999999"]) {
            expect((await post({ q: term, page })).status).toBe(404);
        }
    });
});

const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const launch = (engine: typeof chromium) =>
    engine.launch({
        executablePath:
            engine === chromium && existsSync(chrome) ? chrome : undefined,
    });

async function searchPage(
    browser: Browser,
    base: string,
    javaScriptEnabled: boolean,
) {
    const page = await browser.newPage({
        viewport: { width: 320, height: 780 },
        serviceWorkers: "block",
        javaScriptEnabled,
    });
    page.setDefaultTimeout(10000);
    await page.route("**/*", (route) =>
        route
            .request()
            .url()
            .startsWith(base + "/")
            ? route.continue()
            : route.abort(),
    );
    await page.goto(base + "/az/search");
    return page;
}

for (const engine of [chromium, webkit]) {
    test(
        engine.name() +
            " validates search by code point with and without JavaScript",
        async () => {
            const browser = await launch(engine);
            const { mf } = await lab();
            try {
                const base = (await mf.ready).origin;
                for (const js of [true, false]) {
                    const page = await searchPage(browser, base, js);
                    const input = page.locator("#feed-search");
                    for (const [query, valid] of [
                        [astral.repeat(61), true],
                        [fullQuery, true],
                        ["a".repeat(119) + astral, true],
                        [fullQuery + astral, false],
                        ["a".repeat(121), false],
                        [fullQuery + astral + astral, false],
                        ["  " + fullQuery + "  ", true],
                    ] as const) {
                        // Real text insertion exposes native UTF-16 maxlength truncation.
                        await input.clear();
                        await input.focus();
                        await page.keyboard.insertText(query);
                        const context = "JS=" + js + ", units=" + query.length;
                        expect(await input.inputValue(), context).toBe(query);
                        expect(
                            await input.evaluate((field: HTMLInputElement) =>
                                field.checkValidity(),
                            ),
                            context,
                        ).toBe(valid);
                        const warning = page.locator("#search-limit-error");
                        if (js && !valid) {
                            const count =
                                Array.from(query.trim()).length -
                                catalog.queryLimit;
                            expect(await warning.innerText()).toContain(
                                String(count),
                            );
                            expect(
                                await input.getAttribute("aria-invalid"),
                            ).toBe("true");
                        } else {
                            expect(await warning.isVisible()).toBe(false);
                        }
                    }
                    await page.close();
                }
            } finally {
                await browser.close();
                await mf.dispose();
            }
        },
    );
}

test("mobile topic narrowing, focus and POST pagination with and without JavaScript", async () => {
    const browser = await launch(chromium);
    const { mf } = await lab([
        ranked,
        retryStory,
        ...Array.from({ length: size }, (_, i) => row(i + 1)),
    ]);
    try {
        const base = (await mf.ready).origin;
        const url = base + "/az/search";
        const open = async (javaScriptEnabled: boolean) => {
            const page = await searchPage(browser, base, javaScriptEnabled);
            const requests: string[] = [];
            page.on("request", (request) => {
                if (request.method() === "POST") requests.push(request.url());
            });
            const submit = async (selector: string) => {
                const whenSent = page.waitForResponse(
                    (r) => r.request().method() === "POST",
                );
                await page.locator(selector).click();
                expect((await whenSent).status()).toBe(200);
            };
            return { page, submit, requests };
        };
        const { page, submit, requests } = await open(true);
        const child = page.locator("#search-subtopic");
        expect(await child.isDisabled()).toBe(true);
        await page.selectOption("#search-category", "family");
        expect(await child.locator("option").count()).toBe(7);
        await child.selectOption("mother");
        await page.fill("#feed-search", term);
        await submit(".search-form button");
        await page.waitForSelector("#search-results-summary:focus");
        expect(await child.inputValue()).toBe("mother");
        expect(
            await page.evaluate(
                () => document.documentElement.scrollWidth <= window.innerWidth,
            ),
        ).toBe(true);
        await submit(".pagination button.pagination-number");
        await page.waitForSelector(
            '.pagination [aria-current="page"]:text-is("2")',
        );
        expect(await page.locator("article").count()).toBe(1);
        expect(await page.inputValue("#feed-search")).toBe(term);
        await page.selectOption("#search-category", "money");
        expect(await child.inputValue()).toBe("");
        await submit(".search-form button");
        await page.waitForSelector("#search-empty-title:focus");
        expect(page.url()).toBe(url);
        expect(requests).toEqual([url, url, url]);

        const native = await open(false);
        await native.page.fill("#feed-search", term);
        await native.page.selectOption("#search-subtopic", "mother");
        await native.submit(".search-form button");
        expect(await native.page.inputValue("#search-category")).toBe("family");
        expect(await native.page.locator("article").count()).toBe(size);
        await native.submit(".pagination button.pagination-number");
        expect(await native.page.locator("article").count()).toBe(1);
        expect(await native.page.inputValue("#feed-search")).toBe(term);
        expect(native.page.url()).toBe(url);
        expect(native.requests).toEqual([url, url]);

        for (const browser of [{ page, submit, requests }, native]) {
            await browser.page.goto(url);
            await browser.page.fill("#feed-search", "dostluq");
            await browser.submit(".search-form button");
            await browser.page.waitForSelector(".search-suggestion-retry");
            await browser.submit(".search-suggestion-retry");
            await browser.page.waitForSelector("#search-results-summary");
            expect(await browser.page.inputValue("#feed-search")).toBe("dost");
            expect(await browser.page.locator("article").count()).toBe(1);
            expect(browser.page.url()).toBe(url);
            expect(browser.requests.slice(-2)).toEqual([url, url]);
        }
    } finally {
        await browser.close();
        await mf.dispose();
    }
});

test("preview uses locale folding and preserves whole graphemes", () => {
    for (const code of ["az", "tr"]) {
        for (const [body, term, match] of [
            ["I və İ", "i", "İ"],
            ["i I", "ı", "I"],
            ["ı i", "İ", "i"],
            ["İ ı", "I", "ı"],
            ["I\u0307 i", "i", "I\u0307"],
            ["x👩‍💻 çay", "cay", "çay"],
        ] as const)
            expect(preview(body, term, code, 160)?.match).toBe(match);
        expect(preview("I", "i", code, 160)).toBeNull();
    }
});

for (const [name, sample] of Object.entries(previewCases)) {
    test("preview keeps whole graphemes on both edges: " + name, () => {
        const { body, query, limit, expected } = sample;
        expect(preview(body, query, "az", limit)).toEqual(expected);
    });
}

test("bounded FTS and unindexed plans agree at the cap and on literal searches", async () => {
    const { mf, db } = await lab(
        Array.from({ length: size + 2 }, (_, i) => ({
            ...row(i),
            title: i < size ? 'İşıq "ev"' : "Yol",
            body: i <= size ? "açıq, küçə %_!" : "açıq, küçə",
            status: i === 1 ? "hidden" : "public",
        })),
    );
    try {
        for (const q of ["işıq", '"ev"', "küçə", "%_!", "yol", "İ", "yoxdur"]) {
            const fields = {
                q,
                category: "family",
                subtopic: "mother",
                page: 1,
            };
            const get = (indexed: boolean) =>
                searchQuery(
                    db,
                    "az",
                    "2026-12-25 00:00:00",
                    fields,
                    indexed,
                ).all<{ public_id: string; search_total: number }>();
            const [fast, plain] = await Promise.all([get(true), get(false)]);
            expect(fast.results, q).toEqual(plain.results);
            expect(
                fast.results.some((r) => r.public_id === "synthetic-1"),
            ).toBe(false);
            if (q === "işıq" || q === '"ev"')
                expect(fast.results[0]?.search_total).toBe(size - 1);
            if (q === "%_!") expect(fast.results[0]?.search_total).toBe(size);
        }
    } finally {
        await mf.dispose();
    }
});
