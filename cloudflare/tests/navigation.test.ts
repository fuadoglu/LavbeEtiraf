import { expect, test } from "vitest";
import { parseHTML } from "linkedom";
import catalog from "../.generated/catalog.json";
import { lab, origin, now } from "./lab";
import { monday } from "../src/navigation";

test("Baku week boundary and popularity do not change the default order", async () => {
    expect(monday("2026-12-13 19:59:59")).toBe("2026-12-06 20:00:00");
    expect(monday("2026-12-13 20:00:00")).toBe("2026-12-13 20:00:00");
    const dates = [
        "2026-12-13 19:59:59",
        "2026-12-13 20:00:00",
        "2026-12-14 12:00:00",
        "2026-12-17 12:00:00",
    ];
    const { mf, db } = await lab(
        dates.map((published_at, i) => ({
            public_id: "s" + i,
            category_key: "family",
            locale: "az",
            subtopic: "mother",
            status: "public",
            body: "Body " + i,
            title: "Title " + i,
            published_at,
        })),
    );
    try {
        await db
            .prepare(
                "UPDATE stories SET active_supports=1 WHERE public_id='s1'",
            )
            .run();
        await db
            .prepare(
                "UPDATE stories SET commenters=1 WHERE public_id IN ('s0','s3')",
            )
            .run();
        const ids = async (suffix: string) => {
            const r = await mf.dispatchFetch(origin + "/az" + suffix);
            expect(r.status).toBe(200);
            const doc = parseHTML(await r.text()).document;
            return [
                ...doc.querySelectorAll('article a[href*="/confession/"]'),
            ].map((a) => a.getAttribute("href")!.split("/").pop());
        };
        expect(await ids("?sort=weekly")).toEqual(["s2", "s1"]);
        expect(await ids("/topics/family?sort=popular")).toEqual([
            "s0",
            "s1",
            "s2",
        ]);
        expect(await ids("")).toEqual(["s2", "s1", "s0"]);
    } finally {
        await mf.dispose();
    }
});

test("numbered feed pages retain topic and sort, clip previews and count only public activity", async () => {
    const size = catalog.size;
    const { mf, db } = await lab(
        Array.from({ length: size * 3 + 1 }, (_, i) => ({
            public_id: "page-" + i,
            category_key: "family",
            locale: "az",
            subtopic: "mother",
            status: "public",
            body: "A".repeat(catalog.excerpt) + "hidden end " + i,
            title: "Story " + i,
            published_at: now,
        })),
    );
    try {
        await db
            .prepare(
                "UPDATE stories SET active_supports=3,unique_read_count=2501 WHERE id=1",
            )
            .run();
        await db
            .prepare(
                `INSERT INTO reader_comments(story,public_id,author_alias,body,status,approved,origin,published_at)
            VALUES(1,'first','A','first','public',1,'guest',?),
            (1,'later','B','later','public',1,'guest','2099-12-31 00:00:00'),
            (1,'held','C','held','pending',0,'guest',?),
            (1,'automatic','D','automatic','public',1,'ai',?)`,
            )
            .bind(now, now, now)
            .run();
        await db
            .prepare(
                "INSERT INTO reader_continuations(story,status,approved,body,published_at) VALUES (1,'public',1,'More',?)",
            )
            .bind(now)
            .run();
        const base = origin + "/az/topics/family?sort=popular";
        const response = await mf.dispatchFetch(base);
        expect(response.status).toBe(200);
        const doc = parseHTML(await response.text()).document;
        const article = doc.querySelector(".story-card")!;
        expect(article.querySelector(".story-excerpt")?.textContent).toBe(
            "A".repeat(catalog.excerpt - 1) + "…",
        );
        expect(article.querySelector(".story-activity")).not.toBeNull();
        expect(
            [...article.querySelectorAll(".story-stat")].map((s) =>
                s.textContent.trim(),
            ),
        ).toEqual(["2,501", "1", "3"]);
        expect(doc.querySelectorAll(".story-card-footer").length).toBe(1);
        const numbers = doc.querySelectorAll(".pagination a.pagination-number");
        expect([...numbers].map((n) => n.getAttribute("href"))).toEqual([
            base + "&page=2",
            base + "&page=4",
        ]);
        const next = parseHTML(
            await (await mf.dispatchFetch(base + "&page=2")).text(),
        ).document;
        expect(
            next.querySelector(".pagination a[rel=prev]")?.getAttribute("href"),
        ).toBe(base);
        expect(
            next.querySelector(".pagination [aria-current]")?.textContent,
        ).toBe("2");
        expect(
            next.querySelector(".pagination a[rel=next]")?.getAttribute("href"),
        ).toBe(base + "&page=3");
    } finally {
        await mf.dispose();
    }
});
