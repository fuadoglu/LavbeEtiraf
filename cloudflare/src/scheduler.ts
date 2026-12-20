import type { Bindings } from "./data";
import catalog from "../.generated/catalog.json";
import { publishCalendar, epoch, sqlTime } from "./staff-calendar";
import { automationJobs, dates, controls, ready } from "./automation-jobs";
import { runDiscovery } from "./discovery-jobs";
import { maintenance } from "./housekeeping";
import { cleanupReads } from "./consent";
import { redact } from "./retention";

export const jobs = [
    "indexnow",
    "sitemap",
    "reports",
    "inspect",
    "cache",
    "readers",
    "retention",
    "monitor",
    "calendar",
    "ai_review",
    "ai_generation",
    "ai_expiry",
] as const;
type Job = (typeof jobs)[number];
type Ticket = { job: Job; tick: number };
type Claim = Ticket & { attempts: number; lease: string };
const owner = (env: Bindings) =>
    env.LAB === "synthetic" &&
    env.SCHEDULER_OWNER === "worker-lab" &&
    !!env.CLOCK &&
    !!env.TEST_KEY;
const stamp = (sec: number) => sqlTime(sec * 1000);
const long = new Set<Job>([
    "sitemap",
    "reports",
    "inspect",
    "cache",
    "retention",
    "readers",
    "ai_generation",
    "ai_expiry",
]);
const valid = (t: unknown): t is Ticket => {
    if (!t || typeof t !== "object" || Object.keys(t).length !== 2)
        return false;
    const { job, tick } = t as Ticket;
    return (
        jobs.includes(job) &&
        Number.isSafeInteger(tick) &&
        tick > 0 &&
        tick % 60 === 0
    );
};

export async function due(env: Bindings, tick: number) {
    const result: Job[] = [];
    if (!owner(env)) return result;
    const now = stamp(tick),
        minute = Number(now.slice(14, 16)),
        hhmm = now.slice(11, 16);
    if (env.DISCOVERY_JOBS === "synthetic") {
        result.push("indexnow");
        if (minute === 2) result.push("sitemap");
        if (minute % 5 === 0) result.push("reports");
        if (minute % 5 === 3) result.push("inspect");
    }
    if (hhmm === "00:00") {
        result.push("cache");
        if (env.TEST_RETENTION) result.push("retention");
    }
    if (hhmm === catalog.readCleanup) result.push("readers");
    if (env.ALERT_SINK === "local" && minute % 5 === 0) result.push("monitor");
    if (
        await env.DB.prepare(
            "SELECT 1 FROM staff_calendar WHERE status='scheduled' AND publish_at<=? LIMIT 1",
        )
            .bind(now)
            .first()
    )
        result.push("calendar");
    if (env.AUTOMATION_LAB === "synthetic") {
        const config = await controls(env);
        if (ready(env, config)) {
            if (
                config.review &&
                env.AUTOMATION_LAB_NOTICE_SINCE &&
                env.AUTOMATION_LAB_NOTICE_SINCE <= now
            )
                result.push("ai_review");
            if (config.generate && minute % 15 === 0)
                result.push("ai_generation");
        }
    }
    if (
        dates(now).wall.slice(11, 16) === "00:05" &&
        (await env.DB.prepare(
            "SELECT 1 FROM ai_production_tasks WHERE status IN ('draft','reserved') LIMIT 1",
        ).first())
    )
        result.push("ai_expiry");
    return result;
}

