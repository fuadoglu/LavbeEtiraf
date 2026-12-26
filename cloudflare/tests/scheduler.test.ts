import { afterEach, beforeEach, expect, test } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { lab, now, origin } from "./lab";
import { staffFixture, staffPath } from "./staff-fixture";
import { freshToken } from "../src/session";
import type { Bindings } from "../src/data";
import { jobs, scheduled, due, deliver, drain, queue } from "../src/scheduler";
import { redact } from "../src/retention";
import { epoch } from "../src/staff-calendar";
import catalog from "../.generated/catalog.json";

const key = "base64:" + randomBytes(32).toString("base64"),
    tick = epoch(now) / 1000;
let site: Awaited<ReturnType<typeof lab>>;
let env: Bindings;
beforeEach(async () => {
    site = await lab([], true, key);
    env = {
        DB: site.db,
        TEST_KEY: key,
        LAB: "synthetic",
        CLOCK: now,
        SCHEDULER_OWNER: "worker-lab",
    };
});
afterEach(() => site?.mf.dispose());
const event = (sec = tick) => ({
    cron: "* * * * *",
    scheduledTime: sec * 1000,
});
const one = (q: string) => site.db.prepare(q).first<number>("n");
test("readiness checks actual columns; private health and guarded local demo never open storage", async () => {
    const routes: [string, number, string?][] = [
        ["/ready", 200],
        ["/scheduler-health", 503],
        ["/up", 200],
        ["/admin", 404],
        ["/storage/test", 403],
        ["/storage/test", 403, "PUT"],
        ["/_ui/admin-preview", 200],
    ];
    for (const [path, status, method] of routes) {
        const result = await site.mf.dispatchFetch(origin + path, {
            method: method ?? "GET",
        });
        expect(result.status, path).toBe(status);
        expect(result.headers.get("cache-control")).toContain("no-store");
        expect(result.headers.get("x-robots-tag")).toContain("noindex");
        expect(result.headers.has("set-cookie")).toBe(false);
        const body = await result.text();
        if (path === "/ready") expect(body).toEqual('{"status":"ready"}');
        if (path.startsWith("/_ui")) {
            expect(body).toContain("disabled");
            expect(body).not.toContain("undefined");
        }
    }
    await site.db.prepare("DROP TABLE job_clock").run();
    const down = await site.mf.dispatchFetch(origin + "/ready");
    expect(down.status).toBe(503);
    expect(await down.text()).toBe('{"status":"unavailable"}');
});
test("a single active scheduler can signal healthy, never from the future or after expiry", async () => {
    expect(jobs).toHaveLength(12);
    await scheduled(event(), { ...env, SCHEDULER_OWNER: "legacy" });
    await scheduled(event(), { ...env, LAB: undefined } as unknown as Bindings);
    expect(await one("SELECT COUNT(*) n FROM job_clock")).toBe(0);
    await scheduled(event(), env);
    const health = async () =>
        (await site.mf.dispatchFetch(origin + "/scheduler-health")).status;
    expect(await health()).toBe(204);
    await scheduled(event(tick + 60), env);
    expect(await health()).toBe(503);
    await scheduled(event(tick - 360), env);
    expect(await one("SELECT tick n FROM job_clock")).toBe(tick + 60);
    await site.db
        .prepare("UPDATE job_clock SET tick=?")
        .bind(tick - 360)
        .run();
    expect(await health()).toBe(503);
    expect(await one("SELECT COUNT(*) n FROM job_queue")).toBe(0);
});
test("timetables, optional integrations, daily cleanup and metadata-only monitoring", async () => {
    const e: Bindings = {
        ...env,
        ALERT_SINK: "local",
        DISCOVERY_JOBS: "synthetic",
        TEST_RETENTION: { resolved: 30 },
    };
    expect(await due(e, tick + 120)).toEqual(["indexnow", "sitemap"]);
    expect(await due(e, tick + 180)).toEqual(["indexnow", "inspect"]);
    expect(await due(e, tick + 300)).toEqual([
        "indexnow",
        "reports",
        "monitor",
    ]);
    const midnight = epoch("2026-12-16 00:00:00") / 1000;
    expect(await due(e, midnight)).toEqual(
        expect.arrayContaining(["cache", "retention", "reports", "monitor"]),
    );
    expect(
        await due(e, epoch("2026-12-16 " + catalog.readCleanup + ":00") / 1000),
    ).toContain("readers");
    await Promise.all(
        Array.from({ length: 5 }, () =>
            scheduled(event(midnight), {
                ...env,
                ALERT_SINK: "local",
                TEST_RETENTION: { resolved: 1, rejected: 2, deleted: 1 },
            }),
        ),
    );
    expect(
        await one(
            "SELECT COUNT(*) n FROM job_queue WHERE state='done' AND attempts=1",
        ),
    ).toBe(3);
    expect(await one("SELECT COUNT(*) n FROM lab_alerts")).toBe(1);
});
test("a timed out event retries twice, survives restart, and ends in an inspectable dead letter without sensitive error details", async () => {
    const t = { job: "monitor", tick };
    await site.db
        .prepare(
            "INSERT INTO job_queue(job,tick,available) VALUES('monitor',?,?)",
        )
        .bind(tick, tick)
        .run();
    const fail = async () => {
        throw Error("private body");
    };
    expect(await deliver(env, t, tick, fail)).toBe("waiting");
    expect(await deliver(env, t, tick + 59, fail)).toBe("ignored");
    expect(await deliver(env, t, tick + 60, fail)).toBe("waiting");
    expect(await deliver(env, t, tick + 179, fail)).toBe("ignored");
    expect(await deliver(env, t, tick + 180, fail)).toBe("dead");
    expect(await deliver(env, t, tick + 999)).toBe("ignored");
    expect(
        await one("SELECT failures n FROM job_signals WHERE job='monitor'"),
    ).toBe(3);
    expect(
        JSON.stringify(await site.db.prepare("SELECT * FROM job_queue").all()),
    ).not.toContain("private body");
    expect(await drain(env, tick + 86400)).toHaveLength(0);
});
test("expired claim is reclaimed only once and a crashed final attempt cannot strand later work", async () => {
    const init = site.db.prepare(
        "INSERT INTO job_queue(job,tick,available,attempts,state,lease) VALUES(?,?,?,?,'running','old')",
    );
    await site.db.batch([
        init.bind("monitor", tick, tick + 60, 1),
        init.bind("calendar", tick, tick + 60, 3),
    ]);
    expect(await drain(env, tick + 59)).toHaveLength(0);
    const done = await Promise.all(
        Array.from({ length: 20 }, () =>
            deliver(env, { job: "monitor", tick }, tick + 60),
        ),
    );
    expect(done.filter((v) => v === "done")).toHaveLength(1);
    await drain(env, tick + 60);
    expect(
        await one("SELECT COUNT(*) n FROM job_queue WHERE state='dead'"),
    ).toBe(1);
    expect(
        await one("SELECT attempts n FROM job_queue WHERE state='done'"),
    ).toBe(2);
});
test("scheduler publishes a due calendar item exactly once across repeated ticks and queue wake-ups", async () => {
    const admin = await staffFixture(site);
    const result = await admin.request(staffPath + "/calendar", {
        idempotency_key: freshToken(),
        content_locale: "az",
        title: "Test calendar",
        body: "Scheduled synthetic " + randomUUID(),
        category_key: "family",
        subtopic_key: "mother",
        age_confirmed: "1",
        reviews_open: "1",
        publish_at: "2026-12-17T13:00",
    });
    expect(result.status).toBe(303);
    const dueAt = epoch("2026-12-17 13:00:00") / 1000;
    const active = { ...env, CLOCK: "2026-12-17 13:00:00" };
    expect(await due(active, dueAt - 60)).not.toContain("calendar");
    await Promise.all(
        Array.from({ length: 5 }, () => scheduled(event(dueAt), active)),
    );
    let ack = 0,
        retry = 0;
    const batch = {
        messages: [
            { job: "calendar", tick: dueAt },
            { job: "invalid", tick },
            { job: "reports", tick: dueAt + 60 },
        ].map((body) => ({
            body,
            ack() {
                ack++;
            },
            retry() {
                retry++;
            },
        })),
        retryAll() {
            retry++;
        },
    } as unknown as MessageBatch<unknown>;
    await queue(batch, active);
    await queue(batch, { ...active, SCHEDULER_OWNER: "legacy" });
    expect([ack, retry]).toEqual([3, 1]);
    expect(
        await one(
            "SELECT COUNT(*) n FROM staff_calendar WHERE status='published'",
        ),
    ).toBe(1);
    expect(
        await one("SELECT COUNT(*) n FROM stories WHERE status='public'"),
    ).toBe(1);
    expect(await one("SELECT COUNT(*) n FROM job_queue")).toBe(1);
});
test("retention uses separate configured periods, preserves holds and never publishes or destroys a pending case", async () => {
    const db = site.db;
    await db
        .prepare(
            "INSERT INTO stories(id,public_id,locale,category_key,status,deleted_at,title,body,folded_title,folded_body,content_hash) VALUES(1,?,'az','family','deleted','2026-11-01 00:00:00','','','','','test')",
        )
        .bind(randomUUID())
        .run();
    await db
        .prepare(
            "INSERT INTO reader_comments(id,story,public_id,author_alias,status,body) VALUES(1,1,?,'fixture','hidden','private')",
        )
        .bind(randomUUID())
        .run();
    await db
        .prepare("INSERT INTO retention_hold(story,held) VALUES(1,1)")
        .run();
    expect(await redact(env, now)).toBe(0);
    for (const days of [0, 1, -1, NaN])
        expect(
            await redact({ ...env, TEST_RETENTION: { deleted: days } }, now),
        ).toBe(0);
    await db.prepare("DELETE FROM retention_hold").run();
    const e = { ...env, TEST_RETENTION: { deleted: 30, resolved: 30 } };
    await db
        .prepare(
            "INSERT INTO reader_report_groups(target_type,target_id,story,channel,last_reason_code,first_reported_at,last_reported_at,review_started_at) VALUES('confession',1,1,'community','safety',?,?,?)",
        )
        .bind(now, now, now)
        .run();
    expect(await redact(e, now)).toBe(0);
    await db
        .prepare(
            "UPDATE reader_report_groups SET status='resolved',resolved_at=?",
        )
        .bind(now)
        .run();
    expect(await redact(e, now)).toBe(1);
    expect(await redact(e, now)).toBe(0);
    expect(
        await db.prepare("SELECT body FROM reader_comments").first("body"),
    ).toBe("");
});

