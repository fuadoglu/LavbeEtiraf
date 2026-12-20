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
        async ({ path, expected, fields, method }) => {
            const res = await running.mf.dispatchFetch(origin + path, {
                method,
                redirect: "manual",
                ...(method === "POST"
                    ? {
                          body: new URLSearchParams(fields).toString(),
                          headers: {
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
            if (res.status !== 200) return;
            expect(res.headers.get("Content-Type")?.split(";")[0]).toBe(
                expected.response,
            );
            if (expected.response === "application/xml")
                expect(html).toBe(expected.body);
            else {
                expect(project(html)).toEqual(project(expected.body));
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
