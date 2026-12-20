import { afterEach, beforeEach, expect, test } from "vitest";
import { randomUUID, randomBytes } from "node:crypto";
import { parseHTML } from "linkedom";
import { hash, lab, now, values, insert } from "./lab";
import { staffFixture, staffPath } from "./staff-fixture";
import { publishCalendar } from "../src/staff-calendar";
import { freshToken } from "../src/session";
import { deliver } from "../src/scheduler";
import { runDiscovery, type DiscoveryJob } from "../src/discovery-jobs";
import type { Bindings } from "../src/data";
import catalog from "../.generated/catalog.json";

const testKey = "base64:" + randomBytes(32).toString("base64");
let env: Awaited<ReturnType<typeof lab>>;
const site = hash(catalog.staff.growthOrigin);
const labels = catalog.discoveryJobs;
beforeEach(async () => {
    env = await lab([], true, testKey);
});
afterEach(async () => {
    await env?.mf.dispose();
});
const bindings = (args: Partial<Bindings> = {}): Bindings => ({
    DB: env.db,
    LAB: "synthetic",
    TEST_KEY: testKey,
    DISCOVERY_JOBS: "synthetic",
    ...args,
});
const run = (job: DiscoveryJob, time = now, args: Partial<Bindings> = {}) =>
    runDiscovery(bindings(args), job, time);
const count = (table: string) =>
    env.db.prepare("SELECT count(*) n FROM " + table).first<number>("n");
const query = (sql: string, ...args: (string | number)[]) =>
    env.db
        .prepare(sql)
        .bind(...args)
        .run();
const shift = (seconds: number, time = now) =>
    new Date(Date.parse(time.replace(" ", "T") + "Z") + seconds * 1000)
        .toISOString()
        .slice(0, 19)
        .replace("T", " ");
const row = (
    status = "public",
    published = shift(-20 * 3600),
    locale = "en",
) => ({
    public_id: randomUUID(),
    locale,
    status,
    category_key: "family",
    subtopic: null,
    body: "Synthetic excerpt",
    title: "Synthetic article",
    published_at: published,
});
async function seed(...rows: Record<string, unknown>[]) {
    await env.db.batch(
        rows.map((r) => env.db.prepare(insert).bind(...values(r))),
    );
}
async function publish() {
    await seed(row("unpublished"));
    await query(
        "UPDATE stories SET status='public',approved=1,ever_public=1,version=version+1 WHERE status='unpublished'",
    );
}

test("all provider tasks require two independent synthetic gates and a valid UTC instant", async () => {
    await publish();
    const jobs: DiscoveryJob[] = [
        "indexnow",
        "sitemap",
        "reports",
        "inspect",
        "webmaster",
    ];
    for (const task of jobs) {
        expect(
            (await run(task, now, { SCHEDULER_OWNER: "legacy" })).skipped,
        ).toBe(1);
        expect((await run(task, now, { LAB: "off" })).skipped).toBe(1);
        expect(
            (await runDiscovery({ DB: env.db, LAB: "synthetic" }, task, now))
                .skipped,
        ).toBe(1);
        expect((await run(task, "2026-02-30 00:00:00")).skipped).toBe(1);
    }
    for (const table of [
        "receipt",
        "growth_observations",
        "growth_inspections",
        "growth_deliveries",
        "growth_performance",
        "discovery_tasks",
        "discovery_attempts",
    ])
        expect(await count(table)).toBe(0);
    expect(await count("discovery_outbox WHERE state='pending'")).toBe(1);
});

