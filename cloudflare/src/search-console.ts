import {
    request,
    inspectURL,
    ProviderError,
    failure,
    retry,
    readToken,
} from "./google-read";
export { request } from "./google-read";
import catalog from "../.generated/catalog.json";
import { languages, visibleAs, type Bindings } from "./data";
import { digest } from "./session";
import { productionOrigin as origin, publicRequest } from "./workspace-runtime";
import { epoch, sqlTime } from "./staff-calendar";

const webmasters = "https://www.googleapis.com/webmasters/v3/sites";
const domain = "sc-domain:" + new URL(origin).hostname;
const policy = catalog.discoveryJobs;
// The minute cron runs Search Console at :05, :20, :35 and :50 UTC.
const interval = 15 * 60_000;
const offsetMs = 5 * 60_000;
export const inspectionLimit = Math.min(
    policy.inspectionLimit,
    86_400_000 / interval,
);
type Property = { siteUrl: string; permissionLevel: string };
export function property(rows: Property[], prefixOnly = false) {
    const sites = prefixOnly ? [origin + "/"] : [domain, origin + "/"];
    return sites.find((url) =>
        rows.some(
            (r) =>
                r.siteUrl === url &&
                ["siteOwner", "siteFullUser", "siteRestrictedUser"].includes(
                    r.permissionLevel,
                ),
        ),
    );
}
const stamp = (s?: string) =>
    s && Number.isFinite(Date.parse(s)) ? sqlTime(Date.parse(s)) : null;