async function execute(env: Bindings, ticket: Ticket, now: number) {
    const job = ticket.job,
        db = env.DB,
        at = stamp(now);
    switch (job) {
        case "cache": {
            await maintenance(env, now);
            const done = await db
                .prepare(
                    "DELETE FROM job_queue WHERE rowid IN (SELECT rowid FROM job_queue WHERE state='done' AND finished<? ORDER BY finished LIMIT 500)",
                )
                .bind(now - 7 * 86400)
                .run();
            return done.meta.changes;
        }
        case "readers":
            await cleanupReads(db, at);
            return 1;
        case "retention":
            return redact(env, at);
        case "monitor": {
            if (env.ALERT_SINK !== "local") return 0;
            const changed = await db
                .prepare(
                    "INSERT OR IGNORE INTO lab_alerts(tick,blocked,dead) SELECT ?, (SELECT count(*) FROM staff_calendar WHERE status='blocked'),(SELECT count(*) FROM job_queue WHERE state='dead')",
                )
                .bind(ticket.tick)
                .run();
            return changed.meta.changes;
        }
        case "calendar": {
            const r = await publishCalendar(env, at);
            if (r.failed) throw Error("calendar");
            return r.published;
        }
        case "ai_generation":
        case "ai_expiry":
        case "ai_review":
            if (job !== "ai_expiry" && env.AUTOMATION_LAB !== "synthetic")
                return 0;
            // Do not backdate production across a day boundary. Expiry is a Baku-local daily job.
            if (
                job !== "ai_expiry" &&
                dates(stamp(ticket.tick)).day !== dates(at).day
            )
                return 0;
            return (
                await automationJobs(env, stamp(ticket.tick), undefined, job)
            )[job];
        default: {
            const result = await runDiscovery(env, job, at, ticket.tick);
            // Adapter cooldown and retry counters are authoritative. Signal errors to
            // the operator without performing the same provider reservation again.
            if (result.retried || result.failed) return -(1 + result.delivered);
            return result.delivered ? result.delivered : null;
        }
    }
}

// The queue is authoritative. Even a replayed, tampered or late notification cannot create new work.
export async function deliver(
    env: Bindings,
    ticket: unknown,
    now: number,
    handler = execute,
) {
    if (
        !owner(env) ||
        !valid(ticket) ||
        !Number.isSafeInteger(now) ||
        ticket.tick > now
    )
        return "ignored";
    const { job, tick } = ticket,
        db = env.DB,
        lease = crypto.randomUUID();
    const claim = await db
        .prepare(
            "UPDATE job_queue SET state='running',lease=?,available=?,attempts=attempts+1 WHERE job=? AND tick=? AND state IN ('waiting','running') AND attempts<3 AND available<=? AND NOT EXISTS(SELECT 1 FROM job_queue WHERE job=? AND state='running' AND tick<>?) AND (state='running' OR NOT EXISTS(SELECT 1 FROM job_queue WHERE job=? AND state='waiting' AND tick<? AND available<=?)) RETURNING job,tick,attempts,lease",
        )
        .bind(
            lease,
            now + (long.has(job) ? 600 : 300),
            job,
            tick,
            now,
            job,
            tick,
            job,
            tick,
            now,
        )
        .first<Claim>();
    if (!claim) return "ignored";
    let work = 0,
        idle = false,
        ok = false;
    try {
        const count = await handler(env, ticket, now);
        idle = count === null;
        work = count ?? 0;
        ok = true;
    } catch {
        /* closed outcome codes only */
    }
    const successful = ok && work >= 0;
    if (ok && !successful) work = -work - 1;
    const state = ok ? "done" : claim.attempts >= 3 ? "dead" : "waiting";
    const [finished] = await db.batch([
        db
            .prepare(
                "UPDATE job_queue SET state=?,available=?,lease=NULL,finished=? WHERE job=? AND tick=? AND state='running' AND lease=? RETURNING tick",
            )
            .bind(
                state,
                now + 60 * 2 ** (claim.attempts - 1),
                state === "waiting" ? null : now,
                job,
                tick,
                lease,
            ),
        db
            .prepare(
                "INSERT INTO job_signals(job,succeeded,failed,failures,work) SELECT ?,?,?,?,? WHERE changes()=1 AND ?=1 ON CONFLICT(job) DO UPDATE SET succeeded=coalesce(excluded.succeeded,job_signals.succeeded),failed=coalesce(excluded.failed,job_signals.failed), failures=CASE WHEN excluded.failed IS NULL THEN 0 ELSE job_signals.failures+1 END,work=excluded.work",
            )
            .bind(
                job,
                successful ? now : null,
                successful ? null : now,
                successful ? 0 : 1,
                work,
                idle ? 0 : 1,
            ),
    ]);
    return finished!.results.length ? state : "ignored";
}

