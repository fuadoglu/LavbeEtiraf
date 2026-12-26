import catalog from "../.generated/catalog.json";
import { languages, visibleAs, type Bindings } from "./data";
import { uuid } from "./detail-data";
import { digest } from "./session";
import { epoch, sqlTime } from "./staff-calendar";
import { productionOrigin, publicRequest } from "./workspace-runtime";

const policy = catalog.discoveryJobs;
const endpoint = "https://api.indexnow.org/indexnow";
const host = new URL(productionOrigin).hostname;
const segments = new Map(languages.map((l) => [l.code, l.segment]));
const leaseSeconds = 120;
const timeoutMs = 8000;
// Normal events are enqueued transactionally by discovery_enqueued. The
// reconciliation pass exists only for old / missing receipts. Offset it
// from minute zero, reserved for production maintenance.
const reconciliationMinutes = 15;
type Entry = {
    id: string;
    public_id: string;
    attempts: number;
    streak: number;
    locale: string;
    event_locale: string;
    version: string;
};

export function usableIndexNowKey(token?: string): token is string {
    return (
        !!token &&
        token !== catalog.discovery.sampleKey &&
        /^[A-Za-z0-9-]{8,128}$/.test(token)
    );
}

const removals = "('hide','withdraw','terminal_delete')";
const source =
    " FROM discovery_outbox d JOIN stories s ON s.id=d.story " +
    " JOIN effects e ON e.story=s.id AND e.kind=d.kind AND e.event_key=s.public_id||':'||d.lock_version AND e.delivered=0 ";
const visible =
    "s.ever_public=1 AND ((d.event_type NOT IN " +
    removals +
    " AND " +
    visibleAs("s") +
    " AND coalesce(s.public_updated_at,s.published_at)<=?) OR " +
    "(d.event_type IN " +
    removals +
    " AND s.status IN ('hidden','withdrawn','deleted')))";
const ready =
    "d.state IN ('pending','retry') AND (d.next_attempt_at IS NULL OR d.next_attempt_at<=?) " +
    "AND (d.site_key IS NULL OR d.site_key=?) AND " +
    visible +
    " AND (d.event_type NOT IN ('publish','update_continuation') OR NOT EXISTS(" +
    "SELECT 1 FROM discovery_outbox prior WHERE prior.story=d.story AND prior.state='delivered' AND prior.last_attempt_at>?))";
const owner =
    "EXISTS (SELECT 1 FROM discovery_tasks WHERE site_key=? AND task='indexnow' AND batch_key=?)";

function waitSeconds(attempts: number) {
    return Math.min(
        policy.retryMax,
        policy.retryInitial * 2 ** Math.min(policy.retryExponent, attempts),
    );
}

async function post(token: string, urls: string[], now: number) {
    // One fixed HTTPS receiver. Never forward request headers, metadata,
    // content or application credentials. Redirects are permanent failures.
    try {
        const response = await fetch(endpoint, {
            method: "POST",
            redirect: "manual",
            signal: AbortSignal.timeout(timeoutMs),
            headers: {
                "Content-Type": "application/json; charset=utf-8",
                Accept: "application/json",
            },
            body: JSON.stringify({ host, key: token, urlList: urls }),
        });
        const received = Date.now();
        const code = response.status;
        const value = response.headers.get("Retry-After")?.trim();
        void response.body?.cancel().catch(() => {});
        // D1 deadlines are relative to the scheduled minute. Only the
        // local 429 floor needs this offset. Retry-After is already absolute.
        const lag =
            code === 429 ? Math.max(0, Math.ceil((received - now) / 1000)) : 0;
        let pause = 0;
        if ((code === 429 || code === 503) && value) {
            const deadline = /^\d+$/.test(value)
                ? received + Number(value) * 1000
                : Date.parse(value);
            // The local exponential cap does not shorten a provider deadline.
            if (deadline > now && deadline < Date.UTC(9999, 11, 31))
                pause = Math.ceil((deadline - now) / 1000);
        }
        return { code, pause, lag };
    } catch {
        return { code: null, pause: 0, lag: 0 };
    }
}