const term = (s?: string) => (s && /^[A-Z0-9_]{1,55}$/.test(s) ? s : null);
type Inspection = {
    verdict?: string;
    coverageState?: string;
    robotsTxtState?: string;
    indexingState?: string;
    pageFetchState?: string;
    lastCrawlTime?: string;
    userCanonical?: string;
    googleCanonical?: string;
    sitemap?: string[];
};
function canonical(s?: string) {
    if (typeof s !== "string" || !s.startsWith(origin + "/") || s.length > 200)
        return null;
    const path = s.slice(origin.length);
    return /^\/[a-z-]+\/confession\/[0-9a-f-]{36}$/.test(path) &&
        languages.some((l) => path.startsWith("/" + l.segment + "/"))
        ? path
        : null;
}
export function classify(r: Inspection, url: string) {
    const crawled = stamp(r.lastCrawlTime),
        selected = canonical(r.googleCanonical);
    const coverage = typeof r.coverageState === "string" ? r.coverageState : "";
    const diagnosis =
        r.robotsTxtState === "DISALLOWED" ||
        r.pageFetchState === "BLOCKED_ROBOTS_TXT" ||
        r.indexingState?.startsWith("BLOCKED")
            ? "blocked"
            : r.googleCanonical && r.googleCanonical !== url
              ? "alternate"
              : r.verdict === "PASS"
                ? "indexed"
                : /unknown to google/i.test(coverage)
                  ? "undiscovered"
                  : /discovered.*not indexed/i.test(coverage)
                    ? "waiting"
                    : /crawled.*not indexed/i.test(coverage)
                      ? "crawled"
                      : "unknown";
    return {
        signal:
            diagnosis === "indexed"
                ? "indexed"
                : diagnosis === "unknown"
                  ? "unknown"
                  : "excluded",
        diagnosis,
        crawled,
        selected,
        declared: canonical(r.userCanonical),
        coverage: /^[a-zA-Z ,.'’()–-]{1,110}$/.test(coverage) ? coverage : null,
        verdict: term(r.verdict) || "UNKNOWN",
        robots: term(r.robotsTxtState),
        indexing: term(r.indexingState),
        fetch: term(r.pageFetchState),
        sitemap: Number(
            r.sitemap?.some(
                (s) =>
                    s.startsWith(origin + "/") &&
                    /^\/sitemap(?:-[a-z0-9-]+)?\.xml$/.test(
                        s.slice(origin.length),
                    ),
            ) ?? false,
        ),
    };
}
type Target = {
    id: string;
    locale: string;
    public_id: string;
    version: string;
    revision: string;
    age: number;
};
export async function target(db: D1Database, now: string) {
    // Each rotation advances once per pair of ticks. Using the absolute
    // tick for both indices would skip half the priority locale/topic pairs.
    const turn = Math.floor(epoch(now) / interval);
    const fair = turn % 2 === 1;
    const round = Math.floor(turn / 2);
    const locales = fair ? languages.map((l) => l.code) : ["ko", "ja", "en"];
    const focus = locales[round % locales.length]!;
    const cats = Object.keys(languages[0]!.categories);
    const categoryTurn = Math.floor(round / locales.length);
    const cat = cats[categoryTurn % cats.length]!;
    const desc =
        (categoryTurn + Math.floor(categoryTurn / cats.length)) % 2
            ? "DESC"
            : "ASC";
    const windows = policy.hours
        .map(
            (h) =>
                "(" +
                Number(h) +
                " BETWEEN age-" +
                (policy.grace - 1) +
                " AND age)",
        )
        .join(" OR ");
    const pick = (focused: boolean) =>
        db
            .prepare(
                "WITH live AS (SELECT CAST(s.id AS TEXT) id,s.locale,s.category_key,s.public_id,CAST(s.visibility_version AS TEXT) version,CAST(coalesce(s.public_revision,0) AS TEXT) revision, CAST((unixepoch(?)-unixepoch(max(s.published_at,coalesce(s.public_updated_at,s.published_at))))/3600 AS INTEGER) age, (SELECT max(i.checked_at) FROM search_samples i WHERE i.story=s.id AND i.version=s.visibility_version AND i.revision=coalesce(s.public_revision,0)) last FROM stories s WHERE " +
                    visibleAs("s") +
                    (focused ? " AND s.locale=?" : "") +
                    ") SELECT * FROM live WHERE age>=0 AND (last IS NULL OR last<=datetime(?,'-7 days') OR ((" +
                    windows +
                    ") AND last<=datetime(?,'-" +
                    Number(policy.grace) +
                    " hours'))) ORDER BY " +
                    (fair ? "(locale=?) DESC,last IS NOT NULL,last," : "") +
                    "(" +
                    windows +
                    ") DESC,(locale=? AND category_key=?) DESC,last IS NOT NULL,last,age " +
                    desc +
                    ",id LIMIT 1",
            )
            .bind(
                now,
                now,
                ...(focused ? [focus] : []),
                now,
                now,
                ...(fair ? [focus] : []),
                focus,
                cat,
            )
            .first<Target>();
    // Locale is the first sort key only on fair turns. The indexed slice
    // has exactly the same winner; a missing eligible row needs the global pass.
    return (fair ? await pick(true) : null) ?? pick(false);
}
type Call = <T>(url: string, body?: unknown) => Promise<T>;
async function inspect(
    db: D1Database,
    now: string,
    siteUrl: string,
    call: Call,
) {
    const t = await target(db, now);
    if (!t) return { sampled: false };
    const url =
        origin +
        "/" +
        languages.find((l) => l.code === t.locale)?.segment +
        "/confession/" +
        t.public_id;
    if (!canonical(url)) throw new ProviderError("partial");
    const result = await call<{
        inspectionResult?: { indexStatusResult?: Inspection };
    }>(inspectURL, { inspectionUrl: url, siteUrl, languageCode: "en-US" });
    const row = result.inspectionResult?.indexStatusResult;
    if (!row) throw new ProviderError("partial");
    const v = classify(row, url);
    const period =
        policy.hours.find((h) => t.age >= h && t.age < h + policy.grace) ??
        null;
    const guard =
        " FROM stories s WHERE s.id=? AND s.visibility_version=? AND coalesce(s.public_revision,0)=CAST(? AS INTEGER) AND " +
        visibleAs("s") +
        " AND coalesce(s.public_updated_at,s.published_at)<=? AND " +
        owner;
    const keys = [t.id, t.version, t.revision, now, now, now];
    const current = "s.id,s.visibility_version,coalesce(s.public_revision,0)";
    const [saved] = await db.batch([
        db
            .prepare(
                "INSERT OR IGNORE INTO search_samples SELECT " +
                    current +
                    ",?,?,?,?,?,?,?,?,?,?,?,?,?" +
                    guard,
            )
            .bind(
                now,
                t.age,
                period,
                v.verdict,
                v.coverage,
                v.robots,
                v.indexing,
                v.fetch,
                v.crawled,
                v.declared,
                v.selected,
                v.sitemap,
                v.diagnosis,
                ...keys,
            ),
        db
            .prepare(
                "INSERT OR IGNORE INTO growth_inspections SELECT ?," +
                    current +
                    ",?,?,?" +
                    guard,
            )
            .bind(await digest(origin), now, v.signal, v.crawled, ...keys),
    ]);
    return { sampled: saved?.meta.changes === 1 };
}
type Metric = {
    keys: string[];
    clicks: number;
    impressions: number;
    position: number;
};
export function metricRows(rows: Metric[], day: string, code: string) {
    return rows.map(({ keys, clicks, impressions, position }) => {
        const [date, device, country] = keys;
        if (
            date !== day ||
            !device ||
            !["MOBILE", "DESKTOP", "TABLET"].includes(device) ||
            !country ||
            !/^[a-zA-Z]{3}$/.test(country) ||
            !Number.isSafeInteger(impressions) ||
            !Number.isSafeInteger(clicks) ||
            clicks < 0 ||
            clicks > impressions ||
            !Number.isFinite(position) ||
            position < 0
        )
            throw new ProviderError("partial");
        return {
            day,
            locale: code,
            device,
            country: country.toUpperCase(),
            clicks,
            impressions,
            position,
        };
    });
}

// Dates returned by the provider are calendar labels, not UTC instants.
export function pacificDate(now: string) {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Los_Angeles",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).formatToParts(epoch(now));
    return ["year", "month", "day"]
        .map((k) => parts.find((p) => p.type === k)!.value)
        .join("-");
}
const offset = (day: string, n: number) =>
    sqlTime(Date.parse(day + "T00:00:00Z") + n * 86400000).slice(0, 10);
const owner =
    "EXISTS(SELECT 1 FROM search_sync WHERE service='google' AND attempted_at=?)";
const pageSize = 1000;
const maxPages = 3;
type Summary = { state: "data" | "partial"; facts: Record<string, unknown> };
const ok = (facts: Record<string, unknown>, complete = true): Summary => ({
    state: complete ? "data" : "partial",
    facts,
});
// A Discover row is a property-wide date, never a Web position, query or URL.
// The namespace cannot overlap a locale, host, or a verified Web property.
export const discoverScope = (property: string) => "discover:" + property;

async function discover(
    db: D1Database,
    now: string,
    site: string,
    property: string,
    call: Call,
) {
    const last = offset(pacificDate(now), -1);
    const from = offset(last, -27);
    const data = await call<{ rows?: Omit<Metric, "position">[] }>(
        site + "/searchAnalytics/query",
        {
            startDate: from,
            endDate: last,
            type: "discover",
            dimensions: ["date"],
            dataState: "final",
            rowLimit: 28,
        },
    );
    if (
        !data ||
        typeof data !== "object" ||
        Array.isArray(data) ||
        "error" in data
    )
        throw new ProviderError("partial");
    const rows = data.rows === undefined ? [] : data.rows;
    if (!Array.isArray(rows) || rows.length > 28)
        throw new ProviderError("partial");
    const days = new Set<string>();
    let total = 0;
    const points = rows.map((row) => {
        const day = row?.keys?.[0];
        if (
            !Array.isArray(row?.keys) ||
            row.keys.length !== 1 ||
            typeof day !== "string" ||
            !/^\d{4}-\d\d-\d\d$/.test(day) ||
            day < from ||
            day > last ||
            days.has(day) ||
            !Number.isFinite(Date.parse(day)) ||
            offset(day, 0) !== day ||
            !Number.isSafeInteger(row.clicks) ||
            row.clicks < 0 ||
            !Number.isSafeInteger(row.impressions) ||
            row.impressions < row.clicks ||
            !Number.isSafeInteger(total + row.impressions)
        )
            throw new ProviderError("partial");
        days.add(day);
        total += row.impressions;
        return [day, row.clicks, row.impressions];
    });
    // Same batch and Google lease as the job marker. Empty responses do
    // not delete stored days or invent a zero for a suppressed date.
    const write = points.length
        ? db
              .prepare(
                  "INSERT INTO search_daily(scope,day,clicks,impressions,updated_at) " +
                      "SELECT ?,value->>0,value->>1,value->>2,? FROM json_each(?) WHERE " +
                      owner +
                      " ON CONFLICT(scope,day) DO UPDATE SET clicks=excluded.clicks,impressions=excluded.impressions,updated_at=excluded.updated_at WHERE updated_at<=excluded.updated_at",
              )
              .bind(discoverScope(property), now, JSON.stringify(points), now)
        : null;
    return { ...ok({ from, last, days: points.length }), write };
}

export async function daily(
    db: D1Database,
    now: string,
    site: string,
    call: Call,
) {
    const url = site + "/searchAnalytics/query";
    const end = offset(pacificDate(now), -1);
    const code =
        languages[Math.floor(epoch(now) / interval) % languages.length]!;
    const host = "^" + origin.replaceAll(".", "\\.") + "/";
    const segment = host + code.segment + "(/|$)";
    async function query(
        from: string,
        to: string,
        expression = "",
        details = false,
    ) {
        const rows: Metric[] = [];
        const seen = new Set<string>();
        for (let part = 0; part <= maxPages; part++) {
            const body = {
                startDate: from,
                endDate: to,
                dimensions: details ? ["date", "device", "country"] : ["date"],
                dataState: "final",
                type: "web",
                rowLimit: pageSize,
                startRow: rows.length,
                ...(expression
                    ? {
                          dimensionFilterGroups: [
                              {
                                  filters: [
                                      {
                                          dimension: "page",
                                          operator: "includingRegex",
                                          expression,
                                      },
                                  ],
                              },
                          ],
                      }
                    : {}),
            };
            const data = await call<{ rows?: Metric[] }>(url, body);
            // {} may end pagination. An error envelope on any page must
            // abort the import before replacing the last complete snapshot.
            if (
                !data ||
                typeof data !== "object" ||
                Array.isArray(data) ||
                "error" in data
            )
                throw new ProviderError("partial");
            const batch = data.rows === undefined ? [] : data.rows;
            if (
                !Array.isArray(batch) ||
                batch.length > pageSize ||
                (part === maxPages && batch.length)
            )
                throw new ProviderError("partial");
            for (const r of batch) {
                const day = r?.keys?.[0];
                if (
                    !Array.isArray(r?.keys) ||
                    r.keys.length !== (details ? 3 : 1) ||
                    !day ||
                    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
                    day < from ||
                    day > to ||
                    offset(day, 0) !== day ||
                    !Number.isSafeInteger(r.clicks) ||
                    r.clicks < 0 ||
                    !Number.isSafeInteger(r.impressions) ||
                    r.impressions < r.clicks ||
                    !Number.isFinite(r.position) ||
                    r.position < 0
                )
                    throw new ProviderError("partial");
                const key = r.keys.join("|").toUpperCase();
                if (seen.has(key)) throw new ProviderError("partial");
                seen.add(key);
                rows.push(r);
            }
            if (batch.length < pageSize) break;
        }
        return rows;
    }
    // One small, unfiltered probe locates the newest reported final day. A
    // quiet day is not proof of zero or a newly completed provider window.
    const probeFrom = offset(end, -34);
    const dates = await query(probeFrom, end);
    if (!dates.length) throw new ProviderError("partial");
    const last = dates
        .map((r) => r.keys[0]!)
        .sort()
        .at(-1)!;
    const from = offset(last, -27);
    // A quiet site may have no rows for more than a week. In that case
    // the probe cannot supply the full window used by the filtered totals.
    const overall =
        from < probeFrom
            ? await query(from, last)
            : dates.filter((r) => r.keys[0]! >= from);
    const main = await query(from, last, host);
    const totals = await query(from, last, segment);
    const parts = await query(from, last, segment, true);
    const devices = parts.map(
        (r) => metricRows([r], r.keys[0]!, code.code)[0]!,
    );
    const scope = site.endsWith(encodeURIComponent(domain))
        ? domain
        : origin + "/";
    const records: [string, Metric][] = [];
    for (const r of overall) records.push([scope, r]);
    for (const r of main) records.push(["host", r]);
    for (const r of totals) records.push([code.code, r]);
    // Bound write amplification on the shared database, even with very dense reports.
    const budget =
        (await db
            .prepare(
                "SELECT coalesce(json_extract(evidence,'$.detailRows'),0) n FROM search_sync WHERE service='performance' AND day=?",
            )
            .bind(now.slice(0, 10))
            .first<number>("n")) ?? 0;
    if (budget + devices.length > 12000) throw new ProviderError("quota");
    const statements: D1PreparedStatement[] = [];
    // A single transaction only after the entire window validates. A missing
    // day never deletes the previous good day. Each write checks the winning lease.
    const metrics = records.map(([s, r]) => [
        s,
        r.keys[0],
        r.clicks,
        r.impressions,
        r.impressions ? r.position : null,
    ]);
    statements.push(
        db
            .prepare(
                "INSERT INTO search_daily SELECT value->>0,value->>1,value->>2,value->>3,value->>4,? FROM json_each(?) WHERE " +
                    owner +
                    " ON CONFLICT(scope,day) DO UPDATE SET clicks=excluded.clicks,impressions=excluded.impressions,position=excluded.position,updated_at=excluded.updated_at WHERE updated_at<=excluded.updated_at",
            )
            .bind(now, JSON.stringify(metrics), now),
    );
    const key = await digest(origin);
    // Country panels read these device snapshots directly. The legacy
    // country keys are shared with manual imports and cannot prove origin.
    const detailDays = new Set(devices.map((r) => r.day));
    if (devices.length) {
        const days = JSON.stringify([...detailDays]);
        statements.push(
            db
                .prepare(
                    "DELETE FROM search_devices WHERE locale=? AND day IN(SELECT value FROM json_each(?)) AND updated_at<=? AND " +
                        owner,
                )
                .bind(code.code, days, now, now),
        );
        for (let i = 0; i < devices.length; i += 750) {
            const json = JSON.stringify(
                devices
                    .slice(i, i + 750)
                    .map((r) => [
                        r.day,
                        r.device,
                        r.country,
                        r.clicks,
                        r.impressions,
                        r.impressions ? r.position : null,
                    ]),
            );
            statements.push(
                db
                    .prepare(
                        "INSERT INTO search_devices SELECT value->>0,?,value->>1,value->>2,value->>3,value->>4,value->>5,? FROM json_each(?) WHERE " +
                            owner,
                    )
                    .bind(code.code, now, json, now),
            );
        }
    }
    if (totals.length)
        statements.push(
            db
                .prepare(
                    "INSERT INTO growth_performance SELECT ?,day,scope,'',clicks,impressions,position,0,0,0,? FROM search_daily WHERE scope=? AND updated_at=? AND " +
                        owner +
                        " ON CONFLICT(site_key,period,locale,country) DO UPDATE SET clicks=excluded.clicks,impressions=excluded.impressions,position=excluded.position,limited=0,incomplete=0,delayed=0,updated_at=excluded.updated_at WHERE updated_at<=excluded.updated_at",
                )
                .bind(key, now, code.code, now, now),
        );
    await db.batch(statements);
    // Count coverage only against days reported by the same locale query.
    // A day without impressions and a missing breakdown are different facts.
    const withImpressions = totals.filter((r) => r.impressions > 0);
    const hasDetail = (r: Metric) => detailDays.has(r.keys[0]!);
    const coveredDays = totals.filter(hasDetail).length;
    return ok(
        {
            last,
            from,
            detailRows: budget + devices.length,
            days: overall.length,
            hostDays: main.length,
            locale: code.code,
            localeDays: totals.length,
            impressionDays: withImpressions.length,
            coveredDays,
            missingDetails: withImpressions.filter((r) => !hasDetail(r)).length,
            rows: devices.length,
        },
        overall.length === 28 &&
            !!main.length &&
            !!totals.length &&
            coveredDays === totals.length,
    );
}

async function sitemap(site: string, call: Call) {
    const maps = await call<{
        sitemap?: {
            path: string;
            lastDownloaded?: string;
            errors?: string;
            warnings?: string;
            isPending?: boolean;
        }[];
    }>(site + "/sitemaps");
    const root = maps.sitemap?.find((r) => r.path === origin + "/sitemap.xml");
    const count = (value?: string) =>
        value && /^\d{1,10}$/.test(value) ? Number(value) : null;
    const downloaded = stamp(root?.lastDownloaded);
    return ok(
        {
            submitted: !!root,
            downloaded,
            errors: count(root?.errors),
            warnings: count(root?.warnings),
            pending: root?.isPending === true,
        },
        !!root &&
            !!downloaded &&
            !root.isPending &&
            root.errors === "0" &&
            (root.warnings === undefined || count(root.warnings) === 0),
    );
}

type Job = {
    service: string;
    next_at: string;
    attempts: number;
    state: string;
};
async function sync(
    db: D1Database,
    now: string,
    call: Call,
    prefixOnly: boolean,
) {
    const list = await call<{ siteEntry?: Property[] }>(webmasters);
    const siteUrl = property(list.siteEntry ?? [], prefixOnly);
    if (!siteUrl) throw new ProviderError("denied");
    const site = webmasters + "/" + encodeURIComponent(siteUrl);
    const prev = (
        await db
            .prepare(
                "SELECT service,attempts,next_at,state FROM search_sync WHERE service IN ('sitemap','performance','inspection','discover')",
            )
            .all<Job>()
    ).results;
    const jobs: [
        string,
        () => Promise<Summary & { write?: D1PreparedStatement | null }>,
    ][] = [
        ["sitemap", () => sitemap(site, call)],
        ["performance", () => daily(db, now, site, call)],
        ["inspection", async () => ok(await inspect(db, now, siteUrl, call))],
        ["discover", () => discover(db, now, site, siteUrl, call)],
    ];
    const pending: D1PreparedStatement[] = [];
    for (const [service, work] of jobs) {
        const prior = prev.find((r) => r.service === service);
        if (prior && prior.next_at > now) continue;
        let state: string,
            next = sqlTime(epoch(now) + interval),
            evidence: string | null = null;
        let attempts = 0;
        try {
            const report = await work();
            if (report.write) pending.push(report.write);
            state = report.state;
            evidence = JSON.stringify({ ...report.facts, scope: siteUrl });
        } catch (e) {
            const err = failure(e);
            state = err.state;
            attempts = (prior?.attempts || 0) + 1;
            next = retry(now, err, attempts - 1);
            // Retry-After can exceed the generic one-day cap. Round the
            // receipt-based deadline up to the precision stored in D1.
            if (service === "discover" && err.retryAt > epoch(next))
                next = sqlTime(Math.ceil(err.retryAt / 1000) * 1000);
        }
        if (service === "discover") {
            // 08:05 UTC is on the next Pacific date in both PST and PDT.
            const tomorrow = offset(pacificDate(now), 1) + " 08:05:00";
            if (next < tomorrow) next = tomorrow;
        }
        pending.push(
            db
                .prepare(
                    "INSERT INTO search_sync(service,attempted_at,last_success,state,next_at,day,attempts,evidence) SELECT ?,?,?,?,?,?,?,? WHERE " +
                        owner +
                        " ON CONFLICT(service) DO UPDATE SET attempted_at=excluded.attempted_at,last_success=coalesce(excluded.last_success,last_success),state=excluded.state,next_at=excluded.next_at,day=CASE WHEN excluded.evidence IS NULL THEN day ELSE excluded.day END,attempts=excluded.attempts,evidence=coalesce(excluded.evidence,evidence) WHERE attempted_at<=excluded.attempted_at",
                )
                .bind(
                    service,
                    now,
                    evidence ? now : null,
                    state,
                    next,
                    now.slice(0, 10),
                    attempts,
                    evidence,
                    now,
                ),
        );
    }
    pending.push(
        db
            .prepare(
                "UPDATE search_sync SET last_success=?,state='data',evidence=? WHERE service='google' AND attempted_at=?",
            )
            .bind(
                now,
                JSON.stringify({
                    scope: siteUrl,
                    domain: siteUrl === domain,
                    failures: 0,
                }),
                now,
            ),
    );
    await db.batch(pending);
}
export async function scheduledSearch(
    env: Bindings,
    secret?: string,
    send: typeof fetch = fetch,
    prefixOnly = false,
) {
    if (
        !secret ||
        !env.CLOCK ||
        !env.SERVICES?.gsc ||
        !publicRequest(env, origin)
    )
        return;
    const now = env.CLOCK,
        ms = epoch(now);
    if (ms % interval !== offsetMs || inspectionLimit <= 0) return;
    const db = env.DB,
        day = now.slice(0, 10);
    const lease = await db
        .prepare(
            "INSERT INTO search_sync(service,attempted_at,state,next_at,day,attempts) VALUES('google',?,'partial',?,?,1) ON CONFLICT(service) DO UPDATE SET attempted_at=excluded.attempted_at,next_at=excluded.next_at,attempts=CASE WHEN day=excluded.day THEN attempts+1 ELSE 1 END,day=excluded.day WHERE next_at<=excluded.attempted_at AND (day!=excluded.day OR attempts<?) RETURNING coalesce(json_extract(evidence,'$.failures'),0) failures",
        )
        .bind(now, sqlTime(ms + interval), day, inspectionLimit)
        .first<{ failures: number }>();
    if (!lease) return;
    try {
        const access = await readToken(secret, send, "search");
        const call: Call = (url, body) =>
            request(send, url, {
                headers: {
                    authorization: "Bearer " + access,
                    "Content-Type": "application/json",
                },
                method: body ? "POST" : "GET",
                body: body ? JSON.stringify(body) : undefined,
            });
        await sync(db, now, call, prefixOnly);
    } catch (e) {
        const err = failure(e);
        await db
            .prepare(
                "UPDATE search_sync SET state=?,next_at=?,evidence=json_set(coalesce(evidence,'{}'),'$.failures',?) WHERE service='google' AND attempted_at=?",
            )
            .bind(
                err.state,
                retry(now, err, lease.failures),
                lease.failures + 1,
                now,
            )
            .run();
    }
}