export async function drain(env: Bindings, now: number, limit = 8) {
    if (!owner(env)) return [];
    const db = env.DB;
    await db
        .prepare(
            "UPDATE job_queue SET state='dead',finished=?,lease=NULL WHERE state='running' AND available<=? AND attempts>=3",
        )
        .bind(now, now)
        .run();
    const batch = await db
        .prepare(
            "SELECT q.job,q.tick FROM job_queue q WHERE q.state IN ('waiting','running') AND q.available<=? AND (q.state='running' OR NOT EXISTS(SELECT 1 FROM job_queue busy WHERE busy.job=q.job AND busy.state='running')) ORDER BY q.available,q.tick,q.job LIMIT ?",
        )
        .bind(now, Math.max(1, Math.min(limit, 12)))
        .all<Ticket>();
    const outcomes: string[] = [];
    for (const ticket of batch.results)
        outcomes.push(await deliver(env, ticket, now));
    return outcomes;
}

export async function scheduled(
    event: Pick<ScheduledController, "cron" | "scheduledTime">,
    env: Bindings,
) {
    const [hour, minute] = catalog.readCleanup.split(":").map(Number);
    // Historical loopback-only replay for the earlier isolated cleanup tests.
    if (
        event.cron === minute + " " + hour + " * * *" &&
        env.SCHEDULER_OWNER === undefined &&
        env.LAB === "synthetic" &&
        env.CLOCK &&
        env.TEST_KEY &&
        Number.isSafeInteger(event.scheduledTime)
    ) {
        await maintenance(env, Math.floor(event.scheduledTime / 1000));
        await cleanupReads(env.DB, env.CLOCK);
        return;
    }
    if (!owner(env) || event.cron !== "* * * * *") return;
    if (
        !Number.isSafeInteger(event.scheduledTime) ||
        event.scheduledTime < 60000
    )
        throw Error("Invalid schedule");
    const tick = Math.floor(event.scheduledTime / 60000) * 60,
        db = env.DB;
    const seen = await db
        .prepare("SELECT tick FROM job_clock WHERE singleton=1")
        .first<number>("tick");
    // Heartbeat is a high-water mark, not the authority on individual jobs.
    // Recover short gaps. Ignore old wakeups outside the retained window.
    const window = catalog.operations.heartbeatMinutes * 60;
    if (seen !== null && tick < seen - window) return;
    const first =
        seen !== null && seen < tick
            ? Math.max(seen + 60, tick - window)
            : tick;
    for (let slot = first; slot <= tick; slot += 60) {
        if (
            await db
                .prepare("SELECT 1 FROM job_minutes WHERE tick=?")
                .bind(slot)
                .first()
        )
            continue;
        const tasks = await due(env, slot);
        const writes = tasks.map((job) =>
            db
                .prepare(
                    "INSERT OR IGNORE INTO job_queue(job,tick,available) SELECT ?,?,? WHERE NOT EXISTS(SELECT 1 FROM job_minutes WHERE tick=?)",
                )
                .bind(job, slot, slot, slot),
        );
        writes.push(
            db
                .prepare("INSERT OR IGNORE INTO job_minutes(tick) VALUES(?)")
                .bind(slot),
            db
                .prepare(
                    "INSERT INTO job_clock(singleton,tick) VALUES(1,?) ON CONFLICT(singleton) DO UPDATE SET tick=excluded.tick WHERE tick<excluded.tick",
                )
                .bind(slot),
        );
        if (slot % 3600 === 0) {
            writes.push(
                db
                    .prepare("DELETE FROM job_minutes WHERE tick<?")
                    .bind(slot - 86400),
                db
                    .prepare(
                        "DELETE FROM job_queue WHERE rowid IN (SELECT rowid FROM job_queue WHERE state='done' AND finished<? ORDER BY finished LIMIT 1024)",
                    )
                    .bind(slot - 7 * 86400),
                db
                    .prepare("DELETE FROM lab_alerts WHERE tick<?")
                    .bind(slot - 30 * 86400),
            );
        }
        await db.batch(writes);
    }
    await drain(env, Math.max(seen ?? tick, tick));
}

// Optional Cloudflare Queue messages are wake-ups only. Retry persistence and dead letters remain in D1.
export async function queue(batch: MessageBatch<unknown>, env: Bindings) {
    if (!owner(env)) {
        batch.retryAll();
        return;
    }
    const now = Math.floor(epoch(env.CLOCK!) / 1000);
    for (const msg of batch.messages) {
        try {
            await deliver(env, msg.body, now);
            msg.ack();
        } catch {
            msg.retry();
        }
    }
}
