import { expect, test } from "vitest";
import { parseHTML } from "linkedom";
import { lab, origin } from "./lab";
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
