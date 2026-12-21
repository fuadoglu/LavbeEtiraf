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
