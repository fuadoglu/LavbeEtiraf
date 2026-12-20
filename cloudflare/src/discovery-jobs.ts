// Offline contracts only. No tokens, request objects, transport or arbitrary URL
// inputs. An opted-in local fixture can supply aggregates and bounded outcomes.
import catalog from "../.generated/catalog.json";
import { languages, type Bindings } from "./data";
import { digest } from "./session";

export type DiscoveryJob =
    "indexnow" | "sitemap" | "reports" | "inspect" | "webmaster";
type Fault = NonNullable<Bindings["DISCOVERY_FAULT"]>;
export type DiscoveryResult = {
    processed: number;
    delivered: number;
    retried: number;
    failed: number;
    skipped: number;
};
type Context = {
    job: DiscoveryJob;
    slot: number | null;
    db: D1Database;
    site: string;
    day: string;
    now: string;
    fault: Fault | null;
    signal: "indexed" | "excluded" | "unknown";
};
const config = catalog.discoveryJobs;
const origin = catalog.staff.growthOrigin;
const codes = languages.map((l) => l.code);
const skipped = (): DiscoveryResult => ({
    processed: 0,
    delivered: 0,
    retried: 0,
    failed: 0,
    skipped: 1,
});
const empty = (): DiscoveryResult => ({ ...skipped(), skipped: 0 });
const epoch = (time: string) => Date.parse(time.replace(" ", "T") + "Z");
const stamp = (millis: number) =>
    new Date(millis).toISOString().slice(0, 19).replace("T", " ");
const shift = (now: string, seconds: number) =>
    stamp(epoch(now) + 1000 * seconds);
const pacific = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
});
function dayFor(time: string) {
    const date = Object.fromEntries(
        pacific
            .formatToParts(epoch(time))
            .map((part) => [part.type, part.value]),
    );
    return [date.year, date.month, date.day].join("-");
}
const valid = (id: string, code: string) =>
    codes.includes(code) &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
        id,
    );
const current =
    "s.status='public' AND s.approved=1 AND s.ever_public=1 AND s.deleted_at IS NULL AND s.published_at<=? AND coalesce(s.public_updated_at,s.published_at)<=? " +
    "AND (s.public_revision IS NULL OR EXISTS (SELECT 1 FROM write_revisions r WHERE r.story=s.id AND r.revision=s.public_revision AND r.status='approved'))";
const temporary = (fault: Fault | null) =>
    fault === "timeout" || fault === "quota";
function result(count: number, fault: Fault | null) {
    if (!count) return skipped();
    return {
        ...empty(),
        processed: count,
        ...(!fault
            ? { delivered: count }
            : temporary(fault)
              ? { retried: count }
              : { failed: count }),
    };
}

export async function runDiscovery(
    env: Bindings,
    job: DiscoveryJob,
    now: string,
    slot?: number,
): Promise<DiscoveryResult> {
    if (
        env.LAB !== "synthetic" ||
        env.DISCOVERY_JOBS !== "synthetic" ||
        env.SCHEDULER_OWNER === "legacy" ||
        !/^https:\/\/[a-z0-9.-]+\.invalid$/.test(origin) ||
        !Number.isFinite(epoch(now)) ||
        stamp(epoch(now)) !== now ||
        (slot !== undefined &&
            (!Number.isSafeInteger(slot) ||
                slot <= 0 ||
                slot % 60 !== 0 ||
                slot > epoch(now) / 1000))
    )
        return skipped();
    const fault = env.DISCOVERY_FAULT ?? null,
        signal = env.DISCOVERY_PASS ?? "unknown";
    if (
        (fault &&
            !["timeout", "quota", "denied", "redirect", "invalid"].includes(
                fault,
            )) ||
        !["indexed", "excluded", "unknown"].includes(signal)
    )
        return skipped();
    const ctx: Context = {
        db: env.DB,
        job,
        slot: slot ?? null,
        site: await digest(origin),
        day: dayFor(now),
        now,
        fault,
        signal,
    };
    if (ctx.slot !== null) {
        const replay = await receipt(ctx);
        if (replay) return replay;
    }
    switch (job) {
        case "sitemap":
            return submit(ctx);
        case "reports":
            return report(ctx);
        case "indexnow":
            return indexNow(ctx);
        case "inspect":
            return inspect(ctx);
        case "webmaster":
            return webmaster(ctx);
        default:
            return skipped();
    }
}