test("staff direct publication and bulk acceptance enqueue once, duplicate consumers cannot acknowledge twice", async () => {
    const actor = await staffFixture(env);
    const submission = {
        idempotency_key: freshToken(),
        content_locale: "en",
        title: "Synthetic direct article",
        body: "Direct publication fixture",
        category_key: "family",
        subtopic_key: "mother",
        age_confirmed: "1",
        reviews_open: "1",
    };
    for (let i = 0; i < 2; i++)
        expect(
            (await actor.request(staffPath + "/write", submission)).status,
        ).toBe(303);
    const batch = await actor.request(staffPath + "/bulk-write/preview", {
        import_mode: "direct",
        age_confirmed: "1",
        csv: "locale,category,title,body\nen,family,Synthetic one,First synthetic entry\naz,family,Synthetic two,Second synthetic entry",
    });
    expect(batch.status).toBe(200);
    const token = parseHTML(await batch.text())
        .document.querySelector('[name="preview"]')
        ?.getAttribute("value");
    expect(!!token).toBe(true);
    expect(
        (
            await actor.request(staffPath + "/bulk-write/publish", {
                preview: token!,
            })
        ).status,
    ).toBe(201);
    expect(await count("discovery_outbox WHERE event_type='publish'")).toBe(3);
    const jobs = await Promise.all([run("indexnow"), run("indexnow")]);
    expect(jobs.reduce((n, r) => n + r.delivered, 0)).toBe(3);
    expect(await count("receipt")).toBe(3);
    expect(
        await count(
            "growth_deliveries WHERE event_type='publish' AND attempts=1 AND response_code=202",
        ),
    ).toBe(3);
    expect(await count("effects WHERE delivered=1")).toBe(3);
    expect(await count("growth_inspections")).toBe(0);
    expect((await run("indexnow", shift(600))).delivered).toBe(0);
});

test("a removal cancels older retries, immediate restore bypasses debounce, and only current events acquire evidence", async () => {
    await publish();
    expect(
        (await run("indexnow", now, { DISCOVERY_FAULT: "timeout" })).retried,
    ).toBe(1);
    expect(
        (await run("indexnow", shift(labels.retryInitial - 1))).processed,
    ).toBe(0);
    await query(
        "UPDATE stories SET status='hidden',version=version+1 WHERE id=1",
    );
    expect(await count("discovery_outbox WHERE state='superseded'")).toBe(1);
    expect((await run("indexnow", shift(5))).delivered).toBe(1);
    await query(
        "UPDATE stories SET status='public',version=version+1 WHERE id=1",
    );
    expect((await run("indexnow", shift(10))).delivered).toBe(1);
    await query(
        "UPDATE stories SET visibility_version=visibility_version+1,version=version+1 WHERE id=1",
    );
    await query(
        "INSERT INTO effects(kind,event_key,story) SELECT 'update_continuation',public_id||':'||version,id FROM stories WHERE id=1",
    );
    expect((await run("indexnow", shift(12))).processed).toBe(0);
    expect(
        (await run("indexnow", shift(labels.updateSeconds + 10))).delivered,
    ).toBe(1);
    await query(
        "UPDATE stories SET status='withdrawn',version=version+1 WHERE id=1",
    );
    expect(
        (await run("indexnow", shift(labels.updateSeconds + 11))).delivered,
    ).toBe(1);
    await query(
        "UPDATE stories SET status='deleted',version=version+1,deleted_at=? WHERE id=1",
        shift(labels.updateSeconds + 12),
    );
    expect(
        (await run("indexnow", shift(labels.updateSeconds + 12))).delivered,
    ).toBe(1);
    const events = await env.db
        .prepare(
            "SELECT event_type,visibility_version FROM growth_deliveries WHERE delivered_at IS NOT NULL ORDER BY visibility_version",
        )
        .all();
    expect(events.results).toEqual(
        [
            "hide",
            "restore",
            "update_continuation",
            "withdraw",
            "terminal_delete",
        ].map((event_type, i) => ({ event_type, visibility_version: i + 2 })),
    );
});

