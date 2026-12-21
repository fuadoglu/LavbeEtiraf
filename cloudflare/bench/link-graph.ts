// Reproducible fresh sessions. No network traffic or personal content.
import { strict as assert } from "node:assert";
import { lab, now } from "../tests/lab.ts";
import { lang } from "../src/data.ts";
import {
    detailQueries,
    selectCandidates,
    type Candidate,
    type ReaderStory,
} from "../src/detail-data.ts";
const language = lang("en")!,
    topics = Object.keys(language.categories);
const data = Array.from({ length: topics.length * 60 }, (_, i) => ({
    id: i + 1,
    public_id: "00000000-0000-4000-8000-" + String(i + 1).padStart(12, "0"),
    locale: language.code,
    category_key: topics[i % topics.length],
    subtopic: null,
    status: "public",
    published_at: "2026-12-01 00:00:00",
    title: "Fixture " + i,
    body: "Sample " + i,
}));
const { mf, db } = await lab(data);
const random = Math.random;
let seed = 1234;
const draw = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
try {
    await db
        .prepare(
            "UPDATE stories SET active_supports=id%11,unique_read_count=id",
        )
        .run();
    const inbound = new Map<number, number>(),
        graph = new Map<number, number[]>();
    let reads = 0;
    for (let i = 0; i < data.length; i += 12) {
        const slice = data.slice(i, i + 12);
        const queries = slice.map(
            (r) => detailQueries(db, now, language, r.id, r.category_key!)[3]!,
        );
        const rows = await db.batch<Candidate>(queries);
        for (const [j, row] of rows.entries()) {
            const source = slice[j]!;
            reads += row.meta.rows_read;
            Math.random = draw;
            const links = selectCandidates(
                row.results,
                source as ReaderStory,
                language,
                new Map(),
            );
            Math.random = random;
            assert.equal(new Set(links.map((r) => r.category_key)).size, 3);
            for (const link of links) {
                assert.notEqual(link.category_key, source.category_key);
                const id = Number(link.id);
                inbound.set(id, (inbound.get(id) || 0) + 1);
            }
            graph.set(
                source.id,
                links.map((r) => Number(r.id)),
            );
        }
    }
    // Include the next feed-page link as well as the three detail links.
    const depth = new Map<number, number>();
    const pageSize = (
        await import("../.generated/catalog.json", { with: { type: "json" } })
    ).default.size;
    for (const row of data)
        depth.set(row.id, 1 + Math.floor((data.length - row.id) / pageSize));
    let changed = true;
    while (changed) {
        changed = false;
        for (const [id, links] of graph)
            for (const link of links)
                if (depth.get(link)! > depth.get(id)! + 1) {
                    depth.set(link, depth.get(id)! + 1);
                    changed = true;
                }
    }
    console.log(
        JSON.stringify({
            sources: data.length,
            zero: data.length - inbound.size,
            maxDepth: Math.max(...depth.values()),
            oldest: depth.get(1),
            meanDepth:
                [...depth.values()].reduce((a, b) => a + b, 0) / data.length,
            reads: reads / data.length,
        }),
    );
} finally {
    Math.random = random;
    await mf.dispose();
}
