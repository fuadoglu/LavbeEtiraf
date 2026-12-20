import { readFileSync, writeFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { lab, hash, values, insert } from "../tests/lab.ts";
import { filter, preview, searchQuery } from "../src/search.ts";
import { languages, visible, thresholdQuery } from "../src/data.ts";
import catalog from "../.generated/catalog.json";
const spec = JSON.parse(readFileSync("bench/search.json", "utf8"));
const refs = JSON.parse(readFileSync(".generated/search.json", "utf8"));
const { mf, db } = await lab();
const results = [];
let previous = 0,
    cumulativeWritten = 0;
const stmt =
    insert.split(" VALUES")[0] +
    " SELECT " +
    Array.from(
        { length: insert.split("?").length - 1 },
        (_, i) => "json_extract(value,'$[" + i + "]')",
    ).join(",") +
    " FROM json_each(?)";
try {
    for (const ref of refs) {
        const start = performance.now();
        let written = 0,
            bytes = 0;
        for (let offset = previous; offset < ref.size; offset += 100) {
            const chunk = Array.from(
                { length: Math.min(100, ref.size - offset) },
                (_, i) => {
                    const j = i + offset;
                    return values({
                        public_id: String(j + 1),
                        author_alias:
                            "Lavbe #" +
                            (j + 1).toString(16).toUpperCase().padStart(8, "0"),
                        locale: languages[j % languages.length]!.code,
                        category_key: "family",
                        subtopic: "mother",
                        status: j % 31 ? "public" : "hidden",
                        title: "t",
                        body: spec.texts[j % spec.texts.length],
                        published_at:
                            j % 37
                                ? "2026-12-15 10:00:00"
                                : "2028-01-01 00:00:00",
                    });
                },
            );
            const resp = await db
                .prepare(stmt)
                .bind(JSON.stringify(chunk))
                .run();
            written += resp.meta.rows_written;
            bytes = resp.meta.size_after;
        }
        const build = performance.now() - start;
        const reads = [0, 0],
            calls = [0, 0];
        const rankedReads: number[] = [];
        const rankedByBucket = [0, 0];
        let pageReads = 0,
            previousPageReads = 0;
        let n = 0,
            fragments = 0;
        const begin = performance.now();
        for (const { code } of languages) {
            for (const q of spec.queries) {
                const [total, digest, previews] = ref.cases[n++];
                const { sql, args } = filter(q, code);
                const resp = await db
                    .prepare(
                        "SELECT id FROM stories WHERE locale=? AND " +
                            visible +
                            sql +
                            " ORDER BY published_at DESC,id DESC",
                    )
                    .bind(code, spec.now, ...args)
                    .all();
                const bucket = args.length === 2 ? 0 : 1;
                reads[bucket] += resp.meta.rows_read;
                calls[bucket]++;
                assert.equal(resp.results.length, total, code + " " + q);
                assert.equal(
                    hash(resp.results.map((r) => r.id).join(",")),
                    digest,
                    code + " " + q,
                );
                const page = async (first: boolean) => {
                    const plan = filter(q, code, first);
                    return db
                        .prepare(
                            "SELECT id FROM stories WHERE locale=? AND " +
                                visible +
                                plan.sql +
                                " ORDER BY published_at DESC,id DESC LIMIT ?",
                        )
                        .bind(code, spec.now, ...plan.args, catalog.size)
                        .all();
                };
                const before = await page(false),
                    after = await page(true);
                previousPageReads += before.meta.rows_read;
                pageReads += after.meta.rows_read;
                assert.deepEqual(
                    before.results,
                    resp.results.slice(0, catalog.size),
                );
                assert.deepEqual(after.results, before.results);
                // Compare the complete application query (exact total, title
                // rank and full result rows) with the Laravel oracle. The two
                // ID-only plans above are retained as historical baselines.
                const ranked = await searchQuery(db, code, spec.now, {
                    q,
                    category: "",
                    subtopic: "",
                    page: 1,
                }).all<{ id: number; search_total: number }>();
                assert.equal(ranked.results[0]?.search_total ?? 0, total);
                assert.deepEqual(
                    ranked.results.map(({ id }) => ({ id })),
                    before.results,
                );
                rankedReads.push(ranked.meta.rows_read);
                rankedByBucket[bucket] += ranked.meta.rows_read;
                for (const [i, body] of spec.texts.entries()) {
                    assert.deepEqual(
                        preview(body, q, code, 10),
                        previews[i],
                        code + " " + q + " " + i,
                    );
                    fragments++;
                }
            }
        }
        const old = (
            await db
                .prepare(
                    "SELECT locale,count(*) FROM stories WHERE " +
                        visible +
                        " GROUP BY locale",
                )
                .bind(spec.now)
                .all()
        ).meta.rows_read;
        const optimized = (await thresholdQuery(db, spec.now).all()).meta
            .rows_read;
        assert.ok(optimized < old);
        rankedReads.sort((a, b) => a - b);
        assert.equal(rankedReads.length, n);
        cumulativeWritten += written;
        const report = {
            rankedPageReads: rankedReads.reduce((a, b) => a + b, 0),
            rankedByBucket,
            rankedPageP95Reads: rankedReads[Math.ceil(n * 0.95) - 1],
            rankedPageMaxReads: rankedReads.at(-1),
            cumulativeWritten,
            previousPageReads,
            pageReads,
            old,
            optimized,
            size: ref.size,
            added: ref.size - previous,
            n,
            fragments,
            bytes,
            written,
            reads,
            calls,
            buildMs: Math.round(build),
            referenceBuildMs: Math.round(ref.build),
            referenceBytes: ref.bytes,
            localQueryMs: Math.round(performance.now() - begin),
            referenceQueryMs: Math.round(ref.query),
        };
        console.log(report);
        results.push(report);
        previous = ref.size;
    }
    writeFileSync(
        ".generated/scale.json",
        JSON.stringify(results, null, 2) + "\n",
    );
} finally {
    await mf.dispose();
}