test("permanent upstream rejections and unsafe targets stop, while 429 pauses all targets until a bounded retry", async () => {
    await publish();
    const limited = await run("indexnow", now, { DISCOVERY_FAULT: "quota" });
    expect(limited.retried).toBe(1);
    await publish();
    expect(
        (await run("indexnow", shift(labels.retryInitial - 1))).processed,
    ).toBe(0);
    const retried = await run("indexnow", shift(labels.retryInitial));
    expect(retried.delivered).toBe(2);
    await publish();
    await query("UPDATE stories SET locale='az' WHERE id=3");
    await publish();
    expect(
        (
            await run("indexnow", shift(labels.retryInitial + 10), {
                DISCOVERY_FAULT: "redirect",
            })
        ).failed,
    ).toBe(2);
    expect(
        await count(
            "growth_deliveries WHERE failed_at IS NOT NULL AND response_code IS NULL",
        ),
    ).toBe(1);
    expect(
        await count(
            "growth_deliveries WHERE failed_at IS NOT NULL AND response_code=302",
        ),
    ).toBe(1);
    expect((await run("indexnow", shift(86400))).processed).toBe(0);
});

test("retryable failures reach the attempt cap without acknowledging a failed notification", async () => {
    await publish();
    let at = now;
    for (let i = 0; i < labels.maxAttempts; i++) {
        const result = await run("indexnow", at, {
            DISCOVERY_FAULT: "timeout",
        });
        expect(result.processed).toBe(1);
        expect(result.failed).toBe(Number(i === labels.maxAttempts - 1));
        at = shift(
            Math.min(
                labels.retryMax,
                labels.retryInitial * 2 ** Math.min(labels.retryExponent, i),
            ),
            at,
        );
    }
    expect((await run("indexnow", at)).processed).toBe(0);
    expect(await count("receipt")).toBe(0);
    expect(await count("discovery_outbox WHERE state='failed'")).toBe(1);
    expect(
        await count(
            "growth_deliveries WHERE failed_at IS NOT NULL AND next_attempt_at IS NULL",
        ),
    ).toBe(1);
});

test("an aborted receipt rolls back synthetic delivery state and permits a clean restart", async () => {
    await publish();
    await query(
        "CREATE TRIGGER deny_receipt BEFORE INSERT ON receipt BEGIN SELECT RAISE(ABORT,'Unavailable'); END",
    );
    await expect(run("indexnow")).rejects.toThrow();
    expect(await count("growth_deliveries")).toBe(0);
    expect(await count("discovery_outbox WHERE attempts=0")).toBe(1);
    await query("DROP TRIGGER deny_receipt");
    expect((await run("indexnow")).delivered).toBe(1);
});

test("sitemap success is recorded only once per property and retries preserve the failure timestamp", async () => {
    expect(
        (await run("sitemap", now, { DISCOVERY_FAULT: "denied" })).failed,
    ).toBe(1);
    expect(await count("discovery_tasks WHERE completed_at IS NOT NULL")).toBe(
        0,
    );
    const results = await Promise.all([
        run("sitemap", shift(3600)),
        run("sitemap", shift(3600)),
    ]);
    expect(results.reduce((n, r) => n + r.delivered, 0)).toBe(1);
    await run("sitemap", shift(7200));
    expect(
        await env.db
            .prepare(
                "SELECT attempts,completed_at,last_issue FROM discovery_tasks",
            )
            .first(),
    ).toEqual({ attempts: 2, completed_at: shift(3600), last_issue: null });
    expect(await count("growth_inspections")).toBe(0);
});