const counters = "processed,delivered,retried,failed,skipped";
function receipt({ db, site, job, slot }: Context) {
    return db
        .prepare(
            "SELECT " +
                counters +
                " FROM discovery_tickets WHERE site_key=? AND job=? AND slot=? AND settled=1",
        )
        .bind(site, job, slot)
        .first<DiscoveryResult>();
}

// A scheduler lease can expire after this batch commits but before the queue
// records its result. Persist the exact outcome, including failures and idle
// tickets, atomically with the changes that spend quota or advance a cursor.
async function commit(
    ctx: Context,
    statements: D1PreparedStatement[] = [],
    units = 1,
): Promise<DiscoveryResult> {
    const { db, site, job, slot, fault } = ctx;
    if (slot === null) {
        if (!statements.length) return skipped();
        const saved = await db.batch<{ state: string }>(statements);
        if (job === "inspect")
            return result(
                saved.reduce((n, s) => n + s.results.length, 0),
                fault,
            );
        if (job !== "indexnow")
            return result(saved[0]!.results.length * units, fault);
        const out = empty();
        for (const row of saved[0]!.results) {
            out.processed++;
            if (row.state === "delivered") out.delivered++;
            else if (row.state === "retry") out.retried++;
            else out.failed++;
        }
        out.skipped = units - out.processed;
        return out;
    }
    const commands = [
        db
            .prepare(
                "INSERT INTO discovery_tickets(site_key,job,slot) VALUES(?,?,?)",
            )
            .bind(site, job, slot),
        ...statements,
    ];
    // Per-row triggers count accepted inspections and mixed IndexNow outcomes.
    // Other jobs have a single cursor claim. Preserve its changes() guard for
    // any subsequent report insert, even when the claim lost a race.
    if (statements.length && job !== "inspect" && job !== "indexnow") {
        const out = result(units, fault);
        commands.splice(
            2,
            0,
            db
                .prepare(
                    "UPDATE discovery_tickets SET processed=?,delivered=?,retried=?,failed=? WHERE site_key=? AND job=? AND slot=? AND settled=0 AND changes()=1",
                )
                .bind(
                    out.processed,
                    out.delivered,
                    out.retried,
                    out.failed,
                    site,
                    job,
                    slot,
                ),
        );
    }
    commands.push(
        db
            .prepare(
                "UPDATE discovery_tickets SET settled=1,skipped=max(0,?-processed) WHERE site_key=? AND job=? AND slot=? AND settled=0 RETURNING " +
                    counters,
            )
            .bind(job === "indexnow" ? units : 1, site, job, slot),
    );
    try {
        const saved = await db.batch<DiscoveryResult>(commands);
        return saved.at(-1)!.results[0]!;
    } catch (error) {
        // The primary key aborts the entire losing batch. A failed transaction
        // with no committed receipt must still surface to the retry scheduler.
        const replay = await receipt(ctx);
        if (replay) return replay;
        throw error;
    }
}

