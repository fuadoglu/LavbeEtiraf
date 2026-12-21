// Disposable workerd database only. Never accepts external hosts or DB credentials.
import { lab, now } from "../tests/lab.ts";
import { counts, thresholdQuery, visible, lang } from "../src/data.ts";
import { detailQueries } from "../src/detail-data.ts";
import { performance } from "node:perf_hooks";
import { strict as assert } from "node:assert";
const { db, mf } = await lab();
try {
    let previous = 0;
    const l = lang("en")!,
        categories = Object.keys(l.categories);
    for (const size of [1000, 10000, 50000, 100000]) {
        for (let start = previous; start < size; start += 500) {
            await db
                .prepare(
                    "WITH RECURSIVE n(i) AS (VALUES(?+1) UNION ALL SELECT i+1 FROM n WHERE i<?) INSERT INTO stories(id,public_id,locale,category_key,status,ever_public,approved,published_at,title,body,folded_title,folded_body,content_hash) SELECT i,printf('00000000-0000-4000-8000-%012d',i),'en',json_extract(?,'$['||CAST(i%? AS INTEGER)||']'),'public',1,1,'2026-01-01','Fixture','Sample','fixture','sample',printf('%064d',i) FROM n",
                )
                .bind(
                    start,
                    Math.min(start + 500, size),
                    JSON.stringify(categories),
                    categories.length,
                )
                .run();
        }
        previous = size;
        const measure = async (
            name: string,
            call: (db: D1Database) => Promise<unknown>,
        ) => {
            const ms: number[] = [];
            let reads = 0,
                writes = 0,
                queries = 0;
            const counted = Object.create(db);
            counted.prepare = db.prepare.bind(db);
            counted.batch = async (stmts: D1PreparedStatement[]) => {
                const result = await db.batch(stmts);
                for (const r of result) {
                    queries++;
                    reads += r.meta.rows_read;
                    writes += r.meta.rows_written;
                }
                return result;
            };
            const cpu = process.cpuUsage();
            for (let j = 0; j < 10; j++) {
                const t = performance.now();
                await call(counted);
                ms.push(performance.now() - t);
            }
            const c = process.cpuUsage(cpu);
            ms.sort((a, b) => a - b);
            assert.equal(writes, 0);
            console.log(
                JSON.stringify({
                    size,
                    name,
                    queries: queries / 10,
                    reads: reads / 10,
                    writes,
                    p95_ms: +ms[9]!.toFixed(2),
                    host_cpu_ms: +((c.user + c.system) / 10000).toFixed(2),
                }),
            );
        };
        await measure("sitemap", (d) => counts(d, now));
        await measure("threshold", (d) =>
            d.batch([thresholdQuery(d, now, "family")]),
        );
        await measure("last_page", (d) =>
            d.batch([
                d
                    .prepare(
                        "SELECT count(*) FROM stories WHERE locale=? AND " +
                            visible,
                    )
                    .bind("en", now),
            ]),
        );
        await measure("recommend", (d) =>
            d.batch([detailQueries(d, now, l, 1, categories[1]!)[3]!]),
        );
    }
} finally {
    await mf.dispose();
}