test("one locale per report tick, cross-month Pacific catch-up and unknown data remain separate from manual metrics", async () => {
    const start = "2027-01-02 07:58:00";
    const lang = catalog.languages[0]!.code;
    for (const [period, region] of [
        ["2026-12-31", ""],
        ["2027-01-01", ""],
        ["2027-01-01", "USA"],
        ["2027-01-02", ""],
    ] as const)
        await query(
            "INSERT INTO discovery_report_samples(site_key,period,locale,country,clicks,impressions,position) VALUES(?,?,?,?,1,5,3)",
            site,
            period,
            lang,
            region,
        );
    await query(
        "INSERT INTO growth_months(month,locale,indexed_pages,impressions,clicks) VALUES('2027-01',?,9,88,1)",
        lang,
    );
    expect((await run("reports", start)).delivered).toBe(1);
    expect(await count("discovery_tasks WHERE work_day='2027-01-01'")).toBe(1);
    expect(await count("growth_performance WHERE period='2027-01-01'")).toBe(2);
    expect(await count("growth_performance WHERE period='2027-01-02'")).toBe(0);
    for (let i = 1; i <= catalog.languages.length; i++)
        await run("reports", shift(5 * i, start));
    expect(await count("growth_performance WHERE period='2026-12-31'")).toBe(1);
    expect(await count("growth_performance")).toBe(3);
    expect(
        await count("growth_months WHERE indexed_pages=9 AND impressions=88"),
    ).toBe(1);
    expect(await count("growth_inspections")).toBe(0);
});

test("report failures defer just the affected language for an hour", async () => {
    const first = "report:current:" + catalog.languages[0]!.code;
    expect(
        (await run("reports", now, { DISCOVERY_FAULT: "timeout" })).retried,
    ).toBe(1);
    expect((await run("reports", shift(300))).delivered).toBe(1);
    expect(await count("discovery_tasks WHERE completed_at IS NULL")).toBe(1);
    await run("reports", shift(3600));
    expect(
        await env.db
            .prepare(
                "SELECT attempts,completed_at FROM discovery_tasks WHERE task=?",
            )
            .bind(first)
            .first(),
    ).toEqual({ attempts: 2, completed_at: shift(3600) });
});

test("rolling inspections reserve window capacity and atomically avoid duplicate, future or never-public samples", async () => {
    await seed(
        row("public", shift(-200 * 3600)),
        row(),
        row("hidden"),
        row("unpublished"),
        row("public", shift(3600)),
    );
    const jobs = await Promise.all([
        run("inspect", now, { DISCOVERY_PASS: "indexed" }),
        run("inspect", now, { DISCOVERY_PASS: "indexed" }),
    ]);
    expect(jobs.reduce((n, r) => n + r.delivered, 0)).toBeGreaterThan(0);
    expect(
        await count("growth_inspections WHERE story=2 AND signal='indexed'"),
    ).toBe(1);
    expect(
        await count("discovery_attempts WHERE story=2 AND window_hours=24"),
    ).toBe(1);
    expect(await count("growth_inspections WHERE story IN (3,4,5)")).toBe(0);
    await run("inspect", shift(300));
    expect(
        await count(
            "growth_inspections WHERE story=1 AND signal='unknown' AND last_crawled_at IS NULL",
        ),
    ).toBeLessThanOrEqual(1);
    expect(await count("growth_inspections")).toBe(2);
    expect((await run("inspect", shift(600))).processed).toBe(0);
    await query(
        "UPDATE stories SET public_updated_at=?,visibility_version=visibility_version+1 WHERE id=2",
        shift(601),
    );
    await run("inspect", shift(602), { DISCOVERY_PASS: "excluded" });
    expect(
        await count(
            "growth_inspections WHERE story=2 AND visibility_version=2 AND signal='excluded'",
        ),
    ).toBe(1);
    expect(
        await count(
            "growth_inspections WHERE story=2 AND visibility_version=1 AND signal='indexed'",
        ),
    ).toBe(1);
});

