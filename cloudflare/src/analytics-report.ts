import { quotaDiagnostic, quotaKeys } from "./realtime-quota";
import { digest } from "./session";
import { gaId } from "./ads-check";
import type { Bindings } from "./data";
import {
    request,
    readToken,
    ProviderError,
    denialCode,
    failure,
    retry,
} from "./google-read";
import { epoch, sqlTime } from "./staff-calendar";
import { productionOrigin, publicRequest } from "./workspace-runtime";

export const events = [
    "page_view",
    "active_read_15s",
    "story_end_visible",
    "next_confession",
    "locale_change",
] as const;
export const minutes = 30;
const interval = 5 * 60000;
// Apply the same allowlist before persisting and before displaying a failure.
export function analyticsDiagnostic(
    stage: unknown,
    status: unknown,
    reason: unknown,
    quotaLimit?: unknown,
) {
    if (stage !== "oauth" && stage !== "realtime") return null;
    const http =
        [400, 401, 403, 429, 500, 502, 503, 504].find((n) => n === status) ??
        null;
    const quota =
        stage === "realtime" && http === 429
            ? quotaDiagnostic(reason, quotaLimit)
            : undefined;
    return {
        stage,
        http,
        code: http === 403 ? denialCode(reason) : (quota?.code ?? null),
        quotaLimit: quota?.quotaLimit,
    };
}
const id = (v: unknown) => typeof v === "string" && /^[1-9]\d{0,18}$/.test(v);
function config(raw: string) {
    try {
        const { property, stream, measurement } = JSON.parse(raw);
        if (
            id(property) &&
            id(stream) &&
            typeof measurement === "string" &&
            gaId.test(measurement)
        )
            return { property, stream, measurement };
    } catch {
        /* Fail closed before OAuth. */
    }
}
type Report = {
    propertyQuota?: Record<string, { consumed: number; remaining: number }>;
    dimensionHeaders?: { name: string }[];
    metricHeaders?: { name: string }[];
    rowCount?: number;
    rows?: {
        dimensionValues: { value: string }[];
        metricValues: { value: string }[];
    }[];
};
// Keep only quota counters from the same successful sample as last_success.
function quotaSnapshot(report: Report) {
    const quota: NonNullable<Report["propertyQuota"]> = {};
    for (const key of quotaKeys) {
        const item = report.propertyQuota?.[key];
        if (!item) continue;
        const { consumed, remaining } = item;
        if (
            [consumed, remaining].every(
                (n) => Number.isSafeInteger(n) && n >= 0,
            )
        )
            quota[key] = { consumed, remaining };
    }
    return Object.keys(quota).length ? quota : undefined;
}
function quotaRetry(scheduled: number, failures: number, err: ProviderError) {
    const hours = Math.min(24, 2 ** Math.min(failures, 5));
    // Cron can arrive late. Measure from receipt, then align to the same
    // five-minute grid as the scheduled :02/:07/... attempt.
    const deadline = Math.max(
        Math.max(scheduled, err.receivedAt) + hours * 3600000,
        err.retryAt,
    );
    return sqlTime(
        scheduled + Math.ceil((deadline - scheduled) / interval) * interval,
    );
}
function totals(report: Report) {
    const rows = report.rows === undefined ? [] : report.rows;
    if (
        report.dimensionHeaders?.length !== 1 ||
        report.dimensionHeaders[0]?.name !== "eventName" ||
        report.metricHeaders?.length !== 1 ||
        report.metricHeaders[0]?.name !== "eventCount" ||
        !Array.isArray(rows) ||
        rows.length > events.length ||
        (report.rowCount ?? 0) !== rows.length
    )
        throw new ProviderError("partial");
    const counts: Record<string, number> = {};
    for (const row of rows) {
        const name = row.dimensionValues?.[0]?.value;
        const value = row.metricValues?.[0]?.value;
        if (
            row.dimensionValues?.length !== 1 ||
            row.metricValues?.length !== 1 ||
            !name ||
            !events.some((key) => key === name) ||
            Object.hasOwn(counts, name) ||
            typeof value !== "string" ||
            !/^(0|[1-9]\d*)$/.test(value) ||
            !Number.isSafeInteger(Number(value))
        )
            throw new ProviderError("partial");
        counts[name] = Number(value);
    }
    return Object.fromEntries(events.map((key) => [key, counts[key] ?? 0]));
}

