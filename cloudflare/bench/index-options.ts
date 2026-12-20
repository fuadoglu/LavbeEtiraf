import { readFileSync, writeFileSync } from "node:fs";
import { lab, values, insert, hash } from "../tests/lab.ts";
import { searchQuery, fold } from "../src/search.ts";
import { visible, languages } from "../src/data.ts";
import catalog from "../.generated/catalog.json";
import { strict as assert } from "node:assert";
// Research-only alternatives. These tables never service reader requests.
// IDs are bounded synthetic integers. Packed intermediate rows are unbounded in
// a production catalogue and cannot be used without locale-size safeguards.
const report: Record<string, unknown>[] = [];
const record = (entry: Record<string, unknown>) => report.push(entry);
const spec = JSON.parse(readFileSync("bench/search.json", "utf8"));
const refs = JSON.parse(readFileSync(".generated/search.json", "utf8"));
const { mf, db } = await lab();
const limit = catalog.size;
const target = Number(process.argv[2] ?? 10000);
const size = target;
type Hit = { id: number; search_total: number };
const ref = refs.find((r: { size: number }) => r.size === size);
const now = spec.now;
const stmt =
    insert.split(" VALUES")[0] +
    " SELECT " +
    Array.from(
        { length: insert.split("?").length - 1 },
        (_, i) => "json_extract(value,'$[" + i + "]')",
    ).join(",") +
    " FROM json_each(?)";
const char = (v: string) => v.codePointAt(0)!.toString(32);
const token = (code: string, units: string[]) =>
    "l" +
    languages.findIndex((v) => v.code === code) +
    "x" +
    units.map(char).join("x");
