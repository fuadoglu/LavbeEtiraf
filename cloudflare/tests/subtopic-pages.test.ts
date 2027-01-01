import { parseHTML } from "linkedom";
import { expect, test } from "vitest";
import { insert, lab, now, origin, values } from "./lab";

const family = origin + "/az/topics/family";
const mother = family + "/mother";
const story = (n: number, text = n) => ({
    public_id: "00000000-0000-4000-8000-" + String(n).padStart(12, "0"),
    title: "Story " + n,
    body: "Synthetic body " + text,
    locale: "az",
    category_key: "family",
    subtopic: "mother",
    status: "public",
    published_at: n === 1 ? "2026-12-13 19:59:59" : now,
});

test("DISC-04 and SEO-19: select the first visible local story per text before sorting and paging a subtopic", async () => {
    const { mf, db } = await lab([
        { ...story(90, 1), locale: "en" },
        { ...story(91, 1), status: "hidden" },
        ...Array.from({ length: 12 }, (_, i) => story(i + 1)),
        story(13, 1),
    ]);
    const get = (url: string, method = "GET") =>
        mf.dispatchFetch(url, { redirect: "manual", method });
    const read = async (url: string) => {
        const response = await get(url);
        expect(response.status, url).toBe(200);
        const doc = parseHTML(await response.text()).document;
        return {
            titles: [...doc.querySelectorAll(".story-title a")].map((a) =>
                a.textContent.trim(),
            ),
            next: doc.querySelector("link[rel=next]")?.getAttribute("href"),
        };
    };
    try {
        const first = await read(mother);
        const weekly = Array.from(
            { length: 11 },
            (_, i) => story(12 - i).title,
        );
        expect(first.titles).toEqual([...weekly, story(1).title]);
        expect(first.next).toBeUndefined();
        for (const method of ["GET", "HEAD"]) {
            for (const query of [
                "?page=2",
                "?sort=new&page=2",
                "?sort=popular&page=2",
            ])
                expect((await get(mother + query, method)).status).toBe(404);
        }

        // A newer copy cannot move last week's representative into this week.
        expect((await read(mother + "?sort=weekly")).titles).toEqual(weekly);
        await db
            .prepare("UPDATE stories SET active_supports=99 WHERE public_id=?")
            .bind(story(13).public_id)
            .run();
        await db
            .prepare("UPDATE stories SET active_supports=1 WHERE public_id=?")
            .bind(story(2).public_id)
            .run();
        const popular = await read(mother + "?sort=popular");
        expect(popular.titles[0]).toBe(story(2).title);
        expect(popular.titles).not.toContain(story(13).title);
        expect((await read(family)).titles).toContain(story(13).title);
        expect((await read(family + "?page=2")).titles).toEqual([
            story(1).title,
        ]);
        expect(
            (await get(origin + "/az/confession/" + story(13).public_id))
                .status,
        ).toBe(200);

        await db
            .prepare(insert)
            .bind(...values(story(14)))
            .run();
        const page2 = mother + "?page=2";
        expect((await read(mother)).next).toBe(page2);
        expect((await read(page2)).titles).toEqual([story(1).title]);
        const redirect = await get(mother + "?sort=new&page=2");
        expect(redirect.status).toBe(301);
        expect(redirect.headers.get("Location")).toBe(page2);

        await db
            .prepare("UPDATE stories SET status='hidden' WHERE public_id=?")
            .bind(story(1).public_id)
            .run();
        expect((await read(mother + "?sort=popular")).titles[0]).toBe(
            story(13).title,
        );
        expect((await read(mother + "?sort=weekly&page=2")).titles).toEqual([
            story(2).title,
        ]);
    } finally {
        await mf.dispose();
    }
});
