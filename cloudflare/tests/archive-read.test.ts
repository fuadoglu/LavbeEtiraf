import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { visible } from "../src/data";
import { lab, now } from "./lab";

const pageSql = readFileSync("operations/archive-page.sql", "utf8");
const checkSql = readFileSync("operations/archive-check.sql", "utf8");

type Edition = {
    id: string;
    public_revision: number | null;
    visibility_version: number;
    subtopic_version: number;
};
test("CF-02 CF-10: archive pages use the public cursor and only approved editions", async () => {
    const { db, mf } = await lab();
    try {
        const run = (sql: string) => db.prepare(sql).run();
        const read = async () => {
            const editions: Edition[] = [];
            let reads = 0;
            const pages: number[] = [];
            for (;;) {
                const page = await db
                    .prepare(pageSql)
                    .bind(editions.at(-1)?.id ?? "", now)
                    .all<Edition>();
                expect(page.meta.rows_written).toBe(0);
                reads += page.meta.rows_read;
                pages.push(page.results.length);
                for (const row of page.results) {
                    expect(row.id > (editions.at(-1)?.id ?? "")).toBe(true);
                    const {
                        id,
                        public_revision,
                        visibility_version,
                        subtopic_version,
                    } = row;
                    editions.push({
                        id,
                        public_revision,
                        visibility_version,
                        subtopic_version,
                    });
                }
                if (page.results.length < 100) break;
            }
            const check = await db.prepare(checkSql).bind(now).all<Edition>();
            expect(check.meta.rows_written).toBe(0);
            expect(editions).toEqual(check.results);
            const oracle = await db
                .prepare(
                    "SELECT public_id FROM stories WHERE " +
                        visible +
                        " ORDER BY public_id",
                )
                .bind(now)
                .raw<string>();
            expect(editions.map((e) => e.id)).toEqual(oracle.flat());
            return { pages, reads, checkReads: check.meta.rows_read };
        };

        expect((await read()).pages).toEqual([0]);
        await run(`WITH RECURSIVE seed(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM seed WHERE i<1575)
            INSERT INTO stories(id,public_id,locale,category_key,status,ever_public,approved,published_at,
                title,body,folded_title,folded_body,content_hash,public_revision)
            SELECT i,printf('sample-%04d',1576-i),'en','family','public',1,1,'2026-12-01 00:00:00',
                'sample','original','sample','original','fixture',1 FROM seed`);
        await run(`INSERT INTO write_revisions(story,revision,title,body,reviews_open,status,submitted_at,submission_key_hash,payload_fingerprint)
            SELECT id,1,title,body,1,'approved',published_at,public_id,'fixture' FROM stories`);
        await db
            .prepare(
                "UPDATE stories SET published_at=?,locale='pt-BR',subtopic='mother' WHERE id=1575",
            )
            .bind(now)
            .run();
        expect(await db.prepare(pageSql).bind("", now).first()).toMatchObject({
            id: "sample-0001",
            locale: "pt-br",
            category: "family",
            subtopic: "mother",
            title: "sample",
            body: "original",
            public_revision: 1,
        });
        const all = await read();
        expect(all.pages).toEqual([...Array(15).fill(100), 75]);
        // Compare the observed OFFSET shape on the same all-public fixture.
        let baseline = 0;
        for (let i = 0; i < all.pages.length; i++) {
            const result = await db
                .prepare(
                    `SELECT public_id AS id, lower(locale) AS locale, category_key AS category, subtopic, title, body
                 FROM stories WHERE approved=1 AND deleted_at IS NULL AND status='public'
                 ORDER BY public_id LIMIT 100 OFFSET ?`,
                )
                .bind(i * 100)
                .all();
            baseline += result.meta.rows_read;
        }
        expect(all.reads + all.checkReads).toBeLessThan(baseline);
        console.log("Archive reads", {
            baseline,
            pages: all.reads,
            check: all.checkReads,
        });
        expect(all.reads).toBeLessThanOrEqual(1575 * 4);
        expect(all.checkReads).toBeLessThanOrEqual(1575 * 4);
        await run("UPDATE stories SET status='hidden' WHERE id>107");
        await run("UPDATE stories SET status='withdrawn' WHERE id=1");
        await run("UPDATE stories SET deleted_at=published_at WHERE id=2");
        await run("UPDATE stories SET approved=0 WHERE id=3");
        await run(
            "UPDATE stories SET published_at='2026-12-16 12:00:01' WHERE id=4",
        );
        await run("UPDATE stories SET public_revision=2 WHERE id=5");
        await run("UPDATE write_revisions SET status='pending' WHERE story=6");
        await run("UPDATE stories SET body='changed' WHERE id=7");
        expect((await read()).pages).toEqual([100, 0]);
        await run("UPDATE stories SET deleted_at=NULL WHERE id=2");
        expect((await read()).pages).toEqual([100, 1]);
    } finally {
        await mf.dispose();
    }
});
