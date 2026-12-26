import { parseHTML } from "linkedom";
import { expect, test } from "vitest";
import { lang } from "../src/data";
import { lab, now, origin } from "./lab";

const story = (id: number) => ({
    public_id: "sample-" + id,
    locale: "az",
    category_key: "family",
    subtopic: "mother",
    status: "public",
    published_at: now,
    title: "Synthetic " + id,
    body: "Repeated synthetic text",
});

test("both home panels count visible stories across pages using the selected sort and locale", async () => {
    const l = lang("az")!;
    const { mf, db } = await lab([
        ...Array.from({ length: 25 }, (_, i) => story(i)),
        // Monday midnight in Baku and the preceding second.
        {
            ...story(25),
            category_key: "work",
            subtopic: null,
            published_at: "2026-12-13 20:00:00",
        },
        {
            ...story(26),
            category_key: "work",
            subtopic: null,
            published_at: "2026-12-13 19:59:59",
        },
        { ...story(27), locale: "en" },
        { ...story(28), published_at: "2026-12-16 12:00:01" },
        { ...story(29), status: "hidden" },
        story(30),
        story(31),
        story(32),
    ]);
    try {
        await db.batch([
            db
                .prepare(
                    "UPDATE stories SET deleted_at=? WHERE public_id='sample-30'",
                )
                .bind(now),
            db.prepare(
                "UPDATE stories SET approved=0 WHERE public_id='sample-31'",
            ),
            db.prepare(
                "UPDATE stories SET public_revision=42 WHERE public_id='sample-32'",
            ),
        ]);
        for (const sort of ["new", "weekly", "popular"]) {
            const work = sort === "weekly" ? 1 : 2;
            const suffix = sort === "new" ? "" : "?sort=" + sort;
            for (const page of [1, 2, 3]) {
                const pagination =
                    page === 1 ? "" : (suffix ? "&" : "?") + "page=" + page;
                const res = await mf.dispatchFetch(
                    origin + "/az" + suffix + pagination,
                );
                expect(res.status).toBe(200);
                const d = parseHTML(await res.text()).document;
                expect(d.querySelectorAll(".story-card")).toHaveLength(
                    page === 3 ? 1 + work : 12,
                );
                expect(d.querySelector(".topic-volume")).toBeNull();
                for (const panel of [
                    ".feed-topic-sidebar",
                    ".feed-topic-picker-mobile",
                ]) {
                    const links = d.querySelectorAll(
                        panel + " .topic-chip[data-topic]",
                    );
                    expect(links).toHaveLength(12);
                    for (const link of links) {
                        const key = link.getAttribute("data-topic")!;
                        const count =
                            key === "family" ? 25 : key === "work" ? work : 0;
                        expect(
                            link.querySelector(".topic-chip-count")
                                ?.textContent,
                        ).toBe(String(count));
                        expect(link.getAttribute("aria-label")).toBe(
                            l.categories[key]!.label +
                                ", " +
                                l.ui.topic_count +
                                " " +
                                count,
                        );
                        expect(link.getAttribute("href")).toBe(
                            origin + "/az/topics/" + key + suffix,
                        );
                    }
                }
            }
        }
    } finally {
        await mf.dispose();
    }
});

test("topic totals and links reflect the whole filter even for a short last page", async () => {
    const { mf, db } = await lab(
        Array.from({ length: 13 }, (_, i) => ({
            ...story(i),
            locale: "pt-BR",
            published_at: i < 4 ? now : "2026-12-01 00:00:00",
        })),
    );
    const base = origin + "/pt-br";
    const read = async (path: string) => {
        const res = await mf.dispatchFetch(base + path);
        expect(res.status).toBe(200);
        return parseHTML(await res.text()).document;
    };
    const check = async (total: number, suffix = "") => {
        const d = await read("/topics/family" + suffix);
        expect(d.querySelector(".topic-chip-count")).toBeNull();
        expect(d.querySelector(".topic-volume strong")?.textContent).toBe(
            String(total),
        );
        const link = d.querySelector(".topic-volume a");
        if (total >= 1 && total <= 4) {
            expect(link?.getAttribute("href")).toBe(base);
            expect(link?.textContent).toBe(lang("pt-br")!.ui.all_confessions);
        } else expect(link).toBeNull();
    };
    try {
        await check(13);
        await check(13, "?page=2");
        await check(4, "?sort=weekly");
        const sub = await read("/topics/family/mother");
        expect(
            sub.querySelector(".topic-volume, .topic-chip-count"),
        ).toBeNull();
        for (const total of [12, 5, 4, 1, 0]) {
            await db
                .prepare("UPDATE stories SET status='withdrawn' WHERE id>?")
                .bind(total)
                .run();
            await check(total, "?sort=popular");
            const d = await read("");
            expect(d.querySelectorAll(".topic-chip-count")).toHaveLength(24);
            expect(
                d.querySelector('[data-topic="family"] .topic-chip-count')
                    ?.textContent,
            ).toBe(String(total));
        }
    } finally {
        await mf.dispose();
    }
});