test("inspection failures consume quota, defer a single URL, and reset only at Pacific midnight", async () => {
    const at = "2026-12-17 07:30:00";
    await seed(
        row("public", shift(-20 * 3600, at)),
        row("public", shift(-19 * 3600, at)),
        row("public", shift(-18 * 3600, at)),
    );
    expect(
        (await run("inspect", at, { DISCOVERY_FAULT: "timeout" })).retried,
    ).toBe(1);
    expect(
        (await run("inspect", shift(300, at), { DISCOVERY_FAULT: "quota" }))
            .retried,
    ).toBe(1);
    expect(await count("discovery_attempts WHERE work_day='2026-12-16'")).toBe(
        2,
    );
    expect(await count("growth_inspections")).toBe(0);
    expect((await run("inspect", shift(600, at))).processed).toBe(0);
    expect((await run("inspect", shift(1800, at))).delivered).toBe(1);
    expect(await count("discovery_attempts WHERE work_day='2026-12-17'")).toBe(
        1,
    );
    expect(await count("growth_inspections WHERE signal='unknown'")).toBe(1);
});

test("inspection daily ceiling and protected windows hold under parallel consumers", async () => {
    const ceiling = Math.min(2000, labels.inspectionLimit);
    const spare =
        ceiling -
        Math.floor((ceiling * 9) / (10 * labels.hours.length)) *
            labels.hours.length;
    await seed(
        ...Array.from({ length: spare + 2 }, () =>
            row("public", shift(-200 * 3600)),
        ),
    );
    for (let p = 0; p <= spare; p += 2)
        await Promise.all([
            run("inspect", shift(60 * p)),
            run("inspect", shift(60 * (p + 1))),
        ]);
    expect(
        await count("discovery_attempts WHERE window_hours IS NULL"),
    ).toBeLessThanOrEqual(spare);
    await seed(row());
    await run("inspect", shift(60 * (spare + 3)));
    expect(await count("discovery_attempts WHERE window_hours=24")).toBe(1);
    expect(await count("discovery_attempts")).toBeLessThanOrEqual(ceiling);
});

test("manual webmaster samples never infer a Bing index, and no verdict is synthesized from absence", async () => {
    await seed(
        row(),
        row("hidden"),
        row("public", shift(1)),
        row("unpublished"),
    );
    expect(
        (await run("webmaster", now, { DISCOVERY_FAULT: "invalid" })).failed,
    ).toBe(1);
    expect(await count("growth_observations")).toBe(0);
    await run("webmaster", shift(10));
    expect(await count("growth_observations")).toBe(0);
    await run("webmaster", shift(20));
    await run("webmaster", shift(30), { DISCOVERY_PASS: "indexed" });
    expect(
        await count(
            "growth_observations WHERE story=1 AND engine='bing' AND signal='crawled' AND source='api'",
        ),
    ).toBe(1);
    expect(
        await count(
            "growth_observations WHERE engine='bing' AND signal='indexed'",
        ),
    ).toBe(0);
    expect(
        await count(
            "growth_observations WHERE story=1 AND engine='yandex' AND signal='indexed'",
        ),
    ).toBe(1);
    expect(await count("growth_observations WHERE story IN (2,4)")).toBe(0);
    expect(await count("growth_deliveries")).toBe(0);
});

