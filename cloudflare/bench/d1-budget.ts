// Local migrated D1, synthetic data only. Run after npm run build.
import assert from "node:assert/strict";
import { timingSafeEqual } from "node:crypto";
import app from "../src/index.tsx";
import { languages } from "../src/data.ts";
import { lab, origin } from "../tests/lab.ts";
import { staffFixture } from "../tests/staff-fixture.ts";
import { metered } from "./d1-metrics.ts";
import { target } from "../src/search-console.ts";

if (!("timingSafeEqual" in crypto.subtle))
    Object.defineProperty(crypto.subtle, "timingSafeEqual", {
        value: timingSafeEqual,
    });
const env = await lab();
const { db, mf } = env;
try {
    const catalog = languages.map((l) => [
        l.code,
        ...Object.entries(l.categories).map(([category, c]) => [
            category,
            Object.keys(c.subtopics)[0],
        ]),
    ]);
    const total = 790;
    for (let start = 0; start < total; start += 250) {
        // Make several category/subtopic pages eligible in each locale, with
        // the same content hashes across languages but distinct hashes locally.
        await db
            .prepare(
                `WITH RECURSIVE seq(n) AS (VALUES(?) UNION ALL SELECT n+1 FROM seq WHERE n+1<?),
   inputs AS (SELECT n,json_extract(?,'$['||CAST(n%? AS INTEGER)||']') lang FROM seq),
   sample AS (SELECT n,json_extract(lang,'$[0]') locale,json_extract(lang,'$['||CAST(1+(CAST(n/? AS INTEGER)%8) AS INTEGER)||']') topic FROM inputs)
   INSERT INTO stories(id,public_id,locale,category_key,subtopic,status,ever_public,approved,published_at,title,body,folded_title,folded_body,content_hash,active_supports)
   SELECT n+1,printf('00000000-0000-4000-8000-%012d',n+1),locale,json_extract(topic,'$[0]'),json_extract(topic,'$[1]'),'public',1,1,'2026-12-10 00:00:00','Fixture','Sample','fixture','sample',printf('%064d',n/?),n%7 FROM sample`,
            )
            .bind(
                start,
                Math.min(start + 250, total),
                JSON.stringify(catalog),
                languages.length,
                languages.length,
                languages.length,
            )
            .run();
    }
    await db
        .prepare(
            "INSERT INTO write_revisions(story,revision,title,body,category_key,reviews_open,status,submitted_at,submission_key_hash,payload_fingerprint) SELECT id,1,title,body,category_key,1,'approved',published_at,content_hash||locale,content_hash FROM stories",
        )
        .run();
    await db.prepare("UPDATE stories SET public_revision=1").run();
    const actor = await staffFixture(env);
    const staffCookie = Object.entries(actor.jar)
        .map(([k, v]) => k + "=" + v)
        .join("; ");
    const settings = await mf.getBindings();
    const rows: Record<string, number[]> = {};
    async function measure(label: string, path: string, privatePage = false) {
        const { binding, metrics } = metered(db);
        const response = await app.request(
            origin + path,
            { headers: privatePage ? { Cookie: staffCookie } : {} },
            { ...settings, DB: binding },
        );
        assert.equal(response.status, 200, label);
        await response.arrayBuffer();
        rows[label] = [metrics.queries, metrics.reads, metrics.writes];
    }
    await measure("index", "/sitemap.xml");
    await measure("shard", "/sitemap-en-1.xml");
    await measure("feed", "/en");
    await measure("weekly", "/en?sort=weekly");
    await measure("page2", "/en?page=2");
    await measure("topic", "/en/topics/family");
    await measure(
        "detail",
        "/en/confession/00000000-0000-4000-8000-000000000001",
    );
    await measure("queue", "/en/moderation?state=public", true);
    await measure("growth", "/en/moderation/growth", true);
    await measure("participation", "/en/moderation/participation", true);
    const probe = metered(db);
    const sample = await target(probe.binding, "2026-12-16 12:15:00");
    assert(sample);
    rows.inspection = [
        probe.metrics.queries,
        probe.metrics.reads,
        probe.metrics.writes,
    ];
    // Synthetic regression ceilings, not billing thresholds. Include the
    // ORM-free auth, grant and middleware statements in each route budget.
    const ceilings: Record<string, number> = {
        index: 60,
        shard: 3500,
        feed: 200,
        weekly: 12,
        page2: 180,
        topic: 225,
        detail: 410,
        queue: 2400,
        growth: 13300,
        participation: 60,
        inspection: 170,
    };
    for (const [label, limit] of Object.entries(ceilings)) {
        const [queries, reads, writes] = rows[label]!;
        assert(queries! > 0 && queries! <= 50, label);
        assert(reads! > 0 && reads! <= limit, label + " reads " + reads);
        assert.equal(writes, 0, label);
    }
    console.log(
        "route [statements, rows read, rows written]",
        JSON.stringify(rows),
    );
} finally {
    await mf.dispose();
}
