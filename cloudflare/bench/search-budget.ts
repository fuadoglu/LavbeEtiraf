// The test measures D1 work, not network latency or a billing estimate.
import assert from "node:assert/strict";
import { lab } from "../tests/lab.ts";
import { searchQuery } from "../src/search.ts";
import catalog from "../.generated/catalog.json";

const { mf, db } = await lab();
const now = "2026-12-20 12:00:00";
try {
    for (const size of [100, 1000, 10000]) {
        // Keep a second language in the same global FTS index.
        await db
            .prepare(
                `
            WITH RECURSIVE seq(n) AS (SELECT 1+(SELECT count(*) FROM stories)
                UNION ALL SELECT n+1 FROM seq WHERE n<?)
            INSERT INTO stories(id,public_id,locale,category_key,subtopic,status,ever_public,approved,published_at,
                title,body,folded_title,folded_body,content_hash)
            SELECT n,printf('00000000-0000-4000-8000-%012d',n),iif(n%2=1,'az','tr'),
                iif(n%4=1,'family','other'),'mother','public',1,1,'2026-12-10 00:00:00',
                'story','sample','story','sample',printf('%064d',n) FROM seq`,
            )
            .bind(2 * size)
            .run();
        // One rare result per language, and one higher-priority title match.
        if (size === 100)
            await db
                .prepare(
                    "UPDATE stories SET title='sample rare',folded_title='sample rare' WHERE id<=2",
                )
                .run();
        if (size === 100)
            await db
                .prepare(
                    `UPDATE stories SET body='sample needle',folded_body='sample needle',
                title=iif(id=1,'sample rare needle',title),
                folded_title=iif(id=1,'sample rare needle',folded_title)
                WHERE id%2=1 AND id<=27`,
                )
                .run();
        // Real writes use a pointer to an approved edition. A legacy snapshot
        // without this pointer underestimates work on broad queries.
        await db
            .prepare(
                `INSERT INTO write_revisions(story,revision,title,body,category_key,
            reviews_open,status,submitted_at,submission_key_hash,payload_fingerprint)
            SELECT id,1,title,body,category_key,1,'approved',published_at,content_hash||locale,
            content_hash FROM stories WHERE public_revision IS NULL`,
            )
            .run();
        await db
            .prepare(
                "UPDATE stories SET public_revision=1 WHERE public_revision IS NULL",
            )
            .run();
        const probes: [string, string, number, string, number][] = [
            ["missing", "absent", 1, "", 0],
            ["rare", "rare", 1, "", 1],
            ["common", "sample", 1, "", size],
            ["short", "am", 1, "", size],
            ["topic", "sample", 1, "family", size / 2],
            ["deep", "sample", Math.ceil(size / catalog.size), "", size],
        ];
        for (const [name, q, page, category, total] of probes) {
            const start = performance.now();
            const result = await searchQuery(db, "az", now, {
                q,
                page,
                category,
                subtopic: category ? "mother" : "",
            }).all<{ id: number; search_total: number }>();
            const time = Math.ceil(performance.now() - start);
            const { rows_read: reads, rows_written: writes } = result.meta;
            const ids = Array.from({ length: size }, (_, i) => 2 * i + 1)
                .filter((id) => !category || id % 4 === 1)
                .filter((id) => name !== "rare" || id === 1)
                .filter(() => name !== "missing")
                .sort((a, b) =>
                    (q === "sample" || q === "am") && (a === 1 || b === 1)
                        ? a - b
                        : b - a,
                );
            const offset = (page - 1) * catalog.size;
            assert.deepEqual(
                result.results.map((r) => r.id),
                ids.slice(offset, offset + catalog.size),
            );
            assert.equal(result.results[0]?.search_total ?? 0, total);
            assert.equal(writes, 0);
            // Rare/absent probes stay bounded. Exact totals for common
            // words are linear in the relevant locale or selected topic.
            const maxReads =
                name === "missing" || name === "rare" ? 40 : 5 * total + 120;
            assert.ok(reads > 0 && reads <= maxReads, name + " reads " + reads);
            assert.ok(time < 3000, name + " elapsed " + time + "ms");
            console.log(size, name, reads, time);
        }
    }
    // Fourteen matches used to force a full locale scan even after twelve
    // were hidden. Compare the indexed path with the literal reference.
    for (const [hidden, count] of [
        [1, 13],
        [2, 12],
        [12, 2],
    ] as const) {
        await db
            .prepare(
                "UPDATE stories SET status='hidden',version=version+1 WHERE status='public' AND id%2=1 AND id BETWEEN 5 AND ?",
            )
            .bind(3 + 2 * hidden)
            .run();
        const fields = { q: "needle", category: "", subtopic: "", page: 1 };
        const query = (indexed: boolean) =>
            searchQuery(db, "az", now, fields, indexed).all<{
                id: number;
                search_total: number;
            }>();
        const result = await query(true);
        const literal = await query(false);
        assert.deepEqual(result.results, literal.results);
        assert.equal(result.results[0]?.search_total, count);
        assert.equal(result.results[0]?.id, 1);
        assert.equal(result.meta.rows_written, 0);
        if (count === 2) {
            assert.deepEqual(
                result.results.map((r) => r.id),
                [1, 3],
            );
            assert.ok(
                result.meta.rows_read <= 40,
                "hidden reads " + result.meta.rows_read,
            );
        }
        console.log(
            "after hiding",
            hidden,
            "matches",
            count,
            "reads",
            result.meta.rows_read,
        );
    }
} finally {
    await mf.dispose();
}