test("guest approval, approved edit and scheduled staff publication each retain the correct revision without premature scheduling", async () => {
    const author = await staffFixture(env);
    await seed({ ...row("unpublished"), published_at: null });
    const issue = async (revision: number) => {
        const label = "Synthetic revision " + revision;
        await query(
            "INSERT INTO write_revisions(story,revision,title,body,category_key,reviews_open,submitted_at,age_confirmed_at,submission_key_hash,payload_fingerprint) VALUES(1,?,?,?,'family',0,?,?,?,?)",
            revision,
            label,
            label,
            now,
            now,
            hash(randomUUID()),
            hash(randomUUID()),
        );
    };
    const accept = async (revision: number) => {
        const response = await author.request(
            staffPath + "/confessions/1/decision",
            {
                revision_id: String(revision),
                expected_lock_version: String(revision),
                idempotency_key: randomBytes(
                    catalog.reader.keyLength / 2,
                ).toString("hex"),
                decision: "approve",
                reason_code: "acceptable",
            },
        );
        expect(response.status).toBe(303);
    };
    await issue(1);
    expect((await run("indexnow")).processed).toBe(0);
    await accept(1);
    expect((await run("indexnow")).delivered).toBe(1);
    await issue(2);
    expect(await count("discovery_outbox")).toBe(1);
    await accept(2);
    expect((await run("indexnow", shift(labels.updateSeconds))).delivered).toBe(
        1,
    );
    expect(
        (
            await env.db
                .prepare(
                    "SELECT visibility_version,public_revision_id FROM growth_deliveries ORDER BY visibility_version",
                )
                .all()
        ).results,
    ).toEqual([
        { visibility_version: 1, public_revision_id: 1 },
        { visibility_version: 2, public_revision_id: 2 },
    ]);
    const fields = {
        idempotency_key: freshToken(),
        content_locale: "az",
        title: "Synthetic scheduled article",
        body: "Synthetic scheduling body",
        category_key: "family",
        subtopic_key: "mother",
        age_confirmed: "1",
        reviews_open: "1",
        publish_at: "2026-12-17T13:00",
    };
    expect((await author.request(staffPath + "/calendar", fields)).status).toBe(
        303,
    );
    expect((await publishCalendar(bindings(), now)).published).toBe(0);
    expect(await count("discovery_outbox")).toBe(2);
    const due = "2026-12-17 13:00:00";
    expect((await publishCalendar(bindings(), due)).published).toBe(1);
    expect(await count("discovery_outbox")).toBe(3);
    expect((await run("indexnow", due)).delivered).toBe(1);
});

test("a previously-unpublished deletion, missing approved projection, invalid UUID, and future date cannot be submitted", async () => {
    await seed(
        row("unpublished"),
        row(),
        { ...row(), public_id: "synthetic-invalid" },
        row("public", shift(86400)),
    );
    await query(
        "UPDATE stories SET status='deleted',version=version+1,deleted_at=? WHERE id=1",
        now,
    );
    await query(
        "UPDATE stories SET public_revision=1,version=version+1 WHERE id=2",
    );
    await query(
        "INSERT INTO effects(kind,event_key,story) SELECT 'public',public_id||':'||version,id FROM stories WHERE id IN (3,4)",
    );
    const counts = await run("indexnow");
    expect(counts.failed).toBe(1);
    expect(counts.delivered).toBe(0);
    expect(await count("discovery_outbox WHERE story=1")).toBe(0);
    expect(await count("receipt")).toBe(0);
    expect((await run("inspect")).delivered).toBe(0);
    expect(await count("growth_inspections")).toBe(0);
});

test("bounded reservation cleanup retains fresh deferrals and historical inspection evidence", async () => {
    await seed(row("public", "2026-10-01 00:00:00"));
    const cap = Math.min(labels.batchSize, 500);
    const old = "2026-11-01 00:00:00";
    for (let i = 0; i <= cap; i += 35) {
        await env.db.batch(
            Array.from({ length: Math.min(35, cap - i + 1) }, (_, k) =>
                env.db
                    .prepare(
                        "INSERT INTO discovery_attempts(site_key,story,visibility_version,public_revision_id,work_day,attempted_at,signal) VALUES(?,1,1,0,'2026-11-01',?,'indexed')",
                    )
                    .bind(site, shift(i + k, old)),
            ),
        );
    }
    await query(
        "INSERT INTO discovery_attempts(site_key,story,visibility_version,public_revision_id,work_day,attempted_at,next_attempt_at,issue) VALUES(?,1,1,0,'2026-11-01',?,?,'timeout')",
        site,
        shift(cap + 2, old),
        shift(3600),
    );
    await run("inspect");
    expect(await count("discovery_attempts WHERE work_day='2026-11-01'")).toBe(
        2,
    );
    expect(await count("discovery_attempts WHERE issue='timeout'")).toBe(1);
    expect(await count("growth_inspections")).toBe(cap + 1);
});

