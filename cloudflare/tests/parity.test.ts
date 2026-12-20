import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, describe, test, expect } from "vitest";
import { parseHTML } from "linkedom";
import { lab, origin } from "./lab";

const { rows, requests } = JSON.parse(
    execFileSync("python3", ["-B", "scripts/oracle.py"], {
        maxBuffer: 48 * 1024 * 1024,
        encoding: "utf8",
    }),
);
function project(body: string) {
    const { document: d } = parseHTML(body);
    const tags = [
        ...d.querySelectorAll(
            'meta[property],meta[name="description"],meta[name="robots"],meta[name="twitter:card"]',
        ),
    ]
        .map((m) => [
            m.getAttribute("property") ?? m.getAttribute("name"),
            m.getAttribute("content"),
        ])
        .sort();
    const links = [
        ...d.querySelectorAll(
            'head link[rel="alternate"],head link[rel="canonical"],head link[rel="next"],head link[rel="icon"],head link[rel="apple-touch-icon"],head link[rel="manifest"]',
        ),
    ]
        .map((a) => [
            a.getAttribute("rel"),
            a.getAttribute("hreflang"),
            a.getAttribute("href"),
        ])
        .sort();
    const stories = [...d.querySelectorAll("a[href]")]
        .filter((a) =>
            /^http:\/\/localhost\/[^/]+\/confession\/[\w-]+$/.test(
                a.getAttribute("href")!,
            ),
        )
        .map((a) => [
            a.getAttribute("href"),
            ...[".story-author", "time", ".story-topic", ".story-open"].map(
                (selector) =>
                    a
                        .closest("article")
                        ?.querySelector(selector)
                        ?.textContent.trim(),
            ),
            a
                .closest("article")
                ?.querySelector(".valley-mark")
                ?.getAttribute("data-scene"),
            a
                .closest("article")
                ?.querySelector("time")
                ?.getAttribute("datetime"),
            a.closest("article")?.querySelector("h2")?.textContent.trim(),
            a
                .closest("article")
                ?.querySelector(".story-excerpt")
                ?.textContent.trim(),
        ]);
    return {
        lang: d.documentElement.lang,
        title: d.title,
        tags,
        links,
        controls: [
            ...d.querySelectorAll(
                ".feed-topic-sidebar .topic-chip, .feed-topic-picker-mobile .topic-chip, .sort-link, .subtopic-links a, .subtopic-trail a",
            ),
        ].map((a) => [
            a.getAttribute("href"),
            a.getAttribute("aria-current"),
            a.textContent.replace(/\s+/g, ""),
        ]),
        art: [...d.querySelectorAll("img.category-sketch")].map(
            (a) => new URL(a.getAttribute("src")!, origin).pathname,
        ),
        stories,
        heading: d.querySelector("h1")?.textContent.trim(),
        schema: [
            ...d.querySelectorAll('script[type="application/ld+json"]'),
        ].map((s) => JSON.parse(s.textContent)),
    };
}
// Compare the anonymous reader task, not random CSRF/idempotency credentials.
function readerSurface(html: string, route: string) {
    const { document: d } = parseHTML(html);
    const main = d.querySelector("main")!;
    if (route === "legal/cookies") {
        expect(main.querySelectorAll(".reader-consent-settings")).toHaveLength(
            3,
        );
    }
    // Blade stacks the dialog next to main. The Worker nests it in the form
    // page. Compare the full dialog independently of its document position.
    const dialog = d.querySelector("#community-rules-dialog");
    if (route === "write") expect(dialog).not.toBeNull();
    dialog?.remove();
    const absolute = (url: string) => new URL(url, origin).href;
    const literal = (node: Element) =>
        node.textContent?.trim().replace(/\s+/g, " ");
    const label = (node: Element) => node.textContent?.replace(/\s+/g, "");
    const field = (node: Element) => {
        const name = node.getAttribute("name");
        const type =
            node.getAttribute("type") ??
            (node.tagName === "INPUT" ? "text" : undefined);
        const secret = name === "_token" || name === "idempotency_key";
        if (secret) expect(!!node.getAttribute("value")).toBe(true);
        return {
            name,
            type,
            tag: node.tagName,
            value: secret ? undefined : (node.getAttribute("value") ?? ""),
            required: node.hasAttribute("required"),
            checked: node.hasAttribute("checked"),
            selected: node.hasAttribute("selected"),
            autocomplete: node.getAttribute("autocomplete"),
            // Linkedom preserves JSX spelling where HTML treats attribute names case-insensitively.
            max:
                node.getAttribute("maxlength") ??
                node.getAttribute("maxLength"),
            min:
                node.getAttribute("minlength") ??
                node.getAttribute("minLength"),
            label: node.tagName === "OPTION" ? literal(node) : undefined,
        };
    };
    const links = (container: Element) =>
        [...container.querySelectorAll("a[href]")].map((a) => [
            absolute(a.getAttribute("href")!),
            a.getAttribute("aria-current"),
            a.getAttribute("aria-label"),
            label(a),
        ]);
    const banner = d.querySelector(".reader-consent-banner");
    const picker = d.querySelector(".language-picker")!;
    return {
        header: links(d.querySelector(".site-header")!),
        footer: links(d.querySelector(".site-footer-navigation")!),
        switcher: [
            absolute(picker.getAttribute("action")!),
            picker.querySelector("[name=return_to]")?.getAttribute("value"),
            [...picker.querySelectorAll("[data-language-option]")].map((a) => [
                a.getAttribute("value"),
                a.getAttribute("aria-current"),
                label(a),
            ]),
        ],
        links: links(main),
        content: [...main.querySelectorAll("h1,h2,summary,label,button")].map(
            (n) => [n.tagName, label(n)],
        ),
        paragraphs: [
            ...main.querySelectorAll(
                "article.reading-page p, .device-empty p, .supported-empty p, .page-heading p, .field-description",
            ),
        ].map(literal),
        notice: banner
            ? [
                  banner.getAttribute("data-cookie-notice"),
                  label(banner),
                  links(banner),
              ]
            : null,
        forms: [
            ...d.querySelectorAll("main form,.reader-consent-banner form"),
        ].map((f) => ({
            method: f.getAttribute("method")?.toLowerCase(),
            action: absolute(f.getAttribute("action")!),
            buttons: [...f.querySelectorAll("button")].map((n) => [
                n.getAttribute("type"),
                n.getAttribute("name"),
                n.getAttribute("value"),
                n.getAttribute("aria-pressed"),
                label(n),
            ]),
            fields: [...f.querySelectorAll("input,select,textarea,option")].map(
                field,
            ),
        })),
        topics: [...main.querySelectorAll(".topic-guide li")].map((n) => [
            n.getAttribute("data-topic"),
            label(n),
        ]),
        dialog: dialog
            ? [...dialog.querySelectorAll("h2,h3,p,button")].map((n) => [
                  n.tagName,
                  literal(n),
                  n.getAttribute("aria-label"),
                  n.hasAttribute("data-dialog-close"),
              ])
            : null,
    };
}

