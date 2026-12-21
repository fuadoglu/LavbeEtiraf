import catalog from "../.generated/catalog.json";
import { languages, visibleAs, type Bindings } from "./data";
import { digest } from "./session";
import { productionOrigin as origin, publicRequest } from "./workspace-runtime";
import { epoch, sqlTime } from "./staff-calendar";

const webmasters = "https://www.googleapis.com/webmasters/v3/sites";
const inspectURL =
    "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";
const authURL = "https://oauth2.googleapis.com/token";
const scope = "https://www.googleapis.com/auth/webmasters.readonly";
const domain = "sc-domain:" + new URL(origin).hostname;
const base64 = (bytes: Uint8Array) =>
    btoa(String.fromCharCode(...bytes))
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replace(/=+$/, "");
const json = (v: unknown) =>
    base64(new TextEncoder().encode(JSON.stringify(v)));
const policy = catalog.discoveryJobs;
type State =
    "denied" | "quota" | "disconnected" | "partial" | "delayed" | "data";
class ProviderError extends Error {
    constructor(readonly state: State) {
        super("Search Console");
    }
}
type Send = typeof fetch;
async function request<T>(send: Send, url: string, init: RequestInit) {
    const r = await send(url, {
        ...init,
        redirect: "error",
        signal: AbortSignal.timeout(7000),
    });
    if (!r.ok)
        throw new ProviderError(
            r.status === 429
                ? "quota"
                : [400, 401, 403].includes(r.status)
                  ? "denied"
                  : "delayed",
        );
    return r.json<T>();
}
// This secret stays in the scheduled entry. The supplied JSON can never choose a host or scope.
async function token(secret: string, send: Send) {
    const { client_email, private_key, type } = JSON.parse(secret);
    if (
        type !== "service_account" ||
        !/^[-.\w]+@[-.\w]+\.iam\.gserviceaccount\.com$/.test(client_email) ||
        typeof private_key !== "string"
    )
        throw new ProviderError("denied");
    const bytes = Uint8Array.from(
        atob(private_key.replace(/-----[^-]+-----|\s/g, "")),
        (c) => c.charCodeAt(0),
    );
    const key = await crypto.subtle.importKey(
        "pkcs8",
        bytes,
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["sign"],
    );
    const iat = Math.floor(Date.now() / 1000);
    const claims =
        json({ alg: "RS256", typ: "JWT" }) +
        "." +
        json({ iss: client_email, scope, aud: authURL, iat, exp: iat + 600 });
    const sig = await crypto.subtle.sign(
        "RSASSA-PKCS1-v1_5",
        key,
        new TextEncoder().encode(claims),
    );
    const response = await request<{ access_token?: string }>(send, authURL, {
        method: "POST",
        body: new URLSearchParams({
            grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
            assertion: claims + "." + base64(new Uint8Array(sig)),
        }),
    });
    if (!response.access_token) throw new ProviderError("denied");
    return response.access_token;
}
type Property = { siteUrl: string; permissionLevel: string };
export function property(rows: Property[]) {
    return [domain, origin + "/"].find((url) =>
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
    if (!s?.startsWith(origin + "/") || s.length > 200) return null;
    const path = s.slice(origin.length);
    return /^\/[a-z-]+\/confession\/[0-9a-f-]{36}$/.test(path) &&
        languages.some((l) => path.startsWith("/" + l.segment + "/"))
        ? path
        : null;
}
export function classify(r: Inspection, url: string) {
    const crawled = stamp(r.lastCrawlTime),
        selected = canonical(r.googleCanonical);
    const coverage = r.coverageState || "";
    const diagnosis =
        r.robotsTxtState === "DISALLOWED" ||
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
    // Rotate through 3 × 12 strata, spreading old and recent samples across the feed.
    const turn = Math.floor(epoch(now) / 900000);
    const focus = ["ko", "ja", "en"][turn % 3]!;
    const cats = Object.keys(languages[0]!.categories);
    const cat = cats[Math.floor(turn / 3) % cats.length]!;
    const desc =
        (Math.floor(turn / 3) + Math.floor(turn / 36)) % 2 ? "DESC" : "ASC";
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
    return db
        .prepare(
            "WITH live AS (SELECT CAST(s.id AS TEXT) id,s.locale,s.category_key,s.public_id,CAST(s.visibility_version AS TEXT) version,CAST(coalesce(s.public_revision,0) AS TEXT) revision, CAST((unixepoch(?)-unixepoch(max(s.published_at,coalesce(s.public_updated_at,s.published_at))))/3600 AS INTEGER) age, (SELECT max(i.checked_at) FROM search_samples i WHERE i.story=s.id AND i.version=s.visibility_version AND i.revision=coalesce(s.public_revision,0)) last FROM stories s WHERE " +
                visibleAs("s") +
                ") SELECT * FROM live WHERE age>=0 AND (last IS NULL OR last<=datetime(?,'-7 days') OR ((" +
                windows +
                ") AND last<=datetime(?,'-" +
                Number(policy.grace) +
                " hours'))) ORDER BY (" +
                windows +
                ") DESC,(locale=? AND category_key=?) DESC,last IS NOT NULL,last,age " +
                desc +
                ",id LIMIT 1",
        )
        .bind(now, now, now, now, focus, cat)
        .first<Target>();
}
type Call = <T>(url: string, body?: unknown) => Promise<T>;
async function inspect(
    db: D1Database,
    now: string,
    siteUrl: string,
    call: Call,
) {
    const t = await target(db, now);
    if (!t) return;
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
        " AND coalesce(s.public_updated_at,s.published_at)<=?";
    const keys = [t.id, t.version, t.revision, now, now];
    const current = "s.id,s.visibility_version,coalesce(s.public_revision,0)";
    await db.batch([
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
async function daily(db: D1Database, now: string, site: string, call: Call) {
    // One locale per run. Search dates retain the provider's Pacific-time calendar.
    const code = languages[Math.floor(epoch(now) / 900000) % languages.length]!;
    const day = sqlTime(epoch(now) - 4 * 86400000).slice(0, 10);
    const data = await call<{ rows?: Metric[] }>(
        site + "/searchAnalytics/query",
        {
            startDate: day,
            endDate: day,
            dimensions: ["date", "device", "country"],
            dataState: "final",
            type: "web",
            rowLimit: 1000,
            dimensionFilterGroups: [
                {
                    filters: [
                        {
                            dimension: "page",
                            operator: "includingRegex",
                            expression:
                                "^" +
                                origin.replaceAll(".", "\\.") +
                                "/" +
                                code.segment +
                                "(/|$)",
                        },
                    ],
                },
            ],
        },
    );
    const rows = metricRows(data.rows ?? [], day, code.code);
    if (!rows.length) return false;
    const key = await digest(origin);
    const serial = JSON.stringify(rows);
    const all =
        "SELECT json_extract(value,'$.day') d,json_extract(value,'$.locale') l,json_extract(value,'$.device') v,json_extract(value,'$.country') c,json_extract(value,'$.clicks') k,json_extract(value,'$.impressions') i,json_extract(value,'$.position') p FROM json_each(?)";
    await db.batch([
        db
            .prepare("DELETE FROM search_devices WHERE day=? AND locale=?")
            .bind(day, code.code),
        db
            .prepare(
                "INSERT INTO search_devices SELECT d,l,v,c,k,i,p,? FROM (" +
                    all +
                    ")",
            )
            .bind(now, serial),
        db
            .prepare(
                "DELETE FROM growth_performance WHERE site_key=? AND period=? AND locale=?",
            )
            .bind(key, day, code.code),
        db
            .prepare(
                "WITH entries AS (" +
                    all +
                    "), grouped AS (SELECT *,'' region FROM entries UNION ALL SELECT *,c region FROM entries) INSERT INTO growth_performance SELECT ?,d,l,region,sum(k),sum(i),sum(i*p)/nullif(sum(i),0),?,1,0,? FROM grouped GROUP BY d,l,region",
            )
            .bind(serial, key, Number(rows.length >= 1000), now),
    ]);
    return true;
}
async function sync(db: D1Database, now: string, call: Call) {
    const list = await call<{ siteEntry?: Property[] }>(webmasters);
    const siteUrl = property(list.siteEntry ?? []);
    if (!siteUrl) throw new ProviderError("denied");
    const site = webmasters + "/" + encodeURIComponent(siteUrl);
    const maps = await call<{
        sitemap?: {
            path: string;
            lastDownloaded?: string;
            errors?: string;
            isPending?: boolean;
        }[];
    }>(site + "/sitemaps");
    const root = maps.sitemap?.find((r) => r.path === origin + "/sitemap.xml");
    await inspect(db, now, siteUrl, call);
    const data = await daily(db, now, site, call);
    return {
        state:
            data && root && !root.isPending && root.errors === "0"
                ? "data"
                : "partial",
        evidence: JSON.stringify({
            downloaded: stamp(root?.lastDownloaded),
            errors:
                root && /^\d+$/.test(root.errors ?? "")
                    ? Number(root.errors)
                    : null,
            domain: siteUrl === domain,
        }),
    };
}
export async function scheduledSearch(
    env: Bindings,
    secret?: string,
    send: Send = fetch,
) {
    if (!secret || !env.CLOCK || !publicRequest(env, origin)) return;
    const now = env.CLOCK,
        ms = epoch(now);
    if (ms % 900000 !== 300000) return;
    const db = env.DB,
        day = now.slice(0, 10);
    const lease = await db
        .prepare(
            "INSERT INTO search_sync(service,attempted_at,state,next_at,day,attempts) VALUES('google',?,'partial',?,?,1) ON CONFLICT(service) DO UPDATE SET attempted_at=excluded.attempted_at,next_at=excluded.next_at,attempts=CASE WHEN day=excluded.day THEN attempts+1 ELSE 1 END,day=excluded.day WHERE next_at<=excluded.attempted_at AND (day!=excluded.day OR attempts<?) RETURNING attempts",
        )
        .bind(now, sqlTime(ms + 900000), day, policy.inspectionLimit)
        .first();
    if (!lease) return;
    try {
        const access = await token(secret, send);
        const call: Call = (url, body) =>
            request(send, url, {
                headers: {
                    authorization: "Bearer " + access,
                    "Content-Type": "application/json",
                },
                method: body ? "POST" : "GET",
                body: body ? JSON.stringify(body) : undefined,
            });
        const report = await sync(db, now, call);
        await db
            .prepare(
                "UPDATE search_sync SET last_success=?,state=?,evidence=? WHERE service='google' AND attempted_at=?",
            )
            .bind(now, report.state, report.evidence, now)
            .run();
    } catch (e) {
        const state = e instanceof ProviderError ? e.state : "delayed";
        await db
            .prepare(
                "UPDATE search_sync SET state=?,next_at=? WHERE service='google' AND attempted_at=?",
            )
            .bind(
                state,
                sqlTime(
                    ms +
                        1000 *
                            (state === "quota"
                                ? 86400
                                : state === "denied"
                                  ? 21600
                                  : 1800),
                ),
                now,
            )
            .run();
    }
}