const tick = Date.parse(now.replace(" ", "T") + "Z") / 1000;
const ticket = (
    job: DiscoveryJob,
    slot = tick,
    at = now,
    args: Partial<Bindings> = {},
) => runDiscovery(bindings(args), job, at, slot);

test("a replay returns the original report result without advancing another locale, even across competing leases", async () => {
    const lang = catalog.languages[0]!.code;
    await query(
        "INSERT INTO discovery_report_samples(site_key,period,locale,clicks,impressions) VALUES(?,'2026-12-16',?,2,9)",
        site,
        lang,
    );
    const pair = await Promise.all([ticket("reports"), ticket("reports")]);
    expect(pair[0]).toEqual(pair[1]);
    expect(pair[0]!.delivered).toBe(1);
    expect(
        await ticket("reports", tick, shift(900), {
            DISCOVERY_FAULT: "timeout",
        }),
    ).toEqual(pair[0]);
    expect(await count("discovery_tasks WHERE task LIKE 'report:%'")).toBe(1);
    expect(
        await count("growth_performance WHERE clicks=2 AND impressions=9"),
    ).toBe(1);
    expect((await ticket("reports", tick + 300, shift(900))).delivered).toBe(1);
    expect(await count("discovery_tasks WHERE task LIKE 'report:%'")).toBe(2);
    expect(await count("discovery_tickets WHERE settled=1")).toBe(2);
    expect((await run("reports", shift(910))).delivered).toBe(1);
    expect(await count("discovery_tickets")).toBe(2);
});

test("inspection lease replay cannot spend a second quota unit on success, timeout or permanent failure", async () => {
    await seed(row(), row(), row(), row());
    const transient = await ticket("inspect", tick, now, {
        DISCOVERY_FAULT: "timeout",
    });
    expect(transient.retried).toBe(1);
    expect(
        await ticket("inspect", tick, shift(7200), {
            DISCOVERY_PASS: "indexed",
        }),
    ).toEqual(transient);
    const failed = await ticket("inspect", tick + 300, shift(300), {
        DISCOVERY_FAULT: "denied",
    });
    expect(failed.failed).toBe(1);
    expect(await ticket("inspect", tick + 300, shift(7200))).toEqual(failed);
    expect(await count("discovery_attempts")).toBe(2);
    expect(await count("growth_inspections")).toBe(0);
    const pair = await Promise.all([
        ticket("inspect", tick + 600, shift(600)),
        ticket("inspect", tick + 600, shift(600)),
    ]);
    expect(pair[0]).toEqual(pair[1]);
    expect(pair[0]!.delivered).toBeGreaterThan(0);
    expect(await ticket("inspect", tick + 600, shift(7200))).toEqual(pair[0]);
    expect(await count("discovery_attempts")).toBe(2 + pair[0]!.processed);
    expect(await count("growth_inspections")).toBe(pair[0]!.delivered);
    expect(await count("discovery_tickets WHERE settled=0")).toBe(0);
});

