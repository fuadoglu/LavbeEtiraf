import { currentDevices } from "./search-snapshot";
import { languages, visibleAs, type Language } from "./data";
import { productionOrigin } from "./workspace-runtime";
import type { ReaderContext } from "./grants";
import { discoverScope, inspectionLimit } from "./search-console";

type Row = Record<string, string | number | null>;
type Filters = {
    country?: string;
    device?: string;
    language?: string;
    month?: string;
    details?: string;
};
const property = "sc-domain:" + new URL(productionOrigin).hostname;
const devices = ["DESKTOP", "MOBILE", "TABLET"];
// The overview and drill-down share one snapshot, even if a cron run
// completes while the rest of the dashboard is loading.
export const searchJobsSql = `SELECT service,state,attempted_at,last_success,next_at,
    json_extract(evidence,'$.scope') scope,json_extract(evidence,'$.last') last,
    json_extract(evidence,'$.days') days,json_extract(evidence,'$.locale') locale,
    json_extract(evidence,'$.hostDays') hostDays,json_extract(evidence,'$.localeDays') localeDays,
    json_extract(evidence,'$.rows') breakdownRows,json_extract(evidence,'$.coveredDays') coveredDays,
    json_extract(evidence,'$.impressionDays') impressionDays,json_extract(evidence,'$.missingDetails') missingDetails,
    json_extract(evidence,'$.warnings') warnings,
    json_extract(evidence,'$.submitted') submitted,json_extract(evidence,'$.pending') pending,
    json_extract(evidence,'$.downloaded') downloaded,json_extract(evidence,'$.errors') errors,
    json_extract(evidence,'$.sampled') sampled, json_extract(evidence,'$.from') first_day
    FROM search_sync WHERE service IN('google','sitemap','performance','inspection','discover')`;

export function searchHealth(
    rows: Row[],
    l: Language,
    now: string,
    connected: boolean,
) {
    const g = l.growth,
        t = l.telemetry;
    const account = rows.find((j) => j.service === "google");
    const scope =
        account?.scope === property || account?.scope === productionOrigin + "/"
            ? String(account.scope)
            : null;
    function report(key: string, title: string) {
        const job = rows.find((j) => j.service === key);
        // On errors the bridge retains the last successful evidence. Never
        // display it as a fresh response from this run or another property.
        const current =
            connected &&
            scope &&
            job?.scope === scope &&
            job.last_success === job.attempted_at &&
            String(job.next_at) >= now &&
            (job.state === "data" || job.state === "partial")
                ? job
                : undefined;
        const healthy =
            current?.state === "data" &&
            (key !== "sitemap" || !!current.downloaded);
        function label() {
            if (!connected) return t.disconnected;
            if (!job) return g.unknown;
            if (job.state === "denied" || job.state === "unauthorized")
                return t.denied;
            if (job.state === "quota") return l.evidence.quota;
            if (job.state === "secret") return g.invalid;
            if (job.state === "delayed" || job.state === "timeout")
                return t.delayed;
            if (job.state !== "data" && job.state !== "partial")
                return g.failed;
            if (String(job.next_at) < now) return t.delayed;
            if (!current) return t.unconfirmed;
            if (!healthy) return t.partial;
            if (key === "inspection" && job.sampled === 0)
                return g.inspection_idle;
            return t.data;
        }
        return { key, title, job, current, healthy, status: label() };
    }
    const google = report("google", "sites.list");
    const sitemap = report("sitemap", g.search_sitemap);
    const performance = report("performance", "Search Analytics");
    const inspection = report("inspection", "URL Inspection");
    const reports = [sitemap, performance, inspection];
    // Discover is optional, with a separate schedule and disclosure threshold.
    const discover = report("discover", "Google Discover");
    const status =
        google.healthy && reports.some((r) => !r.healthy)
            ? t.partial
            : google.status;
    return { google, sitemap, reports, discover, scope, status };
}

