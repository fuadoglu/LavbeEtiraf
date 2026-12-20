import { writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import assert from "node:assert/strict";
import { lab, origin, now, insert, values } from "../tests/lab.ts";
import { lang } from "../src/data.ts";
import app from "../src/index.tsx";

// Time the bundled Worker through HTTP in workerd. Separately collect D1
// telemetry by running each route once against the same local D1 binding via
// the Hono source. This includes batch members, author/grant checks, support,
// detailQueries, searchQuery and the rate limit write without copying SQL here.
const stories = JSON.parse(
    execFileSync(
        "python3",
        [
            "-B",
            "-c",
            'import sys;sys.path.insert(0,"scripts");from fixtures import stories,json;print(json.dumps(stories()))',
        ],
        { encoding: "utf8" },
    ),
);
const { mf, db } = await lab(stories);
const language = lang("az")!,
    source = stories.find(
        (row: { locale: string }) => row.locale === language.code,
    );
const storyPath = "/az/confession/" + source.public_id;
const output = [];
const sequential = 40,
    parallel = 20;
const rnd = (n: number) => Math.round(n * 100) / 100;
const nonce = randomBytes(32).toString("base64url");
let visitor = 0;
function request(search: boolean) {
    if (!search) return {};
    return {
        method: "POST",
        headers: {
            Origin: origin,
            Cookie: "__Host-lavbe-csrf=" + nonce,
            "X-CSRF-Token": nonce,
            "CF-Connecting-IP": "192.0.2." + ++visitor,
            "Content-Type": "application/x-www-form-urlencoded",
        },
        body: "q=café",
    };
}
async function run(path: string, search = false) {
    const start = performance.now();
    const res = await mf.dispatchFetch(origin + path, request(search));
    assert.equal(res.status, 200);
    await res.arrayBuffer();
    return performance.now() - start;
}

// D1 .first() returns a record without metadata. Use the same bound SQL via
// .all(), then project the first record. Store aggregate counters only.
async function counters(path: string, search: boolean) {
    const metrics = {
        queries: 0,
        reads: 0,
        writes: 0,
        throttleReads: 0,
        throttleWrites: 0,
    };
    function record(sql: string, result: D1Result) {
        metrics.queries++;
        metrics.reads += result.meta.rows_read;
        metrics.writes += result.meta.rows_written;
        if (sql.includes("reader_limits")) {
            metrics.throttleReads += result.meta.rows_read;
            metrics.throttleWrites += result.meta.rows_written;
        }
        return result;
    }
    function observed(sql: string, statement: D1PreparedStatement) {
        return {
            sql,
            statement,
            bind: (...args: unknown[]) =>
                observed(sql, statement.bind(...args)),
            all: async () => record(sql, await statement.all()),
            run: async () => record(sql, await statement.run()),
            first: async (column?: string) => {
                const first = record(sql, await statement.all()).results[0];
                return (column ? first?.[column] : first) ?? null;
            },
        };
    }
    const binding = {
        prepare: (sql: string) => observed(sql, db.prepare(sql)),
        batch: async (statements: ReturnType<typeof observed>[]) => {
            const results = await db.batch(
                statements.map((item) => item.statement),
            );
            return results.map((result, i) =>
                record(statements[i]!.sql, result),
            );
        },
    };
    // Node exposes the same native constant-time operation on node:crypto.
    if (!("timingSafeEqual" in crypto.subtle))
        Object.defineProperty(crypto.subtle, "timingSafeEqual", {
            value: timingSafeEqual,
        });
    const response = await app.request(origin + path, request(search), {
        DB: binding,
        LAB: "synthetic",
        INDEX_HEADER_MODE: "compare",
        CLOCK: now,
        TEST_KEY: "base64:" + randomBytes(32).toString("base64"),
    });
    assert.equal(response.status, 200);
    const html = await response.text();
    if (search) {
        assert.ok(metrics.throttleWrites > 0);
        assert.ok(html.includes("story-card"));
    }
    if (path === storyPath) assert.ok(html.includes("confession-detail"));
    return metrics;
}

async function populateDiscussion() {
    // The parity data has one category only. Exercise the complete reader
    // surface separately, including recommendation pools and visible replies.
    const d = language.detail;
    const id = await db
        .prepare("SELECT id FROM stories WHERE public_id=?")
        .bind(source.public_id)
        .first<number>("id");
    assert.ok(id);
    const topics = Object.keys(language.categories).filter(
        (key) => key !== source.category_key,
    );
    const candidates = topics.flatMap((category_key, i) =>
        Array.from({ length: d.pool }, (_, j) =>
            db.prepare(insert).bind(
                ...values({
                    ...source,
                    public_id: randomUUID(),
                    author_alias: "Synthetic " + i + "-" + j,
                    category_key,
                    subtopic: null,
                    title: "Sample " + i + "-" + j,
                }),
            ),
        ),
    );
    for (let i = 0; i < candidates.length; i += 40)
        await db.batch(candidates.slice(i, i + 40));
    const messages = [];
    for (let i = 1; i <= d.comments; i++) {
        const comment = (n: number, parent: number | null) =>
            db
                .prepare(
                    "INSERT INTO reader_comments(id,story,public_id,parent,author_alias,body,status,approved,published_at) VALUES (?,?,?,?,?,?,'public',1,?)",
                )
                .bind(
                    n,
                    id,
                    randomUUID(),
                    parent,
                    "Synthetic " + n,
                    "Discussion " + n,
                    now,
                );
        messages.push(comment(i, null));
        for (let j = 0; j < d.preview; j++)
            messages.push(comment(d.comments + (i - 1) * d.preview + j + 1, i));
    }
    await db.batch(messages);
    await db.batch(
        Array.from({ length: d.continuations }, (_, i) =>
            db
                .prepare(
                    "INSERT INTO reader_continuations(story,body,status,approved,published_at) VALUES (?,?,'public',1,?)",
                )
                .bind(id, "Series " + i, now),
        ),
    );
    return {
        candidates: candidates.length,
        roots: d.comments,
        previews: d.preview,
        continuations: d.continuations,
    };
}

try {
    const first = rnd(await run("/az"));
    const routes = [
        ["feed", "/az"],
        ["category", "/az/topics/family"],
        ["detail", storyPath],
        ["search", "/az/search"],
        ["searchForm", "/az/search"],
        ["writeForm", "/az/write"],
        ["detailPopulated", storyPath],
    ] as const;
    let discussion;
    for (const [name, path] of routes) {
        if (name === "detailPopulated") discussion = await populateDiscussion();
        const search = name === "search";
        const samples = [];
        for (let i = 0; i < sequential; i++)
            samples.push(await run(path, search));
        const peak = await Promise.all(
            Array.from({ length: parallel }, () => run(path, search)),
        );
        const percentile = (a: number[], p: number) =>
            rnd(a.sort((x, y) => x - y)[Math.ceil(a.length * p) - 1]!);
        const metrics = await counters(path, search);
        output.push({
            name,
            method: search ? "POST" : "GET",
            ...metrics,
            p50: percentile(samples, 0.5),
            p95: percentile(samples, 0.95),
            peakP95: percentile(peak, 0.95),
        });
    }
    writeFileSync(
        ".generated/load.json",
        JSON.stringify(
            {
                first,
                sequential,
                parallel,
                timedRequests: 1 + output.length * (sequential + parallel),
                instrumentedRequests: output.length,
                discussion,
                output,
            },
            null,
            2,
        ) + "\n",
    );
    console.table(output);
} finally {
    await mf.dispose();
}