test("IndexNow receipts survive idle and mixed-result replays but roll back on atomic failure", async () => {
    const idle = await ticket("indexnow");
    expect(idle.skipped).toBe(1);
    await publish();
    await publish();
    await query("UPDATE stories SET locale='az' WHERE id=2");
    expect(await ticket("indexnow", tick, shift(60))).toEqual(idle);
    const issue = await ticket("indexnow", tick + 60, shift(60), {
        DISCOVERY_FAULT: "timeout",
    });
    expect(issue).toEqual({
        processed: 2,
        failed: 1,
        retried: 1,
        delivered: 0,
        skipped: 0,
    });
    const retryAt = shift(120 + labels.retryInitial);
    expect(await ticket("indexnow", tick + 60, retryAt)).toEqual(issue);
    expect(await count("discovery_outbox WHERE attempts=1")).toBe(2);
    await query(
        "CREATE TRIGGER block_atomic_receipt BEFORE INSERT ON receipt BEGIN SELECT RAISE(ABORT,'Unavailable'); END",
    );
    await expect(ticket("indexnow", tick + 120, retryAt)).rejects.toThrow();
    expect(await count("discovery_tickets")).toBe(2);
    expect(await count("discovery_outbox WHERE attempts=1")).toBe(2);
    await query("DROP TRIGGER block_atomic_receipt");
    const retried = await ticket("indexnow", tick + 120, retryAt);
    expect(retried.delivered).toBe(1);
    await publish();
    expect(await ticket("indexnow", tick + 120, retryAt)).toEqual(retried);
    expect(await count("discovery_outbox WHERE attempts=0")).toBe(1);
    expect(await count("receipt")).toBe(1);
});

test("provider tickets validate timestamps, isolate jobs and preserve cursor and sitemap outcomes", async () => {
    await seed(row(), row());
    for (const slot of [tick + 60, tick - 1, 0, -60, NaN])
        expect((await ticket("webmaster", slot)).skipped).toBe(1);
    expect(await count("discovery_tickets")).toBe(0);
    const error = await ticket("sitemap", tick, now, {
        DISCOVERY_FAULT: "invalid",
    });
    const data = await ticket("webmaster", tick, now, {
        DISCOVERY_PASS: "indexed",
    });
    expect(error.failed).toBe(1);
    expect(data.delivered).toBe(2);
    expect(await ticket("sitemap", tick, shift(3600))).toEqual(error);
    expect(await ticket("webmaster", tick, shift(3600))).toEqual(data);
    expect(await count("discovery_tasks WHERE attempts=1")).toBe(2);
    expect(
        await count("discovery_tasks WHERE task='webmaster' AND cursor=2"),
    ).toBe(1);
    expect(await count("growth_observations")).toBe(4);
    expect(await count("discovery_tickets")).toBe(2);
    expect((await ticket("sitemap", tick + 3600, shift(3600))).delivered).toBe(
        1,
    );
    expect((await ticket("sitemap", tick + 7200, shift(7200))).skipped).toBe(1);
    await query(
        "INSERT INTO job_queue(job,tick,available,state,finished) VALUES('sitemap',?,?,'done',?)",
        tick,
        tick,
        tick,
    );
    await query("DELETE FROM job_queue WHERE job='sitemap' AND state='done'");
    expect(await count("discovery_tickets WHERE job='sitemap'")).toBe(2);
    expect(await count("discovery_tickets WHERE job='webmaster'")).toBe(1);
});

test("scheduler recovery after a lost acknowledgement records the original inspection failure exactly once", async () => {
    const active = bindings({ SCHEDULER_OWNER: "worker-lab", CLOCK: now });
    await seed(row(), row());
    const work = { job: "inspect", tick };
    await query(
        "INSERT INTO job_queue(job,tick,available,state,attempts,lease) VALUES('inspect',?,?,'running',1,'expired')",
        tick,
        tick + 600,
    );
    const original = await runDiscovery(
        { ...active, DISCOVERY_FAULT: "timeout" },
        "inspect",
        now,
        tick,
    );
    expect(original.retried).toBe(1);
    expect(await deliver(active, work, tick + 599)).toBe("ignored");
    expect(await deliver(active, work, tick + 600)).toBe("done");
    expect(await deliver(active, work, tick + 601)).toBe("ignored");
    expect(await count("discovery_attempts")).toBe(1);
    expect(await count("growth_inspections")).toBe(0);
    expect(
        await count(
            "job_signals WHERE job='inspect' AND failed IS NOT NULL AND failures=1 AND succeeded IS NULL AND work=0",
        ),
    ).toBe(1);
    expect(await count("job_queue WHERE state='done' AND attempts=2")).toBe(1);
});