test("a later heartbeat does not drop an earlier midnight or a one-minute gap", async () => {
    const mid = epoch("2026-12-16 00:00:00") / 1000;
    const active: Bindings = {
        ...env,
        ALERT_SINK: "local",
        TEST_RETENTION: { resolved: 1 },
    };
    await scheduled(event(mid + 60), active);
    await Promise.all([
        scheduled(event(mid), active),
        scheduled(event(mid), active),
    ]);
    expect(await one("SELECT tick n FROM job_clock")).toBe(mid + 60);
    expect(
        await one(
            "SELECT COUNT(*) n FROM job_queue WHERE state='done' AND attempts=1",
        ),
    ).toBe(3);
    await scheduled(event(mid + 360), active);
    expect(await one("SELECT COUNT(*) n FROM job_minutes")).toBe(7);
    expect(await one("SELECT COUNT(*) n FROM lab_alerts")).toBe(2);
});
test("a deferred earlier job cannot deadlock a later expired lease or starve unrelated work", async () => {
    const d = site.db;
    const row = d.prepare(
        "INSERT INTO job_queue(job,tick,available,attempts,state,lease) VALUES('monitor',?,?,?,?,?)",
    );
    await d.batch([
        row.bind(tick, tick + 180, 1, "waiting", null),
        row.bind(tick + 120, tick + 420, 1, "running", "lost"),
        d
            .prepare(
                "INSERT INTO job_queue(job,tick,available) VALUES('calendar',?,?)",
            )
            .bind(tick, tick + 240),
    ]);
    expect(await drain(env, tick + 300, 1)).toEqual(["done"]);
    expect(await drain(env, tick + 420, 1)).toEqual(["done"]);
    expect(await drain(env, tick + 420, 1)).toEqual(["done"]);
    expect(
        await one("SELECT COUNT(*) n FROM job_queue WHERE state='done'"),
    ).toBe(3);
});
test("after a failed delivery, a provider cooldown or no-data tick cannot report success", async () => {
    const d = site.db;
    await d
        .prepare(
            "INSERT INTO job_queue(job,tick,available) VALUES('inspect',?,?)",
        )
        .bind(tick, tick)
        .run();
    const t = { job: "inspect", tick };
    expect(
        await deliver(env, t, tick, async () => {
            throw Error("not sent");
        }),
    ).toBe("waiting");
    expect(await deliver(env, t, tick + 60, async () => null)).toBe("done");
    expect(
        await d
            .prepare(
                "SELECT succeeded,failed,failures FROM job_signals WHERE job='inspect'",
            )
            .first(),
    ).toEqual({ succeeded: null, failed: tick, failures: 1 });
});

