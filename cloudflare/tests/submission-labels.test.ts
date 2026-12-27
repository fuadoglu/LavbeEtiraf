import { expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { parseHTML } from "linkedom";
import { languages } from "../src/data";
import { lab, now, origin } from "./lab";

test("UI-48: show the submission channel, never infer legacy authorship from a display name", async () => {
    const kinds = ["staff", "guest", "ai", "unknown"] as const;
    const rows = languages.flatMap((l) =>
        kinds.map((kind, i) => ({
            public_id: randomUUID(),
            locale: l.code,
            category_key: "family",
            subtopic: null,
            status: "public",
            published_at: now,
            title: "Synthetic edition " + i,
            body: "Sample text for edition " + i,
            author_alias: "Alias " + l.code + i,
            kind,
        })),
    );
    const { mf, db } = await lab(rows);
    const get = async (path: string) => {
        const r = await mf.dispatchFetch(origin + path);
        expect(r.status).toBe(200);
        const html = await r.text();
        expect(html).not.toContain("internal-marker");
        return parseHTML(html).document;
    };
    try {
        await db.batch(
            rows.map(({ kind, public_id }) =>
                kind === "guest"
                    ? db
                          .prepare(
                              "INSERT INTO ownership(story,recovery_hash) SELECT id,? FROM stories WHERE public_id=?",
                          )
                          .bind("internal-marker-" + public_id, public_id)
                    : db
                          .prepare(
                              "UPDATE stories SET origin=? WHERE public_id=?",
                          )
                          .bind(kind === "unknown" ? "guest" : kind, public_id),
            ),
        );
        for (const l of languages) {
            const base = "/" + l.segment;
            const home = await get(base);
            const cards = Array.from(
                home.querySelectorAll("article.story-card"),
            );
            expect(cards).toHaveLength(4);
            for (const r of rows.filter((r) => r.locale === l.code)) {
                const label = l.automation[`submission_${r.kind}`];
                const card = cards.find(
                    (c) =>
                        c.querySelector(".story-author")?.textContent ===
                        r.author_alias,
                )!;
                expect(
                    card.querySelector("span.story-submission[data-nosnippet]")
                        ?.textContent,
                ).toBe(label);
                const page = await get(base + "/confession/" + r.public_id);
                const byline = page.querySelector(".confession-author-meta")!;
                expect(byline.querySelector("bdi")?.textContent).toBe(
                    r.author_alias,
                );
                const a = byline.querySelector(
                    "[data-nosnippet] a.story-submission",
                )!;
                expect(a.textContent).toBe(label);
                expect(a.getAttribute("href")).toBe(
                    origin + base + "/editorial-policy",
                );
                expect(a.getAttribute("aria-label")).toBe(
                    label + " · " + l.publisher["editorial-policy"].title,
                );
                expect(
                    page.querySelector('script[type="application/ld+json"]')
                        ?.textContent,
                ).not.toContain(label);
            }
        }
        // Older staff publications can predate the explicit origin column.
        await db
            .prepare(
                "INSERT INTO staff_users(id,name,email) VALUES('internal-marker','Test','editor@example.invalid')",
            )
            .run();
        const old = rows[3]!;
        await db
            .prepare(
                "UPDATE stories SET staff_actor='internal-marker' WHERE public_id=?",
            )
            .bind(old.public_id)
            .run();
        const oldPage = await get(
            "/" + languages[0]!.segment + "/confession/" + old.public_id,
        );
        expect(
            oldPage.querySelector(".confession-author-meta .story-submission")
                ?.textContent,
        ).toBe(languages[0]!.automation.submission_staff);
    } finally {
        await mf.dispose();
    }
});

test("UI-48: later feed pages retain labels, exact pagination and indexing without a lookahead card", async () => {
    const rows = Array.from({ length: 25 }, (_, i) => ({
        public_id: randomUUID(),
        locale: "en",
        category_key: "family",
        subtopic: null,
        status: "public",
        published_at: now,
        title: "Sample " + i,
        body: "Synthetic edition " + i,
        author_alias: "Fixture " + i,
    }));
    const { mf, db } = await lab(rows);
    try {
        await db.prepare("UPDATE stories SET origin='staff'").run();
        const page = async (q: string) => {
            const response = await mf.dispatchFetch(origin + "/en?" + q);
            expect(response.status).toBe(200);
            return parseHTML(await response.text()).document;
        };
        const second = await page("page=2");
        expect(
            second.querySelectorAll("article .story-submission"),
        ).toHaveLength(12);
        expect(
            second.querySelector('link[rel="next"]')?.getAttribute("href"),
        ).toBe(origin + "/en?page=3");
        expect(second.querySelector("meta[name=robots]")).toBeNull();
        expect(second.querySelector("link[hreflang]")).toBeNull();
        expect(
            (await page("page=3")).querySelectorAll(
                "article .story-submission",
            ),
        ).toHaveLength(1);
        await db.prepare("UPDATE stories SET approved=0 WHERE id=1").run();
        for (const q of [
            "page=2",
            "sort=weekly&page=2",
            "sort=popular&page=2",
        ]) {
            const last = await page(q);
            expect(
                last.querySelectorAll("article .story-submission"),
            ).toHaveLength(12);
            expect(last.querySelector('link[rel="next"]')).toBeNull();
            if (q.startsWith("sort"))
                expect(
                    last
                        .querySelector("meta[name=robots]")
                        ?.getAttribute("content"),
                ).toContain("noindex");
        }
        expect((await mf.dispatchFetch(origin + "/en?page=3")).status).toBe(
            404,
        );
    } finally {
        await mf.dispose();
    }
});
