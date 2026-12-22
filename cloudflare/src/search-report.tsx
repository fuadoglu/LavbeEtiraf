import { languages, visibleAs, type Language } from "./data";
import { productionOrigin } from "./workspace-runtime";
import type { ReaderContext } from "./grants";
import catalog from "../.generated/catalog.json";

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
    const [jobs, dates, regions, parts, coverage] = await db.batch<Row>([
        db.prepare(
            "SELECT service,state,attempted_at,last_success,next_at,json_extract(evidence,'$.scope') scope,json_extract(evidence,'$.last') last,json_extract(evidence,'$.days') days,json_extract(evidence,'$.locale') locale,json_extract(evidence,'$.localeDays') localeDays,json_extract(evidence,'$.warnings') warnings,json_extract(evidence,'$.submitted') submitted,json_extract(evidence,'$.pending') pending FROM search_sync WHERE service IN('google','sitemap','performance','inspection')",
        ),
        db
            .prepare(
                "SELECT scope,day,clicks,impressions,position,updated_at FROM search_daily WHERE scope IN(?,?,?,?) AND day BETWEEN ? AND ? AND updated_at<=? ORDER BY day DESC",
            )
            .bind(property, productionOrigin + "/", "host", language, ...range),
        db
            .prepare(
                "SELECT DISTINCT country FROM search_devices WHERE day BETWEEN ? AND ? AND updated_at<=? AND (?='' OR locale=?) ORDER BY country LIMIT 300",
            )
            .bind(...range, language, language),
        db
            .prepare(
                "SELECT day,sum(clicks) clicks,sum(impressions) impressions,sum(impressions*position)/nullif(sum(impressions),0) position,max(updated_at) updated_at FROM search_devices WHERE day BETWEEN ? AND ? AND updated_at<=? AND (?='' OR locale=?) AND (?='' OR country=?) AND (?='' OR device=?) GROUP BY day ORDER BY day DESC",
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
    const google = jobs!.results.find((j) => j.service === "google");
    const count = coverage!.results[0]!;
    const scope =
        google?.scope === property
            ? property
            : google?.scope === productionOrigin + "/"
              ? productionOrigin + "/"
              : null;
    const field = (label: string, value: unknown) => (
        <div>
            <dt>{label}</dt>
            <dd>{String(value ?? g.unknown)}</dd>
        </div>
    );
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
    const label = {
        google: "sites.list",
        inspection: "URL Inspection",
        sitemap: e.sitemap,
        performance: "Search Analytics",
    };
    return (
        <section data-search-report="">
            <h3>
                <a
                    href="https://search.google.com/search-console"
                    rel="noreferrer"
                >
                    Google Search Console
                </a>{" "}
                · {scope ?? (c.env.SERVICES?.gsc ? g.unknown : t.disconnected)}
            </h3>
            {scope === productionOrigin + "/" && (
                <p>{t.unmeasured} · www · mail · HTTP</p>
            )}
            <details>
                <summary>{g.jobs} · UTC</summary>
                {Object.entries(label).map(([key, title]) => {
                    const job = jobs!.results.find((j) => j.service === key);
                    return (
                        <article>
                            <strong>
                                {title} ·{" "}
                                {!c.env.SERVICES?.gsc
                                    ? t.disconnected
                                    : job?.state === "data"
                                      ? t.data
                                      : job?.state === "quota"
                                        ? e.quota
                                        : job?.state === "denied"
                                          ? t.denied
                                          : (job?.state ?? g.unknown)}
                            </strong>
                            <dl class="growth-stats">
                                {field(e.observed_at, job?.attempted_at)}
                                {field(g.updated, job?.last_success)}
                                {field(t.next, job?.next_at)}
                                {job?.next_at &&
                                    String(job.next_at) < now &&
                                    field(t.delayed, job.next_at)}
                                {key === "google" &&
                                    field(
                                        e.threshold,
                                        catalog.discoveryJobs.inspectionLimit +
                                            " / UTC",
                                    )}
                                {key === "performance" && (
                                    <>
                                        {field("PT · web · final", job?.last)}
                                        {field(
                                            e.daily,
                                            job?.days == null
                                                ? null
                                                : job.days + " / 28",
                                        )}
                                        {field(g.language, job?.locale)}
                                        {field(e.daily, job?.localeDays)}
                                    </>
                                )}
                                {key === "sitemap" && (
                                    <>
                                        {field("warnings", job?.warnings)}
                                        {field(g.pending, job?.pending)}
                                        {field(e.sitemap, job?.submitted)}
                                    </>
                                )}
                            </dl>
                        </article>
                    );
                })}
            </details>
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
                    {g.language}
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