type Delivery = {
    id: string;
    attempts: number;
    public_id: string;
    locale: string;
    target_locale: string;
    lock_version: string;
};
async function indexNow(ctx: Context) {
    const { db, site, now, day, fault } = ctx;
    const cap = Math.max(1, Math.min(config.batchSize, 500));
    // Recover legacy events only when the lock version still proves their
    // identity. Never bind an old notification to a replacement revision.
    const ready =
        "(d.site_key IS NULL OR d.site_key=?) AND d.state IN ('pending','retry')" +
        " AND (d.next_attempt_at IS NULL OR d.next_attempt_at<=?)" +
        " AND NOT EXISTS(SELECT 1 FROM discovery_tasks t WHERE t.task='indexnow' AND t.site_key=? AND t.next_attempt_at>?)" +
        " AND (d.event_type NOT IN ('publish','update_continuation') OR NOT EXISTS(SELECT 1 FROM discovery_outbox prior" +
        " WHERE prior.story=d.story AND prior.state='delivered' AND prior.site_key=? AND prior.last_attempt_at>?))";
    const throttle = [
        site,
        now,
        site,
        now,
        site,
        shift(now, -config.updateSeconds),
    ];
    const [, candidates] = await db.batch<Delivery>([
        db
            .prepare(
                "INSERT OR IGNORE INTO discovery_outbox(story,locale,kind,lock_version,visibility_version,public_revision_id,event_type)" +
                    " SELECT e.* FROM discovery_current_effects e WHERE NOT EXISTS(SELECT 1 FROM discovery_outbox d WHERE d.story=e.story AND d.kind=e.kind AND d.lock_version=e.lock_version) LIMIT ?",
            )
            .bind(cap),
        db
            .prepare(
                "SELECT CAST(d.id AS TEXT) id,d.attempts,s.public_id,s.locale,d.locale target_locale,CAST(s.version AS TEXT) lock_version" +
                    " FROM discovery_outbox d JOIN stories s ON s.id=d.story JOIN effects e ON e.story=s.id AND e.kind=d.kind AND e.event_key=s.public_id||':'||d.lock_version AND e.delivered=0" +
                    " WHERE " +
                    ready +
                    " AND ((" +
                    current +
                    ") OR (s.ever_public=1 AND s.status IN ('hidden','withdrawn','deleted') AND d.event_type IN ('hide','withdraw','terminal_delete')))" +
                    " ORDER BY CASE WHEN d.event_type IN ('hide','withdraw','terminal_delete') THEN 0 ELSE 1 END,d.id LIMIT ?",
            )
            .bind(...throttle, now, now, cap),
    ]);
    if (!candidates?.results.length) return commit(ctx);
    const code = fault
        ? (
              {
                  timeout: null,
                  quota: 429,
                  redirect: 302,
                  denied: 403,
                  invalid: 422,
              } as const
          )[fault]
        : 202;
    let delay = 0;
    const changes = candidates.results.map((row) => {
        const bad =
            row.target_locale !== row.locale ||
            !valid(row.public_id, row.locale);
        const retry =
            !bad && temporary(fault) && row.attempts + 1 < config.maxAttempts;
        const wait = Math.min(
            config.retryMax,
            config.retryInitial *
                2 ** Math.min(config.retryExponent, row.attempts),
        );
        if (!bad && fault === "quota") delay = Math.max(delay, wait);
        return {
            id: row.id,
            attempts: row.attempts,
            lock: row.lock_version,
            code: bad ? null : code,
            status: !bad && !fault ? "delivered" : retry ? "retry" : "failed",
            retry: retry ? shift(now, wait) : null,
        };
    });
    const issue =
        fault ??
        (changes.some((row) => row.status === "failed") ? "invalid" : null);
    // One bounded atomic update fences concurrent consumers and publication
    // changes. The receipt trigger runs in the same transaction as the result.
    const claim = db
        .prepare(
            "WITH selected AS (SELECT json_extract(value,'$.id') id,json_extract(value,'$.attempts') tries," +
                " json_extract(value,'$.lock') expected,json_extract(value,'$.code') code,json_extract(value,'$.status') outcome,json_extract(value,'$.retry') retry FROM json_each(?))" +
                " UPDATE discovery_outbox AS d SET state=x.outcome,attempts=d.attempts+1,site_key=?,created_at=coalesce(d.created_at,?)," +
                " last_attempt_at=?,next_attempt_at=x.retry,response_code=x.code FROM selected x WHERE d.id=x.id AND d.attempts=x.tries" +
                " AND " +
                ready +
                " AND EXISTS (SELECT 1 FROM stories s JOIN effects e ON e.story=s.id AND e.kind=d.kind AND e.event_key=s.public_id||':'||d.lock_version" +
                " WHERE s.id=d.story AND s.version=x.expected AND e.delivered=0 AND ((" +
                current +
                ") OR (s.ever_public=1 AND s.status IN ('hidden','withdrawn','deleted') AND d.event_type IN ('hide','withdraw','terminal_delete')))) RETURNING state",
        )
        .bind(JSON.stringify(changes), site, now, now, ...throttle, now, now);
    return commit(
        ctx,
        [
            claim,
            db
                .prepare(
                    "INSERT INTO discovery_tasks(site_key,task,work_day,attempted_at,completed_at,attempts,last_issue,next_attempt_at)" +
                        " SELECT ?,'indexnow',?,?,?,1,?,? WHERE changes()>0 ON CONFLICT(site_key,task) DO UPDATE SET work_day=excluded.work_day," +
                        " attempted_at=excluded.attempted_at,attempts=discovery_tasks.attempts+1,completed_at=coalesce(excluded.completed_at,discovery_tasks.completed_at)," +
                        " last_issue=excluded.last_issue,next_attempt_at=excluded.next_attempt_at",
                )
                .bind(
                    site,
                    day,
                    now,
                    issue ? null : now,
                    issue,
                    delay ? shift(now, delay) : null,
                ),
        ],
        changes.length,
    );
}