// The admin page reads this snapshot, never triggering a Google request.
// Never sum overlapping Realtime windows or write raw response data.
export async function scheduledAnalytics(
    env: Bindings,
    secret?: string,
    raw?: string,
    send: typeof fetch = fetch,
) {
    if (
        !secret ||
        !raw ||
        !env.CLOCK ||
        !env.SERVICES?.ga4Report ||
        !env.PUBLIC_ANALYTICS ||
        !publicRequest(env, productionOrigin)
    )
        return;
    const now = env.CLOCK,
        ms = epoch(now);
    if (ms % interval !== 120000) return;
    const cfg = config(raw);
    if (!cfg) return;
    const db = env.DB;
    const day = now.slice(0, 10);
    // A settings revision can change only an ad slot. Carry the 429 streak
    // across revisions for this measurement, never the previous report.
    const scope = await digest("ga4:realtime:" + cfg.measurement);
    const lease = await db
        .prepare(
            "INSERT INTO search_sync(service,attempted_at,state,next_at,day,attempts,evidence) " +
                "SELECT 'ga4',?,'partial',?,?,1,json_object('version',lock_version) FROM staff_settings WHERE id=1 AND ga4_enabled=1 AND ga4_measurement_id=? " +
                "ON CONFLICT(service) DO UPDATE SET attempted_at=excluded.attempted_at,state=excluded.state,next_at=excluded.next_at," +
                "attempts=CASE WHEN day=excluded.day THEN attempts+1 ELSE 1 END,day=excluded.day," +
                "last_success=CASE WHEN json_extract(evidence,'$.version')=json_extract(excluded.evidence,'$.version') THEN last_success END," +
                "evidence=CASE WHEN json_extract(evidence,'$.version')=json_extract(excluded.evidence,'$.version') THEN json_remove(evidence,'$.diagnostic') " +
                "WHEN json_extract(evidence,'$.quotaScope')=? THEN json_set(excluded.evidence,'$.quotaScope',?,'$.quotaFailures',json_extract(evidence,'$.quotaFailures')) ELSE excluded.evidence END " +
                "WHERE next_at<=excluded.attempted_at AND (day!=excluded.day OR attempts<?) " +
                "RETURNING coalesce(json_extract(evidence,'$.failures'),0) failures,coalesce(json_extract(evidence,'$.quotaFailures'),0) quotaFailures," +
                "json_extract(evidence,'$.version') version,json_extract(evidence,'$.positive') positive",
        )
        .bind(
            now,
            sqlTime(ms + interval),
            day,
            cfg.measurement,
            scope,
            scope,
            86400000 / interval,
        )
        .first<{
            failures: number;
            quotaFailures: number;
            version: number;
            positive: string | null;
        }>();
    if (!lease) return;
    // Scheduling belongs to a measurement. Only the exact enabled
    // settings revision can publish a report or a diagnostic.
    const gate = `WITH gate AS (
        SELECT ga4_enabled=1 AND lock_version=? AS current_version
        FROM staff_settings WHERE id=1 AND ga4_measurement_id=?
    )`;
    const owner =
        "service='ga4' AND attempted_at=? AND json_extract(evidence,'$.version')=?";
    let stage: "oauth" | "realtime" | null = "oauth";
    try {
        const access = await readToken(secret, send, "analytics");
        stage = "realtime";
        const report = await request<Report>(
            send,
            "https://analyticsdata.googleapis.com/v1beta/properties/" +
                cfg.property +
                ":runRealtimeReport",
            {
                method: "POST",
                headers: {
                    authorization: "Bearer " + access,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    returnPropertyQuota: true,
                    dimensions: [{ name: "eventName" }],
                    metrics: [{ name: "eventCount" }],
                    minuteRanges: [
                        { startMinutesAgo: minutes - 1, endMinutesAgo: 0 },
                    ],
                    dimensionFilter: {
                        andGroup: {
                            expressions: [
                                {
                                    filter: {
                                        fieldName: "streamId",
                                        stringFilter: {
                                            matchType: "EXACT",
                                            value: cfg.stream,
                                        },
                                    },
                                },
                                {
                                    filter: {
                                        fieldName: "eventName",
                                        inListFilter: {
                                            values: events,
                                            caseSensitive: true,
                                        },
                                    },
                                },
                            ],
                        },
                    },
                }),
            },
            "realtime",
        );
        const counts = totals(report);
        stage = null;
        const seen = Object.values(counts).some((n) => n > 0);
        await db
            .prepare(
                // A valid response ends the streak, even if a simultaneous
                // settings edit prevents publishing that response.
                `${gate}
                UPDATE search_sync SET
                    last_success=CASE WHEN (SELECT current_version FROM gate) THEN ? END,
                    state=CASE WHEN (SELECT current_version FROM gate) THEN ? ELSE 'partial' END,
                    evidence=CASE WHEN (SELECT current_version FROM gate) THEN ?
                        ELSE json_object('version',json_extract(evidence,'$.version')) END
                WHERE ${owner} AND EXISTS (SELECT 1 FROM gate)`,
            )
            .bind(
                lease.version,
                cfg.measurement,
                now,
                seen ? "data" : "empty",
                JSON.stringify({
                    version: lease.version,
                    positive: seen ? now : lease.positive,
                    quota: quotaSnapshot(report),
                    counts,
                }),
                now,
                lease.version,
            )
            .run();
    } catch (e) {
        const err = failure(e);
        const limited = stage === "realtime" && err.http === 429;
        // Only the owner of this attempt can schedule a retry. A 429 on
        // the same measurement still gates the next run after a settings
        // edit, but stale report data and diagnostics cannot cross versions.
        await db
            .prepare(
                `${gate}
                UPDATE search_sync SET
                    next_at=max(next_at,?),
                    state=CASE WHEN (SELECT current_version FROM gate) THEN ? ELSE 'partial' END,
                    last_success=CASE WHEN (SELECT current_version FROM gate) THEN last_success END,
                    evidence=json_set(CASE WHEN (SELECT current_version FROM gate)
                        THEN json_set(evidence,'$.failures',?,'$.diagnostic',json(?))
                        ELSE json_object('version',json_extract(evidence,'$.version'))
                    END,'$.quotaFailures',?,'$.quotaScope',?)
                WHERE ${owner}
                    AND EXISTS (SELECT 1 FROM gate WHERE current_version OR ?)
                `,
            )
            .bind(
                lease.version,
                cfg.measurement,
                limited
                    ? quotaRetry(ms, lease.quotaFailures, err)
                    : retry(now, err, lease.failures),
                err.state,
                lease.failures + 1,
                JSON.stringify(
                    analyticsDiagnostic(
                        stage,
                        err.http,
                        err.code,
                        err.quotaLimit,
                    ),
                ),
                limited ? lease.quotaFailures + 1 : 0,
                limited ? scope : null,
                now,
                lease.version,
                Number(limited),
            )
            .run();
    }
}