export function flag(l: Language, value: unknown) {
    return value === 1
        ? l.growth.yes
        : value === 0
          ? l.growth.no
          : l.growth.unknown;
}

export function summary(rows: Row[]) {
    const impressions = rows.reduce((n, r) => n + Number(r.impressions), 0);
    const clicks = rows.reduce((n, r) => n + Number(r.clicks), 0);
    const sum = rows.reduce(
        (n, r) => n + Number(r.impressions) * Number(r.position),
        0,
    );
    return {
        impressions,
        clicks,
        ctr: impressions ? (100 * clicks) / impressions : null,
        position:
            impressions &&
            !rows.some((r) => r.position == null && r.impressions)
                ? sum / impressions
                : null,
    };
}
export async function searchReport(
    c: ReaderContext,
    l: Language,
    period: string,
    q: Filters,
    health: ReturnType<typeof searchHealth>,
) {
    const db = c.env.DB,
        now = c.get("now"),
        g = l.growth,
        e = l.evidence,
        t = l.telemetry;
    const language = q.language || "",
        country = q.country || "",
        device = q.device || "";
    const range = [period + "-01", period + "-31", now];
    const [dates, regions, parts, coverage] = await db.batch<Row>([
        db
            .prepare(
                "SELECT scope,day,clicks,impressions,position,updated_at FROM search_daily WHERE scope IN(?,?,?,?) AND day BETWEEN ? AND ? AND updated_at<=? ORDER BY day DESC",
            )
            .bind(property, productionOrigin + "/", "host", language, ...range),
        db
            .prepare(
                "SELECT DISTINCT country FROM " +
                    currentDevices +
                    " WHERE day BETWEEN ? AND ? AND updated_at<=? AND (?='' OR locale=?) ORDER BY country LIMIT 300",
            )
            .bind(...range, language, language),
        db
            .prepare(
                "SELECT day,sum(clicks) clicks,sum(impressions) impressions,sum(impressions*position)/nullif(sum(impressions),0) position,max(updated_at) updated_at FROM " +
                    currentDevices +
                    " WHERE day BETWEEN ? AND ? AND updated_at<=? AND (?='' OR locale=?) AND (?='' OR country=?) AND (?='' OR device=?) GROUP BY day ORDER BY day DESC",
            )
            .bind(
                ...range,
                language,
                language,
                country,
                country,
                device,
                device,
            ),
        db
            .prepare(
                "WITH eligible AS(SELECT s.id, (SELECT i.diagnosis FROM search_samples i WHERE i.story=s.id AND i.version=s.visibility_version AND i.revision=coalesce(s.public_revision,0) AND i.checked_at BETWEEN max(s.published_at,coalesce(s.public_updated_at,s.published_at)) AND ? ORDER BY i.checked_at DESC LIMIT 1) diagnosis FROM stories s WHERE " +
                    visibleAs("s") +
                    (language ? " AND s.locale=?" : "") +
                    ") SELECT count(*) n,count(diagnosis) checked,sum(diagnosis='indexed') indexed_count FROM eligible",
            )
            .bind(now, now, ...(language ? [language] : [])),
    ]);
    const count = coverage!.results[0]!;
    const { google, scope, reports, discover } = health;
    const snapshot =
        google.healthy &&
        scope &&
        discover.job?.scope === scope &&
        discover.job.last_success &&
        String(discover.job.last_success) <= now
            ? discover.job
            : undefined;
    const points =
        snapshot && scope && snapshot.days
            ? (
                  await db
                      .prepare(
                          "SELECT day,clicks,impressions FROM search_daily WHERE scope=? AND day BETWEEN ? AND ? AND updated_at=? ORDER BY day DESC LIMIT 28",
                      )
                      .bind(
                          discoverScope(scope),
                          snapshot.first_day,
                          snapshot.last,
                          snapshot.last_success,
                      )
                      .all<Row>()
              ).results
            : [];
    const intact = snapshot && points.length === snapshot.days;
    const clicks = points.reduce((n, r) => n + Number(r.clicks), 0);
    const impressions = points.reduce((n, r) => n + Number(r.impressions), 0);
    const field = (label: string, value: unknown) => (
        <div>
            <dt>{label}</dt>
            <dd>{String(value ?? g.unknown)}</dd>
        </div>
    );
    const days = (n: unknown, total: unknown = 28) =>
        typeof n === "number" && typeof total === "number" && total > 0
            ? n + " / " + total
            : null;
    const breakdown = t.device + " / " + g.country;
    const measures = (rows: Row[]) => {
        const total = summary(rows);
        return (
            <dl class="growth-stats">
                {field(g.clicks, total.clicks)}
                {field(g.impressions, total.impressions)}
                {field(
                    "CTR",
                    total.ctr === null ? null : total.ctr.toFixed(2) + "%",
                )}
                {field(e.position, total.position?.toFixed(2))}
            </dl>
        );
    };
    const series = (name: string, rows: Row[]) => (
        <details data-search-series={name}>
            <summary>
                {name} · {period} · PT ·{" "}
                {rows.length ? rows.length + " " + e.daily : g.unknown}
            </summary>
            {rows.length ? (
                <>
                    {measures(rows)}
                    {rows.map((r) => (
                        <details>
                            <summary>
                                {r.day} · {g.clicks} {r.clicks} ·{" "}
                                {g.impressions} {r.impressions}
                            </summary>
                            {measures([r])}
                            <p>
                                {g.updated} · {r.updated_at} UTC
                            </p>
                        </details>
                    ))}
                </>
            ) : (
                <p>{e.empty}</p>
            )}
        </details>
    );
    return (
        <section data-search-report="">
            <h3>
                <a
                    href="https://search.google.com/search-console"
                    rel="noreferrer"
                >
                    Google Search Console
                </a>{" "}
                · {google.healthy ? scope : google.status}
            </h3>
            {google.healthy && scope === productionOrigin + "/" && (
                <p>{t.unmeasured} · www · mail · HTTP</p>
            )}
            <details>
                <summary>{g.jobs} · UTC</summary>
                {[google, ...reports].map(
                    ({ key, title, job, current, status }) => {
                        return (
                            <article data-search-job={key}>
                                <strong>
                                    {title} · {status}
                                </strong>
                                <dl class="growth-stats">
                                    {field(e.observed_at, job?.attempted_at)}
                                    {field(
                                        l.panel.last_success,
                                        job?.last_success,
                                    )}
                                    {c.env.SERVICES?.gsc &&
                                        field(t.next, job?.next_at)}
                                    {key === "google" &&
                                        field(
                                            e.threshold,
                                            inspectionLimit + " / UTC",
                                        )}
                                    {key === "performance" && current && (
                                        <>
                                            {field(
                                                "PT · web · final",
                                                current.last,
                                            )}
                                            {field(
                                                g.search_property_days,
                                                days(current.days),
                                            )}
                                            {field(
                                                g.search_host_days,
                                                days(current.hostDays),
                                            )}
                                            {field(e.locale, current.locale)}
                                            {field(
                                                g.search_days +
                                                    " · " +
                                                    e.locale,
                                                days(current.localeDays),
                                            )}
                                            {field(
                                                g.search_impression_days,
                                                current.impressionDays,
                                            )}
                                            {field(
                                                g.search_days +
                                                    " · " +
                                                    breakdown,
                                                days(
                                                    current.coveredDays,
                                                    current.localeDays,
                                                ),
                                            )}
                                            {field(
                                                g.search_missing_details,
                                                current.missingDetails,
                                            )}
                                            {field(
                                                g.search_rows +
                                                    " · " +
                                                    breakdown,
                                                current.breakdownRows,
                                            )}
                                        </>
                                    )}
                                    {key === "sitemap" && current && (
                                        <>
                                            {field(
                                                g.sitemap_submitted,
                                                flag(l, current.submitted),
                                            )}
                                            {field(
                                                g.pending,
                                                flag(l, current.pending),
                                            )}
                                            {field(
                                                g.sitemap_warnings,
                                                current.warnings,
                                            )}
                                        </>
                                    )}
                                </dl>
                            </article>
                        );
                    },
                )}
            </details>
            <article data-discover-report="">
                <h4>Google Discover</h4>
                <p>{g.discover_scope}</p>
                {!discover.job ? (
                    <p>{g.discover_off}</p>
                ) : (
                    (!discover.current || !intact) && (
                        <p>
                            {g.discover_unavailable} ·{" "}
                            {google.healthy ? discover.status : google.status}
                        </p>
                    )
                )}
                {snapshot && (
                    <dl class="growth-stats">
                        {field(
                            g.discover_period,
                            snapshot.first_day + " – " + snapshot.last + " PT",
                        )}
                        {field(g.discover_last, snapshot.last_success + " UTC")}
                        {intact && field(g.discover_days, days(points.length))}
                    </dl>
                )}
                {intact &&
                    (!points.length ? (
                        <p>{g.discover_empty}</p>
                    ) : (
                        <>
                            {points.length < 28 && <p>{g.discover_partial}</p>}
                            <dl class="growth-stats">
                                {field(g.clicks, clicks)}
                                {field(g.impressions, impressions)}
                                {field(
                                    "CTR",
                                    impressions
                                        ? (
                                              (100 * clicks) /
                                              impressions
                                          ).toFixed(2) + "%"
                                        : null,
                                )}
                            </dl>
                            <details>
                                <summary>{e.daily} · PT</summary>
                                {points.map((r) => (
                                    <p>
                                        {r.day} · {g.clicks} {r.clicks} ·{" "}
                                        {g.impressions} {r.impressions} · CTR{" "}
                                        {r.impressions
                                            ? (
                                                  (100 * Number(r.clicks)) /
                                                  Number(r.impressions)
                                              ).toFixed(2) + "%"
                                            : g.unknown}
                                    </p>
                                ))}
                            </details>
                        </>
                    ))}
            </article>
            {scope &&
                series(
                    scope + " · web",
                    dates!.results.filter((r) => r.scope === scope),
                )}
            {series(
                productionOrigin + " · page",
                dates!.results.filter((r) => r.scope === "host"),
            )}
            <form
                action="#sources"
                method="get"
                class="workspace-toolbar evidence-filters"
            >
                <label>
                    {g.month}
                    <input type="month" name="month" value={period} />
                </label>
                <label>
                    {e.locale}
                    <select name="language">
                        <option value="">{e.all}</option>
                        {languages.map((v) => (
                            <option
                                value={v.code}
                                selected={language === v.code}
                            >
                                {v.native}
                            </option>
                        ))}
                    </select>
                </label>
                <label>
                    {g.country}
                    <select name="country">
                        <option value="">{e.all}</option>
                        {regions!.results.map((r) => (
                            <option
                                value={String(r.country)}
                                selected={r.country === country}
                            >
                                {r.country}
                            </option>
                        ))}
                    </select>
                </label>
                <label>
                    {t.device}
                    <select name="device">
                        <option value="">{e.all}</option>
                        {devices.map((v) => (
                            <option value={v} selected={v === device}>
                                {v}
                            </option>
                        ))}
                    </select>
                </label>
                <button type="submit" class="button">
                    {e.filter}
                </button>
            </form>
            {language &&
                series(
                    language + " · page",
                    dates!.results.filter((r) => r.scope === language),
                )}
            {series(
                [
                    language || e.all,
                    country || e.all,
                    device || e.all,
                    e.limited,
                ].join(" · "),
                parts!.results,
            )}
            <p class="field-description">{g.country_note}</p>
            <h3>URL Inspection · {language || e.all}</h3>
            <dl class="growth-stats">
                {field(t.checked, count.checked + " / " + count.n)}
                {field(
                    g.indexed_pages,
                    count.checked ? count.indexed_count : null,
                )}
            </dl>
            <p class="field-description">{e.note}</p>
        </section>
    );
}