function terms(code: string, title: string, body: string) {
    const tokens = new Set<string>();
    for (const s of [title, body]) {
        const chars = Array.from(s);
        for (let i = 0; i < chars.length; i++)
            for (let len = 1; len <= 3 && i + len <= chars.length; len++)
                tokens.add(token(code, chars.slice(i, i + len)));
    }
    return Array.from(tokens).join(" ");
}
function query(code: string, q: string) {
    const text = fold(q, code);
    const chars = Array.from(text);
    const n = Math.min(3, chars.length);
    const probes = new Set<string>();
    for (let i = 0; i <= chars.length - n; i++)
        probes.add(token(code, chars.slice(i, i + n)));
    return [...probes].slice(0, 6).join(" AND ");
}
const source = " FROM stories WHERE locale=? AND " + visible;
const check = " AND (instr(folded_title,?)>0 OR instr(folded_body,?)>0)";
function candidate(
    code: string,
    q: string,
    fts: boolean,
    packed: boolean,
    whole = false,
    page = 1,
) {
    const needle = fold(q, code);
    const from =
        (fts
            ? " FROM docs CROSS JOIN stories ON stories.id=docs.rowid WHERE docs MATCH ? AND locale=? AND " +
              visible
            : source) + check;
    const args = [...(fts ? [query(code, q)] : []), code, now, needle, needle];
    if (whole)
        return db
            .prepare(
                "SELECT id " +
                    from +
                    " ORDER BY instr(folded_title,?)>0 DESC,published_at DESC,id DESC",
            )
            .bind(...args, needle);
    const order = "instr(folded_title,?)>0 DESC,published_at DESC,id DESC";
    const sql = packed
        ? "WITH grouped AS MATERIALIZED(SELECT json_group_array(id ORDER BY " +
          order +
          ") ids,count(*) search_total " +
          from +
          "), ranked AS (" +
          "SELECT json_extract(ids,'$['||n||']') id,search_total,n FROM grouped CROSS JOIN (SELECT value+CAST(? AS INTEGER) AS n FROM json_each(?)) WHERE n<search_total) " +
          "SELECT s.*, r.search_total FROM ranked r CROSS JOIN stories s ON s.id=r.id ORDER BY r.n"
        : "WITH ranked AS (SELECT id,count(*) OVER() AS search_total, instr(folded_title,?)>0 title_hit " +
          from +
          " ORDER BY title_hit DESC,published_at DESC,id DESC LIMIT ? OFFSET ?) " +
          "SELECT s.*,r.search_total FROM ranked r CROSS JOIN stories s ON s.id=r.id ORDER BY r.title_hit DESC,s.published_at DESC,s.id DESC";
    return db
        .prepare(sql)
        .bind(
            needle,
            ...args,
            ...(packed
                ? [
                      (page - 1) * limit,
                      JSON.stringify(
                          Array.from({ length: limit }, (_, i) => i),
                      ),
                  ]
                : [limit, (page - 1) * limit]),
        );
}
async function synthetic() {
    const start = performance.now();
    let baseWrites = 0,
        plusWrites = 0,
        baseBytes = 0,
        extraBytes = 0;
    const records: [number, string][] = [];
    for (let offset = 0; offset < size; offset += 100) {
        const chunk = Array.from(
            { length: Math.min(100, size - offset) },
            (_, i) => {
                const j = i + offset;
                const code = languages[j % languages.length]!.code;
                const row = values({
                    public_id: String(j + 1),
                    author_alias:
                        "Lavbe #" +
                        (j + 1).toString(16).toUpperCase().padStart(8, "0"),
                    locale: code,
                    category_key: "family",
                    subtopic: "mother",
                    status: j % 31 ? "public" : "hidden",
                    title: "t",
                    body: spec.texts[j % spec.texts.length],
                    published_at:
                        j % 37 ? "2026-12-15 10:00:00" : "2028-01-01 00:00:00",
                });
                if (j % 31)
                    records.push([j + 1, terms(code, row[10], row[11])]);
                return row;
            },
        );
        const r = await db.prepare(stmt).bind(JSON.stringify(chunk)).run();
        baseWrites += r.meta.rows_written;
        baseBytes = r.meta.size_after;
    }
    record({
        size,
        baseWrites,
        baseBytes,
        baseMs: Math.round(performance.now() - start),
    });
    const t = performance.now();
    await db
        .prepare(
            "CREATE VIRTUAL TABLE docs USING fts5(grams,tokenize='ascii',content='',contentless_delete=1,detail=none)",
        )
        .run();
    for (let i = 0; i < records.length; i += 100) {
        const result = await db
            .prepare(
                "INSERT INTO docs(rowid,grams) SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]') FROM json_each(?)",
            )
            .bind(JSON.stringify(records.slice(i, i + 100)))
            .run();
        plusWrites += result.meta.rows_written;
        extraBytes = result.meta.size_after - baseBytes;
    }
    record({
        added: records.length,
        plusWrites,
        extraBytes,
        ftsMs: Math.round(performance.now() - t),
    });
}
try {
    assert.ok(ref && [1000, 10000, 100000].includes(size));
    await synthetic();
    // Keep the labelled baseline in scale.json. Measure all candidates with
    // real, linked synthetic revisions as well, including their storage cost.
    let revisionWrites = 0,
        linkedBytes = 0;
    for (let start = 0; start < size; start += 1000) {
        const batch = await db.batch([
            db
                .prepare(
                    "INSERT INTO write_revisions(story,revision,title,body,category_key,subtopic_key,reviews_open,status,submitted_at,age_confirmed_at,submission_key_hash,payload_fingerprint) SELECT id,1,title,body,category_key,subtopic,1,'approved',published_at,published_at,printf('%064x',id),printf('%064x',id) FROM stories WHERE id>? AND id<=?",
                )
                .bind(start, start + 1000),
            db
                .prepare(
                    "UPDATE stories SET public_revision=1 WHERE id>? AND id<=?",
                )
                .bind(start, start + 1000),
        ]);
        revisionWrites += batch.reduce(
            (total, r) => total + r.meta.rows_written,
            0,
        );
        linkedBytes = batch[1]!.meta.size_after;
    }
    assert.equal(
        await db
            .prepare(
                "SELECT COUNT(*) n FROM write_revisions WHERE status='approved'",
            )
            .first("n"),
        size,
    );
    record({ revisionWrites, linkedBytes });
    let n = 0;
    const stats = [[], [], [], []] as number[][];
    const start = performance.now();
    for (const { code } of languages)
        for (const q of spec.queries) {
            const [total, digest] = ref.cases[n++];
            const common = { q, category: "", subtopic: "", page: 1 };
            const results = await db.batch<Hit>([
                searchQuery(db, code, now, common),
                candidate(code, q, true, false),
                candidate(code, q, true, true),
                candidate(code, q, false, true),
                candidate(code, q, true, false, true),
            ]);
            const ids = results[4]!.results.map((v) => v.id);
            assert.equal(ids.length, total);
            assert.equal(hash(ids.join(",")), digest);
            for (let i = 0; i < 4; i++) {
                const r = results[i]!;
                assert.equal(r.results[0]?.search_total ?? 0, total);
                assert.deepEqual(
                    r.results.map((x) => x.id),
                    ids.slice(0, limit),
                );
                stats[i]!.push(r.meta.rows_read);
            }
        }
    record({
        n,
        elapsed: Math.round(performance.now() - start),
        stats: stats.map((a, i) => ({
            method: ["current", "grams", "gramsPacked", "packed"][i],
            reads: a.reduce((t, v) => t + v, 0),
            mean: a.reduce((t, v) => t + v, 0) / n,
            p95: a.sort((x, y) => x - y)[Math.ceil(n * 0.95) - 1],
        })),
    });
    // Exercise title precedence, pagination, Unicode, stale candidate exclusion
    // and bounded six-gram windows on a long query with a shared prefix.
    const code = "az",
        probe = "özünəməxsus nümunə";
    const added = [];
    for (let i = 0; i < 34; i++) {
        const text = i % 4 === 0 ? "özünəməxsus paralel" : probe;
        const row = values({
            public_id: "case-" + i,
            author_alias: "Unit " + i,
            locale: code,
            category_key: "family",
            subtopic: "mother",
            status: "public",
            title: i % 2 === 0 ? text : "Title",
            body: i % 2 === 0 ? "Body" : text,
            published_at:
                i % 2 === 0 ? "2026-01-01 00:00:00" : "2026-12-01 00:00:00",
        });
        const id = size + i + 1;
        const docs = terms(code, row[10], row[11]);
        added.push(
            db.prepare(insert).bind(...row),
            db
                .prepare("INSERT INTO docs(rowid,grams) VALUES(?,?)")
                .bind(id, docs),
        );
    }
    for (let i = 0; i < added.length; i += 30)
        await db.batch(added.slice(i, i + 30));
    for (const p of [1, 2, 3, 4]) {
        const statements = [
            searchQuery(db, code, now, {
                q: probe,
                category: "",
                subtopic: "",
                page: p,
            }),
            candidate(code, probe, true, false, false, p),
            candidate(code, probe, true, true, false, p),
        ];
        const batch = await db.batch<Hit>(statements);
        assert.equal(batch.length, statements.length);
        assert.ok(batch[0]);
        for (const other of batch.slice(1)) {
            assert.deepEqual(
                other.results.map((r) => r.id),
                batch[0].results.map((r) => r.id),
            );
            assert.equal(
                other.results[0]?.search_total,
                batch[0].results[0]?.search_total,
            );
        }
    }
    record({ rankedPages: 4 });
    // Wire and disk sensitivity to long, high-diversity bodies. Seed synthetic
    // characters deterministically instead of sampling private or external data.
    const alphabet = Array.from(
        "abcdefğüoöışsntxqazə Əİ日本語한국어🙂".toLowerCase(),
    );
    let state = 123456;
    const next = () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return alphabet[(state >>> 8) % alphabet.length];
    };
    for (const length of [600, 6000]) {
        const payloads = Array.from({ length: 20 }, () =>
            terms(code, "title", Array.from({ length }, next).join("")),
        );
        const start = (await db.prepare("SELECT 1").all()).meta.size_after;
        const time = performance.now();
        let writes = 0,
            end = start;
        for (let i = 0; i < payloads.length; i++) {
            const r = await db
                .prepare("INSERT INTO docs(rowid,grams) VALUES(?,?)")
                .bind(size + 100 + length * 100 + i, payloads[i])
                .run();
            writes += r.meta.rows_written;
            end = r.meta.size_after;
        }
        record({
            length,
            rows: payloads.length,
            bytesPerBind: Math.round(
                payloads.reduce((s, v) => s + v.length, 0) / payloads.length,
            ),
            extraBytesPerDoc: (end - start) / payloads.length,
            writes,
            time: Math.round(performance.now() - time),
        });
    }
    const checkid = await db
        .prepare(
            "SELECT * FROM stories WHERE locale='az' AND " +
                visible +
                " LIMIT 1",
        )
        .bind(now)
        .first<{ id: number; body: string }>();
    assert.ok(checkid);
    const needle = checkid.body;
    const id = checkid.id;
    for (const statement of [
        "status='hidden'",
        "status='public',deleted_at='2026-12-01'",
        "deleted_at=NULL,approved=0",
        "approved=1,published_at='2030-01-01'",
    ]) {
        await db
            .prepare(
                "UPDATE stories SET version=version+1," +
                    statement +
                    " WHERE id=?",
            )
            .bind(id)
            .run();
        const current = await candidate(
            "az",
            needle,
            true,
            false,
            true,
        ).all<Hit>();
        assert.ok(!current.results.some((x) => x.id === id));
    }
    const deletion = await db
        .prepare("DELETE FROM docs WHERE rowid=?")
        .bind(id)
        .run();
    record({ withdrawWrites: deletion.meta.rows_written });
    writeFileSync(
        ".generated/index-options-" + size + ".json",
        JSON.stringify(report, null, 2) + "\n",
    );
    console.log(
        "Compared",
        n,
        "common queries and 4 ordering pages in",
        size,
        "synthetic records",
    );
} finally {
    await mf.dispose();
}
