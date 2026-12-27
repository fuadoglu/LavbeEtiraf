// The driver always provisions its own empty Miniflare instance. Never accept a DB binding or URL.
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import catalog from "../.generated/catalog.json";
import { strict as assert } from "node:assert";
type Scalar = number | string | null;
type Row = Record<string, Scalar>;
type Action = { table: string; key: string; sql: string; values: Scalar[] };
type Input = {
    ddl: string[];
    tables: string[];
    first: Action[];
    delta: Action[];
    reverse: Action[];
    expected: Record<string, string>;
    counts: Record<string, number>;
};
const spec: Input = JSON.parse(readFileSync(0, "utf8"));
const mf = new Miniflare(
    convertV4MiniflareOptions({
        modules: true,
        compatibilityDate: "2026-05-01",
        compatibilityFlags: ["nodejs_als"],
        scriptPath: ".generated/dist/index.js",
        bindings: {
            TEST_KEY: "base64:" + randomBytes(32).toString("base64"),
            LAB: "synthetic",
            INDEX_HEADER_MODE: "compare",
            CLOCK: "2026-12-17 00:00:00",
        },
        outboundService: () => new Response(null, { status: 403 }),
        d1Databases: ["DB"],
    }),
);
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
try {
    const db = await mf.getD1Database("DB");
    for (const sql of spec.ddl) await db.prepare(sql).run();
    await db
        .prepare(
            "CREATE TABLE checkpoint (seq INTEGER PRIMARY KEY,checksum TEXT NOT NULL,record TEXT NOT NULL)",
        )
        .run();
    async function stage(items: Action[], stop = items.length) {
        let resumed = 0;
        for (let i = 0; i < stop; i++) {
            const row = JSON.stringify(items[i]);
            const hash = digest(row);
            const old = await db
                .prepare("SELECT checksum FROM checkpoint WHERE seq=?")
                .bind(i)
                .first("checksum");
            if (old) {
                if (hash !== old) throw new Error("Snapshot changed");
                resumed++;
                continue;
            }
            await db
                .prepare("INSERT INTO checkpoint VALUES(?,?,?)")
                .bind(i, hash, row)
                .run();
        }
        return resumed;
    }
    const apply = async (items: Action[]) => {
        if (!items.length) return;
        // One D1 batch protects both sides of the circular story/revision foreign key.
        const statements = [db.prepare("PRAGMA defer_foreign_keys = ON")];
        // Keep source order. Consecutive upserts share a JSON input instead of one query per row.
        for (let i = 0; i < items.length;) {
            const item = items[i++];
            const shape = / VALUES \([?,]+\) ON CONFLICT/;
            if (!shape.test(item.sql)) {
                statements.push(db.prepare(item.sql).bind(...item.values));
                continue;
            }
            const rows = [item.values];
            while (
                i < items.length &&
                items[i].sql === item.sql &&
                rows.length < 100
            )
                rows.push(items[i++].values);
            const encoded = JSON.stringify(rows);
            if (Buffer.byteLength(encoded) > 500000)
                throw new Error("Reduce the group size");
            const projection = item.values
                .map((_, j) => "json_extract(value,'$[" + j + "]')")
                .join(",");
            const sql = item.sql.replace(
                shape,
                " SELECT " +
                    projection +
                    " FROM json_each(?) WHERE true ON CONFLICT",
            );
            statements.push(db.prepare(sql).bind(encoded));
        }
        if (statements.length > 50)
            throw new Error(
                "Split the snapshot into independent foreign key groups",
            );
        await db.batch(statements);
    };
    const restore = async () => {
        const rows = await db
            .prepare("SELECT * FROM checkpoint ORDER BY seq")
            .all<{ seq: number; record: string; checksum: string }>();
        if (rows.results.length !== spec.first.length)
            throw new Error("Incomplete snapshot");
        await apply(
            rows.results.map((r, i) => {
                if (
                    i !== r.seq ||
                    digest(r.record) !== r.checksum ||
                    r.checksum !== digest(JSON.stringify(spec.first[i]))
                )
                    throw new Error("Checkpoint mismatch");
                return JSON.parse(r.record);
            }),
        );
    };
    await stage(spec.first, 7);
    await assert.rejects(restore, /Incomplete/);
    assert.equal(await stage(spec.first), 7);
    await restore();
    await restore();
    await db.prepare("DELETE FROM checkpoint").run();
    for (const table of spec.tables) {
        const rows = await db
            .prepare('SELECT * FROM "lv_' + table + '"')
            .all<Row>();
        if (rows.results.length !== spec.counts[table])
            throw new Error("Count mismatch: " + table);
    }
    const check = async () => {
        const bad = await db.prepare("PRAGMA foreign_key_check").all();
        if (bad.results.length) throw new Error("Orphan");
    };
    await check();
    const snapshot = async () => {
        const result: Record<string, string> = {};
        for (const table of spec.tables.filter((t) => spec.counts[t])) {
            const rows = await db
                .prepare('SELECT * FROM "lv_' + table + '"')
                .all<Row>();
            result[table] = digest(
                JSON.stringify(
                    rows.results
                        .map((row) =>
                            JSON.stringify(row, Object.keys(row).sort()),
                        )
                        .sort(),
                ),
            );
        }
        return result;
    };
    for (const statement of readFileSync("import/public.sql", "utf8")
        .trim()
        .split(/;\s*(?=CREATE |$)/)
        .filter(Boolean))
        await db.prepare(statement + ";").run();
    await db
        .prepare(
            readFileSync("migrations/0004_reader.sql", "utf8").split(";")[0],
        )
        .run();
    async function surface(i: number, hidden = false) {
        const locale = catalog.languages[i];
        const uuid =
            "00000000-0000-4000-8000-" + String(i + 1).padStart(12, "0");
        const base = "http://localhost/" + locale.segment;
        const detail = await mf.dispatchFetch(base + "/confession/" + uuid);
        assert.equal(detail.status, hidden ? 404 : 200);
        const body = await detail.text();
        if (!hidden)
            assert.ok(
                body.includes("漢字 한국어") &&
                    body.includes(locale.native) &&
                    body.includes('class="story-submission"'),
            );
        for (const url of [
            base,
            base + "/topics/family",
            base + "/search",
            "http://localhost/sitemap.xml",
        ]) {
            const search = url.endsWith("/search");
            const resp = await mf.dispatchFetch(
                url,
                search
                    ? {
                          method: "POST",
                          headers: {
                              Origin: "http://localhost",
                              Cookie: "__Host-lavbe-csrf=" + "s".repeat(43),
                              "X-CSRF-Token": "s".repeat(43),
                              "Content-Type":
                                  "application/x-www-form-urlencoded",
                          },
                          body: "q=" + encodeURIComponent("한국어"),
                      }
                    : {},
            );
            assert.equal(resp.status, 200);
            const text = await resp.text();
            const needle = url.endsWith(".xml")
                ? "/sitemap-" + locale.segment + "-1.xml"
                : uuid;
            assert.equal(text.includes(needle), !hidden);
        }
    }
    for (let i = 0; i < catalog.languages.length; i++) await surface(i);
    const initial = await snapshot();
    if (JSON.stringify(initial) !== JSON.stringify(spec.expected))
        throw new Error(
            "Round trip failed for " +
                Object.keys(initial)
                    .filter((k) => initial[k] !== spec.expected[k])
                    .join(","),
        );
    await apply(spec.delta);
    await surface(0, true);
    const deltaState = await snapshot();
    if (initial.confessions === deltaState.confessions)
        throw new Error("No delta");
    await apply(spec.delta);
    assert.deepEqual(await snapshot(), deltaState);
    await assert.rejects(
        apply([
            {
                sql: "UPDATE lv_confession_ownerships SET confession_id='-999'",
                values: [],
                table: "confession_ownerships",
                key: "",
            },
        ]),
    );
    await check();
    assert.deepEqual(await snapshot(), deltaState);
    const start = performance.now();
    await apply(spec.reverse);
    await check();
    assert.deepEqual(await snapshot(), initial);
    const rollbackMs = performance.now() - start;
    await surface(0);
    const sealed = await db
        .prepare("SELECT secret_ciphertext FROM lv_moderator_mfas")
        .first("secret_ciphertext");
    const row = await db
        .prepare("SELECT * FROM lv_confessions WHERE id='9007199254740993'")
        .first<Row>();
    if (!row || row.public_revision_id !== row.id)
        throw new Error("ID precision");
    // Simulate a new approved write in D1, preserving the complete record including alias and timestamps.
    const rev = await db
        .prepare("SELECT * FROM lv_confession_revisions WHERE confession_id=?")
        .bind(row.id)
        .first<Row>();
    if (!rev) throw new Error("Missing revision");
    const id = "9007199254741999";
    const story = {
        ...row,
        id,
        public_id: "00000000-0000-4000-8000-000000001999",
        public_revision_id: id,
    };
    const revision = { ...rev, id, confession_id: id };
    const owner = await db
        .prepare("SELECT * FROM lv_confession_ownerships WHERE confession_id=?")
        .bind(row.id)
        .first<Row>();
    if (!owner) throw new Error("Missing ownership");
    const grant = {
        ...owner,
        id,
        confession_id: id,
        owner_token_hash: randomBytes(32).toString("hex"),
        recovery_token_hash: randomBytes(32).toString("hex"),
    };
    const fresh = {
        confessions: story,
        confession_revisions: revision,
        confession_ownerships: grant,
    };
    await apply(
        Object.entries(fresh).map(([table, row]) => ({
            table,
            key: id,
            sql:
                "INSERT INTO lv_" +
                table +
                " (" +
                Object.keys(row)
                    .map((k) => '"' + k + '"')
                    .join(",") +
                ") VALUES (" +
                Object.keys(row)
                    .map(() => "?")
                    .join(",") +
                ")",
            values: Object.values(row),
        })),
    );
    await check();
    const back: Record<string, Row> = {};
    for (const table of Object.keys(fresh))
        back[table] = (await db
            .prepare("SELECT * FROM lv_" + table + " WHERE id=?")
            .bind(id)
            .first<Row>())!;
    process.stdout.write(JSON.stringify({ sealed, rollbackMs, back }));
} finally {
    await mf.dispose();
}