test("separate AI gates and Baku midnight expiration cannot erase a later draft on replay", async () => {
    const db = site.db;
    await db
        .prepare(
            "UPDATE automation_controls SET review=1,generate=1,model_profile=?,story_model=?,generation_budget=30,review_budget=20,monthly_budget=100,languages=?",
        )
        .bind(
            Object.keys(catalog.automation.profiles)[0]!,
            Object.keys(catalog.automation.story_profiles)[0]!,
            JSON.stringify(["en"]),
        )
        .run();
    expect(await due(env, tick)).toEqual([]);
    const trial: Bindings = {
        ...env,
        AUTOMATION_LAB: "synthetic",
        AUTOMATION_LAB_MONTHLY_CENTS: 100,
        AUTOMATION_LAB_NOTICE_SINCE: "2026-12-01 00:00:00",
    };
    expect(await due(trial, tick)).toEqual(["ai_review", "ai_generation"]);
    expect(await due(trial, tick + 60)).toEqual(["ai_review"]);
    expect(
        await due({ ...trial, AUTOMATION_LAB_MONTHLY_CENTS: 0 }, tick),
    ).toEqual([]);
    const draft = db.prepare(
        "INSERT INTO ai_production_tasks(day,batch,slot,kind,locale,category,status,editor_scope,created_at,updated_at,ciphertext) VALUES(?,'pending',1,'confession','az','family','draft','test',?,?,'fixture')",
    );
    await db.batch(
        ["2026-12-16", "2026-12-17", "2026-12-18"].map((day) =>
            draft.bind(day, now, now),
        ),
    );
    const expiry = epoch("2026-12-16 20:05:00") / 1000;
    expect(await due(env, expiry)).toEqual(["ai_expiry"]);
    await scheduled(event(expiry), env);
    expect(
        await one(
            "SELECT COUNT(*) n FROM ai_production_tasks WHERE status='expired' AND ciphertext IS NULL AND day='2026-12-16'",
        ),
    ).toBe(1);
    expect(
        await one(
            "SELECT COUNT(*) n FROM ai_production_tasks WHERE status='draft'",
        ),
    ).toBe(2);
    expect(await one("SELECT COUNT(*) n FROM automation_usage")).toBe(0);
});

