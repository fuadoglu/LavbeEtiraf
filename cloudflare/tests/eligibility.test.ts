import { expect, test } from "vitest";
import { lab, origin, insert, values } from "./lab";
import { parseHTML } from "linkedom";
test("0,1,4,5,6 and removal: visibility and distinct subtopics", async () => {
    const { mf, db } = await lab();
    try {
        for (let i = 0; i <= 6; i++) {
            if (i)
                await db
                    .prepare(insert)
                    .bind(
                        ...values({
                            public_id: "id" + i,
                            locale: "az",
                            category_key: "family",
                            subtopic: "mother",
                            title: "T" + i,
                            body: "fixture" + Math.max(2, i),
                            status: "public",
                            published_at: "2026-12-10 00:00:00",
                        }),
                    )
                    .run();
            for (const [path, threshold] of [
                ["", 1],
                ["/topics/family", 6],
                ["/topics/family/mother", 6],
            ] as const) {
                const r = await mf.dispatchFetch(origin + "/az" + path);
                if (!i && path.endsWith("/mother")) {
                    expect(r.status).toBe(404);
                    continue;
                }
                const doc = parseHTML(await r.text()).document;
                expect(r.status).toBe(200);
                expect(!!doc.querySelector("meta[name=robots]")).toBe(
                    i < threshold,
                );
                expect(!!doc.querySelector("link[hreflang=az]")).toBe(
                    i >= threshold,
                );
                expect(doc.querySelector("link[hreflang=en]")).toBeNull();
            }
        }
        await db
            .prepare(
                "UPDATE stories SET status='deleted', ever_public=1, deleted_at='2026-12-16 00:00:00' WHERE id=6",
            )
            .run();
        for (const path of [
            "/az",
            "/sitemap-az-1.xml",
            "/az/topics/family/mother",
            "/az/search",
        ]) {
            const res = await mf.dispatchFetch(
                origin + path,
                path.endsWith("search")
                    ? {
                          method: "POST",
                          headers: {
                              Origin: "http://localhost",
                              Cookie: "__Host-lavbe-csrf=" + "s".repeat(43),
                              "X-CSRF-Token": "s".repeat(43),
                              "Content-Type":
                                  "application/x-www-form-urlencoded",
                          },
                          body: "q=fixture6",
                      }
                    : {},
            );
            const html = await res.text();
            expect(res.status).toBe(200);
            expect(
                path.endsWith("/search")
                    ? parseHTML(html).document.querySelector("main")
                          ?.textContent
                    : html,
            ).not.toContain("fixture6");
            expect(html).not.toContain("/confession/id6");
            if (path.endsWith(".xml"))
                expect(html).not.toContain("family/mother");
        }
        expect(
            (await mf.dispatchFetch(origin + "/az/confession/id6")).status,
        ).toBe(410);
    } finally {
        await mf.dispose();
    }
});

test("same visibility rule for edits, scheduling, topic moves and restoration without stale XML or breadcrumbs", async () => {
    const rows = Array.from({ length: 5 }, (_, i) => ({
        public_id: "00000000-0000-4000-8000-" + String(i + 1).padStart(12, "0"),
        locale: "az",
        category_key: "family",
        subtopic: "mother",
        status: "public",
        published_at: "2026-12-01 00:00:00",
        title: "Fixture " + i,
        body: "Sample " + i,
    }));
    const { mf, db } = await lab(rows);
    const base = origin + "/az",
        category = base + "/topics/family",
        path = category + "/mother",
        detail = base + "/confession/" + rows[4]!.public_id;
    try {
        for (const [changes, eligible, visible] of [
            ["status='public'", true, true],
            ["published_at='2027-01-01 00:00:00'", false, false],
            [
                "published_at='2026-12-01 00:00:00',content_hash=(SELECT content_hash FROM stories WHERE id=1)",
                false,
                true,
            ],
            [
                "content_hash='v2',body='Fixture changed',category_key='work',subtopic=NULL",
                false,
                true,
            ],
            ["category_key='family',subtopic='mother'", true, true],
            ["status='hidden'", false, false],
            ["status='public'", true, true],
            ["deleted_at='2026-12-15 00:00:00'", false, false],
        ] as const) {
            await db
                .prepare("UPDATE stories SET " + changes + " WHERE id=5")
                .run();
            const [feed, xml, item] = await Promise.all(
                [path, origin + "/sitemap-az-1.xml", detail].map(
                    async (u) => await (await mf.dispatchFetch(u)).text(),
                ),
            );
            expect(xml!.includes("<loc>" + detail + "</loc>")).toBe(visible);
            expect(item!.includes('<h1 id="confession-title"')).toBe(visible);
            for (const target of [category, path])
                expect(xml!.includes("<loc>" + target + "</loc>")).toBe(
                    eligible,
                );
            expect(
                !!parseHTML(feed!).document.querySelector("meta[name=robots]"),
            ).toBe(!eligible);
            const page = parseHTML(item!).document;
            if (visible) {
                const json = JSON.parse(
                    page.querySelector('script[type="application/ld+json"]')!
                        .textContent!,
                );
                expect(json).toMatchObject({
                    "@type": "WebPage",
                    url: detail,
                    inLanguage: "az",
                    name: rows[4]!.title,
                    datePublished: "2026-12-01T00:00:00+00:00",
                });
                expect(
                    json.breadcrumb.itemListElement.map(
                        (v: { item: string }) => v.item,
                    ),
                ).toEqual(
                    [...page.querySelectorAll(".confession-breadcrumb a")]
                        .map((a) => a.getAttribute("href"))
                        .concat(detail),
                );
            }
        }
    } finally {
        await mf.dispose();
    }
}, 90000);
