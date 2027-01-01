import { readdirSync } from "node:fs";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { expect, test } from "vitest";
import { searchQuery } from "../src/search";
import { migrateLab, now } from "./lab";

test("SEARCH-02: upgrade a populated index and follow the approved story across visibility changes", async () => {
    const mf = new Miniflare(
        convertV4MiniflareOptions({
            modules: true,
            script: "export default { fetch() { return new Response(null) } }",
            compatibilityDate: "2026-05-01",
            d1Databases: ["DB"],
            outboundService: () => new Response(null, { status: 403 }),
        }),
    );
    try {
        const db = await mf.getD1Database("DB");
        const upgrade = "0037_public_search.sql";
        const prior = readdirSync("migrations")
            .filter((name) => name.endsWith(".sql") && name < upgrade)
            .sort();
        await migrateLab(db, prior);
        const run = (sql: string) => db.prepare(sql).run();
        const hits = async (q: string) =>
            (
                await db
                    .prepare(
                        "SELECT rowid FROM terms WHERE terms MATCH ? ORDER BY rowid DESC",
                    )
                    .bind(q)
                    .raw<number>()
            ).flat();
        const check = async (q: string, expected: number[]) => {
            expect(await hits(q)).toEqual(expected);
            const { results } = await searchQuery(db, "en", now, {
                q,
                page: 1,
                category: "",
                subtopic: "",
            }).all<{ id: number; search_total: number }>();
            expect(results.map((row) => row.id)).toEqual(expected);
            expect(results[0]?.search_total ?? 0).toBe(expected.length);
        };
        await run(`WITH seed(id,state) AS (VALUES (1,'public'),(2,'public'),(3,'hidden'),(4,'withdrawn'),(5,'public'))
            INSERT INTO stories(id,public_id,locale,category_key,status,ever_public,approved,published_at,
                title,body,folded_title,folded_body,content_hash,public_revision)
            SELECT id,'sample-'||id,'en','family',state,1,1,'2026-12-01 00:00:00',
                'sample','original','sample','original','fixture',CASE WHEN id IN (1,5) THEN 1 END FROM seed`);
        const revision = (
            story: number,
            n: number,
            status: string,
            body: string,
        ) =>
            db
                .prepare(
                    `INSERT INTO write_revisions(story,revision,title,body,reviews_open,status,submitted_at,submission_key_hash,payload_fingerprint)
                VALUES(?,?,'sample',?,1,?,?,?,?)`,
                )
                .bind(story, n, body, status, now, story + "-" + n, body)
                .run();
        await revision(1, 1, "approved", "original");
        await revision(5, 1, "pending", "original");
        // 0036 indexed even hidden, withdrawn and unapproved text.
        expect(await hits("original")).toEqual([5, 4, 3, 2, 1]);
        await migrateLab(db, [upgrade]);
        await check("original", [2, 1]);

        // A legacy snapshot must not shadow a matching unapproved revision.
        await revision(2, 1, "pending", "original");
        await check("original", [1]);
        await run("DELETE FROM write_revisions WHERE story=2");
        await check("original", [2, 1]);
        await run("DELETE FROM stories WHERE id=2");
        await check("original", [1]);
        const change = (fields: string) =>
            run(
                "UPDATE stories SET version=version+1," +
                    fields +
                    " WHERE id=1",
            );
        await change("status='hidden'");
        await check("original", []);
        await change("status='public'");
        await check("original", [1]);
        for (const action of ["withdraw", "republish"]) {
            await db
                .prepare(
                    `INSERT INTO owner_actions(command,story,action,expected,occurred_at)
                SELECT ?,id,?,version,? FROM stories WHERE id=1`,
                )
                .bind(action, action, now)
                .run();
            await check("original", []);
        }
        await run(
            "UPDATE write_revisions SET status='approved' WHERE story=1 AND revision=2",
        );
        await change(
            "status='public',public_revision=2,republish_requested_at=NULL",
        );
        await check("original", [1]);

        // An approved edit only replaces the indexed text when published.
        await revision(1, 3, "approved", "updated");
        await check("updated", []);
        await change("public_revision=3,body='updated',folded_body='updated'");
        await check("original", []);
        await check("updated", [1]);
        await run(
            "UPDATE write_revisions SET status='cancelled' WHERE story=1 AND revision=3",
        );
        await check("updated", []);
        await run(
            "UPDATE write_revisions SET status='approved' WHERE story=1 AND revision=3",
        );
        await check("updated", [1]);
        await change(
            "status='deleted',approved=0,public_revision=NULL,title='',body='',folded_title='',folded_body=''",
        );
        await check("updated", []);
        expect(
            await db
                .prepare("SELECT count(*) n FROM write_revisions WHERE story=1")
                .first("n"),
        ).toBe(0);
        await run("INSERT INTO terms(terms) VALUES('integrity-check')");
    } finally {
        await mf.dispose();
    }
});