test("a service outage records failure without a second reservation or a false success after cooldown", async () => {
    const e: Bindings = {
        ...env,
        DISCOVERY_JOBS: "synthetic",
        DISCOVERY_FAULT: "quota",
    };
    await scheduled(event(tick + 120), e);
    expect(
        await one("SELECT failures n FROM job_signals WHERE job='sitemap'"),
    ).toBe(1);
    expect(
        await one(
            "SELECT COUNT(*) n FROM discovery_tickets WHERE job='sitemap' AND settled=1",
        ),
    ).toBe(1);
    await scheduled(event(tick + 120), e);
    expect(
        await one("SELECT attempts n FROM job_queue WHERE job='sitemap'"),
    ).toBe(1);
    expect(
        await one(
            "SELECT COUNT(*) n FROM job_signals WHERE job='sitemap' AND succeeded IS NOT NULL",
        ),
    ).toBe(0);
});

test("MOD-05: readiness fails closed without the pending response cancellation trigger", async () => {
    await site.db
        .prepare("DROP TRIGGER IF EXISTS staff_cancel_hidden_responses")
        .run();
    const down = await site.mf.dispatchFetch(origin + "/ready");
    expect(down.status).toBe(503);
    expect(await down.text()).toBe('{"status":"unavailable"}');
});