async function submit(ctx: Context) {
    const { db, site, day, now, fault } = ctx;
    // One synthetic registration per exact property. Idle checks never move
    // the time of the last successful submission.
    if (!catalog.discovery.robots.includes("{origin}/sitemap.xml"))
        return commit(ctx);
    const targetHash = await digest(origin + "/sitemap.xml");
    const statement = db
        .prepare(
            "INSERT INTO discovery_tasks(site_key,task,work_day,attempted_at,completed_at,attempts,last_issue,batch_key)" +
                " VALUES(?,'sitemap',?,?,?,1,?,?) ON CONFLICT(site_key,task) DO UPDATE SET attempted_at=excluded.attempted_at,work_day=excluded.work_day," +
                " attempts=discovery_tasks.attempts+1,completed_at=excluded.completed_at,last_issue=excluded.last_issue" +
                " WHERE discovery_tasks.completed_at IS NULL AND discovery_tasks.attempted_at<excluded.attempted_at RETURNING 1",
        )
        .bind(site, day, now, fault ? null : now, fault, targetHash);
    return commit(ctx, [statement]);
}

async function report(ctx: Context) {
    const { db, site, day, now, fault } = ctx;
    const period = day.slice(0, 7);
    const periods = [period];
    if (Number(day.slice(8)) <= 7)
        periods.push(shift(period + "-01 00:00:00", -1).slice(0, 7));
    const queue = periods.flatMap((month, i) =>
        codes.map((locale) => ({
            month,
            locale,
            task: "report:" + (i ? "previous" : "current") + ":" + locale,
        })),
    );
    const work = await db
        .prepare(
            "SELECT json_extract(j.value,'$.month') period,json_extract(j.value,'$.locale') locale,json_extract(j.value,'$.task') task" +
                " FROM json_each(?) j LEFT JOIN discovery_tasks t ON t.site_key=? AND t.work_day=? AND t.task=json_extract(j.value,'$.task')" +
                " WHERE t.completed_at IS NULL AND (t.attempted_at IS NULL OR t.attempted_at<=?) ORDER BY j.key LIMIT 1",
        )
        .bind(JSON.stringify(queue), site, day, shift(now, -3600))
        .first<{ period: string; locale: string; task: string }>();
    if (!work) return commit(ctx);
    const claim = db
        .prepare(
            "INSERT INTO discovery_tasks(site_key,task,work_day,attempted_at,completed_at,attempts,last_issue) VALUES(?,?,?,?,?,1,?)" +
                " ON CONFLICT(site_key,task) DO UPDATE SET work_day=excluded.work_day,attempted_at=excluded.attempted_at,completed_at=excluded.completed_at," +
                " attempts=CASE WHEN discovery_tasks.work_day=excluded.work_day THEN discovery_tasks.attempts+1 ELSE 1 END,last_issue=excluded.last_issue" +
                " WHERE discovery_tasks.work_day<excluded.work_day OR (discovery_tasks.work_day=excluded.work_day AND discovery_tasks.completed_at IS NULL AND discovery_tasks.attempted_at<=?) RETURNING 1",
        )
        .bind(
            site,
            work.task,
            day,
            now,
            fault ? null : now,
            fault,
            shift(now, -3600),
        );
    const statements = [claim];
    if (!fault)
        statements.push(
            db
                .prepare(
                    "INSERT INTO growth_performance(site_key,period,locale,country,clicks,impressions,position,limited,incomplete,delayed,updated_at)" +
                        " SELECT site_key,period,locale,country,clicks,impressions,position,limited,incomplete,0,? FROM discovery_report_samples" +
                        " WHERE site_key=? AND locale=? AND period BETWEEN ? AND ? AND period<=? AND changes()=1" +
                        " ON CONFLICT(site_key,period,locale,country) DO UPDATE SET clicks=excluded.clicks,impressions=excluded.impressions,position=excluded.position," +
                        " limited=excluded.limited,incomplete=excluded.incomplete,delayed=excluded.delayed,updated_at=excluded.updated_at" +
                        " WHERE growth_performance.updated_at<=excluded.updated_at",
                )
                .bind(
                    now,
                    site,
                    work.locale,
                    work.period + "-01",
                    work.period + "-31",
                    day,
                ),
        );
    return commit(ctx, statements);
}