describe("Laravel and workerd", () => {
    let running: Awaited<ReturnType<typeof lab>>;
    beforeAll(async () => {
        running = await lab(rows);
    });
    afterAll(async () => {
        await running?.mf.dispose();
    });
    test.each(requests)(
        "$method $path",
        async ({ path, expected, fields, method, reader }) => {
            const res = await running.mf.dispatchFetch(origin + path, {
                method,
                redirect: "manual",
                ...(method === "POST"
                    ? {
                          body: new URLSearchParams(fields).toString(),
                          headers: {
                              Origin: "http://localhost",
                              Cookie: "__Host-lavbe-csrf=" + "s".repeat(43),
                              "X-CSRF-Token": "s".repeat(43),
                              "Content-Type":
                                  "application/x-www-form-urlencoded",
                          },
                      }
                    : {}),
            });
            const html = await res.text();
            expect(res.status).toBe(expected.status);
            expect(res.headers.get("Location")).toBe(expected.location);
            expect(res.headers.get("X-Robots-Tag")).toBe(expected.robots);
            if (path.endsWith("/manifest.webmanifest")) {
                expect(res.status).toBe(200);
                expect(res.headers.get("Cache-Control")).toBe(expected.cache);
                expect(res.headers.has("Set-Cookie")).toBe(false);
                expect(res.headers.get("Content-Type")?.split(";")[0]).toBe(
                    expected.response,
                );
                expect(JSON.parse(html)).toEqual(JSON.parse(expected.body));
                return;
            }
            expect(res.headers.get("Cache-Control")).toContain("no-store");
            expect(html).not.toContain("Private fixture");
            if (reader)
                expect(res.status).toBe(
                    reader.startsWith("fiction") ? 301 : 200,
                );
            if (res.status !== 200) return;
            expect(res.headers.get("Content-Type")?.split(";")[0]).toBe(
                expected.response,
            );
            if (expected.response === "application/xml")
                expect(html).toBe(expected.body);
            else {
                const oracle = project(expected.body);
                // Blade relies on the exact X-Robots-Tag alone on these three pages.
                // Require workerd to emit the additional explicit privacy meta tag.
                if (["my", "my/device", "write"].includes(reader)) {
                    expect(oracle.tags.some((a) => a[0] === "robots")).toBe(
                        false,
                    );
                    oracle.tags.push(["robots", "noindex,nofollow"]);
                    oracle.tags.sort();
                }
                expect(project(html)).toEqual(oracle);
                if (reader)
                    expect(readerSurface(html, reader)).toEqual(
                        readerSurface(expected.body, reader),
                    );
                if (path.includes("/confession/")) {
                    const text = rows.find((r) =>
                        path.endsWith(r.public_id),
                    ).body;
                    for (const page of [html, expected.body])
                        expect(
                            parseHTML(page).document.querySelector("main")
                                ?.textContent,
                        ).toContain(text);
                }
            }
        },
    );
    test("fails closed without a lab binding or with an external host", async () => {
        const blank = await lab([], false);
        try {
            expect((await blank.mf.dispatchFetch(origin + "/az")).status).toBe(
                403,
            );
            expect(
                (await running.mf.dispatchFetch("https://example.invalid/en"))
                    .status,
            ).toBe(403);
        } finally {
            await blank.mf.dispose();
        }
    });
});