// The writable, sealed production schedule is the sole caller. The token is
// intentionally absent from the application's HTTP bindings.
export async function sendIndexNow(env: Bindings, token?: string) {
    if (
        !publicRequest(env, productionOrigin) ||
        !env.CLOCK ||
        !usableIndexNowKey(token)
    )
        return;
    const now = env.CLOCK,
        stamp = epoch(now);
    if (!Number.isFinite(stamp)) return;
    const db = env.DB,
        site = await digest(productionOrigin),
        claim = crypto.randomUUID();
    const at = (seconds: number) => sqlTime(stamp + seconds * 1000);
    const filters = [now, site, now, now, at(-policy.updateSeconds)];
    const cap = Math.min(policy.batchSize, 500);

    // One atomic per-origin lease, acquired only for eligible work. Attempt
    // fields on events must change only during settlement (D1 triggers).
    const jobs: D1PreparedStatement[] = [];
    if (Math.floor(stamp / 60000) % reconciliationMinutes === 1) {
        jobs.push(
            db
                .prepare(
                    "INSERT OR IGNORE INTO discovery_outbox(story,locale,kind,lock_version,visibility_version,public_revision_id,event_type) " +
                        "SELECT e.* FROM discovery_current_effects e WHERE NOT EXISTS (SELECT 1 FROM discovery_outbox d WHERE d.story=e.story AND d.kind=e.kind AND d.lock_version=e.lock_version) LIMIT ?",
                )
                .bind(cap),
        );
    }
    jobs.push(
        db
            .prepare(
                "INSERT INTO discovery_tasks(site_key,task,work_day,attempted_at,attempts,batch_key,next_attempt_at) " +
                    "SELECT ?,'indexnow',?,?,1,?,? WHERE NOT EXISTS(" +
                    "SELECT 1 FROM discovery_tasks WHERE site_key=? AND task='indexnow' AND (attempted_at>=? OR next_attempt_at>?)) " +
                    "AND EXISTS(SELECT 1" +
                    source +
                    " WHERE " +
                    ready +
                    ") " +
                    "ON CONFLICT(site_key,task) DO UPDATE SET work_day=excluded.work_day,attempted_at=excluded.attempted_at,attempts=discovery_tasks.attempts+1,batch_key=excluded.batch_key,next_attempt_at=excluded.next_attempt_at " +
                    "WHERE discovery_tasks.attempted_at<excluded.attempted_at AND (discovery_tasks.next_attempt_at IS NULL OR discovery_tasks.next_attempt_at<=excluded.attempted_at)",
            )
            .bind(
                site,
                now.slice(0, 10),
                now,
                claim,
                at(leaseSeconds),
                site,
                now,
                now,
                ...filters,
            ),
        db
            .prepare(
                // The indexnow task owns its cursor. Existing quota receipts
                // predate this counter and count as one previous rejection.
                "SELECT CAST(d.id AS TEXT) id,s.public_id,d.attempts,s.locale,d.locale event_locale,CAST(s.version AS TEXT) version," +
                    "max(t.cursor,t.last_issue IS 'quota') streak" +
                    source +
                    " JOIN discovery_tasks t ON t.site_key=? AND t.task='indexnow' AND t.batch_key=? WHERE " +
                    ready +
                    " ORDER BY CASE WHEN d.event_type IN " +
                    removals +
                    " THEN 0 ELSE 1 END,d.id LIMIT ?",
            )
            .bind(site, claim, ...filters, cap),
    );
    const selected = (await db.batch<Entry>(jobs)).at(-1);
    if (!selected?.results.length) return;
    const streak = selected.results[0]!.streak;
    let entries = selected.results.map((row) => {
        const segment = segments.get(row.locale);
        const url =
            segment &&
            row.locale === row.event_locale &&
            uuid.test(row.public_id)
                ? productionOrigin +
                  "/" +
                  segment +
                  "/confession/" +
                  row.public_id
                : "";
        return { row, url };
    });
    const urls = [...new Set(entries.map((item) => item.url).filter(Boolean))];
    // Use the next regular slot for one eligible URL, including its duplicate
    // events. Unsent URLs must not spend attempts or acquire receipts.
    const probing = streak >= 2;
    if (probing && urls.length > 1) {
        urls.length = 1;
        entries = entries.filter(({ url }) => !url || url === urls[0]);
    }
    const { code, pause, lag } = urls.length
        ? await post(token, urls, stamp)
        : { code: null, pause: 0, lag: 0 };
    const ok = code === 200 || code === 202;
    const temporary =
        code === null || code === 408 || code === 429 || code >= 500;
    // Only an accepted probe can restore normal batches. Keep reporting
    // the latest failure separately, even if no URL could be submitted.
    const nextStreak =
        code === 429
            ? Math.min(streak + 1, 6)
            : !ok && (probing || !urls.length)
              ? streak
              : 0;
    const hostWait = code === 429 ? 3600 * Math.min(24, 2 ** streak) : 0;
    let delay = Math.max(pause, lag + hostWait);
    const changes = entries.map(({ row, url }) => {
        const retry =
            !!url && temporary && row.attempts + 1 < policy.maxAttempts;
        // An older row can require a longer pause than the host streak.
        const rowWait =
            code === 429
                ? Math.min(
                      policy.retryMax,
                      3600 * 2 ** Math.min(row.attempts, 3),
                  )
                : 0;
        const wait = Math.max(
            pause,
            lag + Math.max(waitSeconds(row.attempts), rowWait, hostWait),
        );
        if (url && code === 429) delay = Math.max(delay, wait);
        return {
            id: row.id,
            version: row.version,
            attempts: row.attempts,
            code: url ? code : null,
            outcome: url && ok ? "delivered" : retry ? "retry" : "failed",
            retry: retry ? at(wait) : null,
        };
    });
    const issue = !urls.length
        ? "invalid"
        : ok
          ? null
          : code === 429
            ? "quota"
            : temporary
              ? "timeout"
              : code >= 300 && code < 400
                ? "redirect"
                : code === 403
                  ? "denied"
                  : "invalid";
    // Only the original lease can finalize its own events. Visibility, story
    // version, suppression and existing receipts are checked again after I/O.
    await db.batch([
        db
            .prepare(
                "WITH chosen AS (SELECT json_extract(value,'$.id') id,json_extract(value,'$.version') version,json_extract(value,'$.attempts') tries,json_extract(value,'$.code') code,json_extract(value,'$.outcome') outcome,json_extract(value,'$.retry') retry FROM json_each(?)) " +
                    "UPDATE discovery_outbox AS d SET state=x.outcome,attempts=d.attempts+1,site_key=?,created_at=coalesce(d.created_at,?),last_attempt_at=?,next_attempt_at=x.retry,response_code=x.code " +
                    "FROM chosen x WHERE d.id=x.id AND d.attempts=x.tries AND d.state IN ('pending','retry') AND " +
                    owner +
                    " AND EXISTS(SELECT 1 FROM stories s JOIN effects e ON e.story=s.id AND e.kind=d.kind AND e.event_key=s.public_id||':'||d.lock_version AND e.delivered=0 " +
                    "WHERE s.id=d.story AND s.version=x.version AND " +
                    visible +
                    ")",
            )
            .bind(
                JSON.stringify(changes),
                site,
                now,
                now,
                site,
                claim,
                now,
                now,
            ),
        db
            .prepare(
                "UPDATE discovery_tasks SET batch_key=NULL,completed_at=coalesce(?,completed_at),last_issue=?,next_attempt_at=?,cursor=? WHERE site_key=? AND task='indexnow' AND batch_key=?",
            )
            .bind(
                ok ? now : null,
                issue,
                delay ? at(delay) : null,
                nextStreak,
                site,
                claim,
            ),
    ]);
}