type Candidate = {
    id: string;
    locale: string;
    public_id: string;
    version: string;
    revision: string;
    window_hours: number | null;
};
const identity =
    " CAST(s.id AS TEXT) id,s.locale,s.public_id,CAST(s.visibility_version AS TEXT) version,CAST(coalesce(s.public_revision,0) AS TEXT) revision";
const fence =
    "s.id=? AND s.locale=? AND s.public_id=? AND s.visibility_version=? AND CAST(coalesce(s.public_revision,0) AS TEXT)=? AND ";
const target = (r: Candidate) => [
    r.id,
    r.locale,
    r.public_id,
    r.version,
    r.revision,
];
async function inspect(ctx: Context) {
    const { db, site, day, now, fault, signal } = ctx;
    const hours = [
        ...new Set(
            config.hours.filter(
                (h) => Number.isInteger(h) && h >= 1 && h <= 8760,
            ),
        ),
    ].sort((a, b) => a - b);
    const limit = Math.max(0, Math.min(config.inspectionLimit, 2000));
    if (!hours.length || !limit) return commit(ctx);
    const share = Math.floor((limit * 9) / (10 * hours.length)),
        batch = Math.ceil(limit / 288);
    // Keep two full Pacific days for quota replay and DST changes. Verified
    // observations remain in growth_inspections independently of reservations.
    await db
        .prepare(
            "DELETE FROM discovery_attempts WHERE rowid IN (SELECT rowid FROM discovery_attempts" +
                " WHERE site_key=? AND work_day<date(?,'-2 days') AND (next_attempt_at IS NULL OR next_attempt_at<=?)" +
                " ORDER BY work_day,window_hours LIMIT ?)",
        )
        .bind(site, day, now, Math.max(1, Math.min(config.batchSize, 500)))
        .run();
    const used = await db
        .prepare(
            "SELECT window_hours,count(*) n,max(issue='quota') quota FROM discovery_attempts WHERE site_key=? AND work_day=? GROUP BY window_hours",
        )
        .bind(site, day)
        .all<{
            window_hours: number | null;
            n: number;
            quota: number | null;
        }>();
    const left = limit - used.results.reduce((n, row) => n + row.n, 0);
    if (left <= 0 || used.results.some((row) => row.quota)) return commit(ctx);
    const dayNumber =
        Math.floor(
            (epoch(day + " 00:00:00") -
                epoch(day.slice(0, 4) + "-01-01 00:00:00")) /
                86400000,
        ) + 1;
    const windows = hours
        .map((h) => {
            const n =
                used.results.find((row) => row.window_hours === h)?.n ?? 0;
            return {
                h,
                n,
                turn: (dayNumber + n) % codes.length,
                opening: h - Math.max(1, Math.min(h, config.grace)),
            };
        })
        .filter((w) => w.n < share);
    const reserved = windows.reduce((n, w) => n + share - w.n, 0);
    const spare = Math.min(batch, Math.max(0, left - reserved));
    const scope =
        "WITH candidates AS (SELECT " +
        identity +
        ",coalesce(s.public_updated_at,s.published_at) start," +
        " (SELECT max(i.checked_at) FROM growth_inspections i WHERE i.site_key=? AND i.story=s.id AND i.visibility_version=s.visibility_version" +
        " AND i.public_revision_id=coalesce(s.public_revision,0)) previous," +
        " EXISTS(SELECT 1 FROM growth_inspections i WHERE i.site_key=? AND i.story=s.id AND i.visibility_version=s.visibility_version" +
        " AND i.public_revision_id=coalesce(s.public_revision,0) AND i.signal='indexed') passed,langs.key pos" +
        " FROM stories s JOIN json_each(?) langs ON langs.value=s.locale WHERE " +
        current +
        " AND NOT EXISTS(SELECT 1 FROM discovery_attempts d WHERE d.site_key=? AND d.story=s.id AND d.next_attempt_at>?)) ";
    const args = [site, site, JSON.stringify(codes), now, now, site, now];
    // Allocate one URL per open observation window before spending the
    // unreserved remainder. Rotate locales within each window per Pacific day.
    const [samples, others] = await db.batch<Candidate>([
        db
            .prepare(
                scope +
                    ", windows AS (SELECT json_extract(value,'$.h') h,json_extract(value,'$.turn') turn,json_extract(value,'$.n') used,json_extract(value,'$.opening') opening FROM json_each(?))," +
                    " eligible AS (SELECT c.id,c.locale,c.public_id,c.version,c.revision,w.h window_hours,w.used,row_number() OVER(" +
                    " PARTITION BY w.h ORDER BY (c.pos-w.turn+?)%?,c.start,CAST(c.id AS INTEGER)) rank FROM candidates c JOIN windows w" +
                    " ON c.start BETWEEN datetime(?,'-'||w.h||' hours') AND datetime(?,'-'||w.opening||' hours')" +
                    " WHERE c.passed=0 AND (c.previous IS NULL OR c.previous<datetime(c.start,'+'||w.opening||' hours')))" +
                    " SELECT * FROM eligible WHERE rank=1 ORDER BY used,window_hours LIMIT ?",
            )
            .bind(
                ...args,
                JSON.stringify(windows),
                codes.length,
                codes.length,
                now,
                now,
                batch,
            ),
        db
            .prepare(
                scope +
                    "SELECT id,locale,public_id,version,revision,NULL window_hours FROM candidates" +
                    " WHERE previous IS NULL OR previous<? ORDER BY previous,CAST(id AS INTEGER) LIMIT ?",
            )
            .bind(
                ...args,
                shift(now, -catalog.staff.inspectionDays * 86400),
                spare ? spare + batch : 0,
            ),
    ]);
    const selection = new Map<string, Candidate>();
    for (const row of samples!.results)
        if (valid(row.public_id, row.locale) && !selection.has(row.id))
            selection.set(row.id, row);
    let available = spare;
    for (const row of others!.results)
        if (
            available &&
            valid(row.public_id, row.locale) &&
            !selection.has(row.id)
        ) {
            selection.set(row.id, row);
            available--;
        }
    const items = [...selection.values()].slice(
        0,
        Math.min(left, fault ? 1 : batch),
    );
    if (!items.length) return commit(ctx);
    // Recheck quota, deferral, publication and the window inside the D1
    // transaction. Network failures consume the same budget as successes.
    const statements = items.map((row) => {
        const window = windows.find((w) => w.h === row.window_hours);
        const recheck = window
            ? " AND (SELECT count(*) FROM discovery_attempts WHERE site_key=? AND work_day=? AND window_hours=?)<?" +
              " AND NOT EXISTS(SELECT 1 FROM growth_inspections i WHERE i.site_key=? AND i.story=s.id AND i.visibility_version=s.visibility_version" +
              " AND i.public_revision_id=coalesce(s.public_revision,0) AND (i.signal='indexed' OR i.checked_at>=datetime(coalesce(s.public_updated_at,s.published_at),'+'||?||' hours')))"
            : " AND (SELECT count(*) FROM discovery_attempts WHERE site_key=? AND work_day=? AND window_hours IS NULL)<?" +
              " AND NOT EXISTS(SELECT 1 FROM growth_inspections i WHERE i.site_key=? AND i.story=s.id AND i.visibility_version=s.visibility_version" +
              " AND i.public_revision_id=coalesce(s.public_revision,0) AND i.checked_at>=?)";
        const bounds = window
            ? [site, day, window.h, share, site, window.opening]
            : [
                  site,
                  day,
                  limit - share * hours.length,
                  site,
                  shift(now, -catalog.staff.inspectionDays * 86400),
              ];
        return db
            .prepare(
                "INSERT INTO discovery_attempts(site_key,story,visibility_version,public_revision_id,work_day,window_hours,attempted_at,next_attempt_at,issue,signal)" +
                    " SELECT ?,s.id,s.visibility_version,coalesce(s.public_revision,0),?,?,?,?,?,? FROM stories s WHERE " +
                    fence +
                    current +
                    " AND (SELECT count(*) FROM discovery_attempts WHERE site_key=? AND work_day=?)<?" +
                    " AND NOT EXISTS(SELECT 1 FROM discovery_attempts WHERE site_key=? AND work_day=? AND issue='quota')" +
                    " AND NOT EXISTS(SELECT 1 FROM discovery_attempts WHERE site_key=? AND story=s.id AND next_attempt_at>?)" +
                    recheck +
                    " ON CONFLICT DO NOTHING RETURNING 1",
            )
            .bind(
                site,
                day,
                row.window_hours,
                now,
                fault ? shift(now, 3600) : null,
                fault,
                fault ? null : signal,
                ...target(row),
                now,
                now,
                site,
                day,
                limit,
                site,
                day,
                site,
                now,
                ...bounds,
            );
    });
    return commit(ctx, statements);
}

async function webmaster(ctx: Context) {
    const { db, site, now, day, fault, signal } = ctx;
    // Only this explicit command consumes synthetic webmaster samples.
    // A Bing crawl never claims indexing. Missing Yandex samples imply nothing.
    const cap = Math.max(1, Math.min(100, config.webmasterLimit));
    const task =
        (await db
            .prepare(
                "SELECT CAST(cursor AS TEXT) cursor FROM discovery_tasks WHERE site_key=? AND task='webmaster'",
            )
            .bind(site)
            .first<string>("cursor")) ?? "0";
    const rows = await db
        .prepare(
            "SELECT " +
                identity +
                " FROM stories s WHERE s.id>? AND " +
                current +
                " ORDER BY s.id LIMIT ?",
        )
        .bind(task, now, now, cap)
        .all<Candidate>();
    const validRows = rows.results.filter((row) =>
        valid(row.public_id, row.locale),
    );
    if (!rows.results.length && task === "0") return commit(ctx);
    const next = fault ? task : (rows.results.at(-1)?.id ?? "0");
    const nonce = crypto.randomUUID();
    const claim = db
        .prepare(
            "INSERT INTO discovery_tasks(site_key,task,work_day,attempted_at,completed_at,attempts,last_issue,cursor,batch_key)" +
                " VALUES(?,'webmaster',?,?,?,1,?,?,?) ON CONFLICT(site_key,task) DO UPDATE SET work_day=excluded.work_day," +
                " attempted_at=excluded.attempted_at,completed_at=coalesce(excluded.completed_at,discovery_tasks.completed_at)," +
                " attempts=discovery_tasks.attempts+1,last_issue=excluded.last_issue,cursor=excluded.cursor,batch_key=excluded.batch_key" +
                " WHERE discovery_tasks.cursor=? AND discovery_tasks.attempted_at<excluded.attempted_at RETURNING 1",
        )
        .bind(site, day, now, fault ? null : now, fault, next, nonce, task);
    const commands = [claim];
    if (!fault && signal !== "unknown" && validRows.length) {
        commands.push(
            db
                .prepare(
                    "WITH candidates AS (SELECT json_extract(value,'$.id') id,json_extract(value,'$.version') version," +
                        " json_extract(value,'$.revision') revision,json_extract(value,'$.public_id') public_id,json_extract(value,'$.locale') locale FROM json_each(?))" +
                        " INSERT INTO growth_observations(site_key,story,visibility_version,public_revision_id,engine,source,signal,observed_at,created_at)" +
                        " SELECT ?,s.id,s.visibility_version,coalesce(s.public_revision,0),a.engine,'api',a.signal,?,? FROM stories s JOIN candidates c ON c.id=s.id" +
                        " AND c.public_id=s.public_id AND c.locale=s.locale AND c.version=s.visibility_version AND c.revision=CAST(coalesce(s.public_revision,0) AS TEXT)" +
                        " CROSS JOIN (SELECT 'bing' engine,'crawled' signal UNION ALL SELECT 'yandex',?) a WHERE " +
                        current +
                        " AND EXISTS (SELECT 1 FROM discovery_tasks WHERE site_key=? AND task='webmaster' AND batch_key=?) ON CONFLICT DO NOTHING",
                )
                .bind(
                    JSON.stringify(validRows),
                    site,
                    now,
                    now,
                    signal,
                    now,
                    now,
                    site,
                    nonce,
                ),
        );
    }
    return commit(ctx, commands, validRows.length);
}
