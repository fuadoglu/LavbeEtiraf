import { currentDevices } from "./search-snapshot";
import { analyticsDiagnostic, events, minutes } from "./analytics-report";
import { Pagination } from "./search-page";
import catalog from "../.generated/catalog.json";
import legacy from "../.generated/legacy.json";
import {
    flag,
    searchHealth,
    searchJobsSql,
    searchReport,
} from "./search-report";
import type { ReaderContext } from "./grants";
import { languages, visibleAs, type Language } from "./data";
import type { Settings } from "./ads-check";
import type { ApprovalScope } from "./measurement-regions";
import { publisher, analyticsBlock } from "./ads-check";
import {
    deliveryReportEnabled,
    localEnabled,
    responseLimit,
} from "./local-counts";

export async function serviceStatus(
    c: ReaderContext,
    l: Language,
    site: string,
    settings: Settings,
    period: string,
    locale: string,
    details: boolean,
    q: Record<string, string>,
) {
    const db = c.env.DB,
        now = c.get("now"),
        g = l.growth,
        t = l.telemetry,
        e = l.evidence;
    const [
        sync,
        queue,
        sources,
        devices,
        visits,
        checks,
        analytics,
        deliveries,
    ] = await db.batch<Record<string, string | number | null>>([
        db.prepare(searchJobsSql),
        db
            .prepare(
                "SELECT attempted_at,completed_at,next_attempt_at,last_issue,(SELECT response_code FROM discovery_outbox WHERE last_attempt_at=attempted_at ORDER BY id DESC LIMIT 1) code FROM discovery_tasks WHERE task='indexnow' AND site_key=?",
            )
            .bind(site),
        db
            .prepare(
                "SELECT (SELECT coalesce(sum(responses),0) FROM reader_daily WHERE day=?) today,(SELECT max(updated_at) FROM growth_performance WHERE site_key=?) perf,(SELECT max(observed_at) FROM growth_observations WHERE site_key=? AND engine='bing') bing,(SELECT max(ads_updated_at) FROM growth_months) ads,(SELECT count(*) FROM stories s WHERE " +
                    visibleAs("s") +
                    " AND s.reviews_open=1) opened",
            )
            .bind(now.slice(0, 10), site, site, now),
        db
            .prepare(
                "SELECT device,sum(impressions) impressions,sum(clicks) clicks,sum(impressions*position)/nullif(sum(impressions),0) pos FROM " +
                    currentDevices +
                    " WHERE day BETWEEN ? AND ? AND (?='' OR locale=?) AND (?='' OR device=?) AND (?='' OR country=?) GROUP BY device",
            )
            .bind(
                period + "-01",
                period + "-31",
                locale,
                locale,
                q.device || "",
                q.device || "",
                q.country || "",
                q.country || "",
            ),
        db
            .prepare(
                "SELECT surface,sum(responses) n,max(day) latest FROM reader_daily WHERE day BETWEEN ? AND ? AND (?='' OR locale=?) GROUP BY surface",
            )
            .bind(period + "-01", period + "-31", locale, locale),
        details
            ? db
                  .prepare(
                      "SELECT i.*,s.locale,s.public_id,max(s.published_at,coalesce(s.public_updated_at,s.published_at)) changed FROM search_samples i JOIN stories s ON s.id=i.story AND s.visibility_version=i.version AND coalesce(s.public_revision,0)=i.revision WHERE " +
                          visibleAs("s") +
                          " AND (?='' OR s.locale=?) AND i.checked_at>=max(s.published_at,coalesce(s.public_updated_at,s.published_at)) AND i.checked_at<=? ORDER BY checked_at DESC LIMIT 12",
                  )
                  .bind(now, locale, locale, now)
            : db.prepare("SELECT 1 WHERE 0"),
        db
            .prepare(
                "SELECT state,attempted_at,next_at,last_success,json_extract(evidence,'$.positive') positive," +
                    "json_extract(evidence,'$.diagnostic.stage') stage,json_extract(evidence,'$.diagnostic.http') http,json_extract(evidence,'$.diagnostic.code') code," +
                    "json_extract(evidence,'$.diagnostic.quotaLimit') quotaLimit," +
                    events
                        .map(
                            (k) =>
                                "json_extract(evidence,'$.counts." +
                                k +
                                "') AS " +
                                k,
                        )
                        .join(",") +
                    " FROM search_sync WHERE service='ga4' AND json_extract(evidence,'$.version')=?",
            )
            .bind(settings.lock_version),
        deliveryReportEnabled(c)
            ? db
                  .prepare(
                      "SELECT day,sum(home+topic+subtopic+story) total," +
                          "sum(home) FILTER(WHERE ?1='' OR locale=?1) home," +
                          "sum(topic) FILTER(WHERE ?1='' OR locale=?1) topic," +
                          "sum(subtopic) FILTER(WHERE ?1='' OR locale=?1) subtopic," +
                          "sum(story) FILTER(WHERE ?1='' OR locale=?1) story " +
                          "FROM delivery_daily WHERE day BETWEEN ?2 AND ?3 GROUP BY day ORDER BY day DESC",
                  )
                  .bind(locale, period + "-01", period + "-31")
            : db.prepare("SELECT 1 WHERE 0"),
    ]);
    const job = queue!.results[0],
        facts = sources!.results[0]!,
        live = c.env.SERVICES,
        search = searchHealth(sync!.results, l, now, !!live?.gsc);
    const value = (x: unknown) => (x == null ? g.unknown : String(x));
    const coverage = (scope: ApprovalScope) =>
        scope === "all"
            ? g.all_countries
            : (scope?.join(", ") ?? l.moderation.workspace_disabled);
    const size = catalog.staff.pageSize;
    const last = Math.ceil(legacy.length / size);
    const current = Math.min(last, Number(q.legacy_page || 1));
    const entries = legacy.slice((current - 1) * size, current * size);
    const block = analyticsBlock(c, settings);
    const ga = !block && live?.ga4Report ? analytics!.results[0] : undefined;
    const issue =
        ga && ga.state !== "data" && ga.state !== "empty"
            ? analyticsDiagnostic(ga.stage, ga.http, ga.code, ga.quotaLimit)
            : null;
    const fresh =
        ga &&
        String(ga.next_at) >= now &&
        (ga.state === "data" || ga.state === "empty");
    const gaState = block
        ? t.unmeasured
        : !live?.ga4Report
          ? t.disconnected
          : !ga
            ? t.unconfirmed
            : ga.state === "denied" || ga.state === "unauthorized"
              ? t.denied
              : ga.state === "quota"
                ? e.quota
                : ga.state === "secret" ||
                    ga.state === "request" ||
                    ga.state === "upstream"
                  ? g.failed
                  : !fresh
                    ? t.delayed
                    : ga.state === "data"
                      ? t.data
                      : 0;
    const windowLabel = new Intl.NumberFormat(l.code, {
        style: "unit",
        unit: "minute",
    }).format(minutes);
    const queueState = !live?.indexnow
        ? t.disconnected
        : job?.last_issue === "quota"
          ? e.quota
          : job?.last_issue === "denied"
            ? t.denied
            : job?.last_issue
              ? t.delayed
              : job?.completed_at
                ? t.data
                : g.unknown;
    const row = (name: string, v: unknown) => (
        <div>
            <dt>{name}</dt>
            <dd>{value(v)}</dd>
        </div>
    );
    const surfaces = ["home", "topic", "subtopic", "story"] as const;
    const days = deliveries!.results;
    const filtered = days.filter((day) => day.home != null);
    const totals = surfaces.map((key) =>
        filtered.reduce((sum, r) => sum + Number(r[key]), 0),
    );
    const clipped = days.some((day) => Number(day.total) >= responseLimit);
    const today = days.find((day) => day.day === now.slice(0, 10));
    const dayTotal = (day: (typeof days)[number]) =>
        surfaces.reduce((sum, key) => sum + Number(day[key]), 0);
    const format = new Intl.NumberFormat(l.code);
    return (
        <section
            class="moderation-panel growth-panel"
            id="sources"
            tabindex={-1}
            data-service-status=""
        >
            <h2>{t.sources} · UTC</h2>
            <dl class="growth-stats">
                {live?.scopes && (
                    <>
                        {row(
                            t.delivery + " · " + g.country,
                            coverage(live.scopes.delivery),
                        )}
                        {row(
                            "GA4 Advanced · " + g.country,
                            coverage(live.scopes.advanced),
                        )}
                        {row(
                            "AdSense · " + g.country,
                            coverage(live.scopes.ads),
                        )}
                    </>
                )}
                {row(g.search_console, search.status)}
                {row(
                    l.panel.last_success + " · sites.list",
                    search.google.job?.last_success,
                )}
                {live?.gsc && row(t.next, search.google.job?.next_at)}
                {search.reports.map((report) =>
                    row(report.title, report.status),
                )}
                {row(g.sitemap_downloaded, search.sitemap.current?.downloaded)}
                {row(g.sitemap_errors, search.sitemap.current?.errors)}
                {row("Search Analytics · API / CSV · UTC", facts.perf)}
                {row("Bing · CSV", facts.bing ?? t.disconnected)}
                {row("IndexNow", queueState)}
                {row("HTTP", job?.code)}
                {row(e.observed_at, job?.attempted_at)}
                {row(t.next, job?.next_attempt_at)}
                {row("GA4 · Realtime · " + windowLabel, gaState)}
                {issue &&
                    row(
                        "GA4 · " + e.problem,
                        [
                            issue.stage === "oauth"
                                ? "OAuth 2.0"
                                : "Analytics Data API · runRealtimeReport",
                            issue.http && "HTTP " + issue.http,
                            issue.code,
                            issue.quotaLimit,
                            ga?.attempted_at,
                        ]
                            .filter(Boolean)
                            .join(" · "),
                    )}
                {row(
                    "Google Analytics · " + l.moderation.settings_title,
                    block === "invalid"
                        ? g.invalid
                        : block === "workspace_disabled"
                          ? l.moderation.workspace_disabled
                          : block === "environment"
                            ? t.disconnected
                            : l.moderation.workspace_enabled,
                )}
                {row("GA4 · " + g.updated, ga?.last_success)}
                {ga?.positive &&
                    row("GA4 · " + t.data + " · " + e.observed_at, ga.positive)}
                {ga && row("GA4 · " + t.next, ga.next_at)}
                {fresh &&
                    events.map((k) => row(k + " · " + windowLabel, ga[k]))}
                {row(g.form, facts.opened)}
                {localEnabled(c) &&
                    row(
                        l.placements.traffic +
                            " · " +
                            now.slice(0, 10) +
                            " UTC",
                        facts.today +
                            " / " +
                            responseLimit +
                            (Number(facts.today) >= responseLimit
                                ? " · " + e.limited
                                : ""),
                    )}
                {row(
                    "ads.txt",
                    publisher(settings)
                        ? l.moderation.workspace_enabled
                        : l.moderation.workspace_disabled,
                )}
                {row(
                    "AdSense · " + l.moderation.settings_title,
                    settings.ads_enabled
                        ? l.moderation.workspace_enabled
                        : l.moderation.workspace_disabled,
                )}
                {row(
                    "AdSense · " + t.ad,
                    !live?.ads && !live?.scopes?.ads
                        ? t.disconnected
                        : settings.ads_enabled
                          ? t.partial
                          : g.ads,
                )}
                {row("AdSense · CSV", facts.ads ?? t.unmeasured)}
                {row(
                    l.placements.traffic,
                    localEnabled(c)
                        ? visits!.results.length
                            ? t.data
                            : g.unknown
                        : t.unmeasured,
                )}
            </dl>
            <p class="field-description">{t.coverage}</p>
            <details>
                <summary>GA4 · {e.details}</summary>
                <p>
                    {[
                        l.placements.home,
                        l.placements.topic,
                        e.subtopics,
                        l.placements.story,
                    ].join(" · ")}
                </p>
                <p>
                    {t.active} · active_read_15s · story_end_visible ·
                    next_confession · locale_change
                </p>
                <p>
                    {t.unmeasured} · no_consent · privacy_signal ·
                    private_surface · unsafe_parameters · invalid_config ·
                    disabled · check_failed
                </p>
                <a
                    href="https://analytics.google.com/analytics/web/"
                    rel="noreferrer"
                >
                    Google Analytics · Realtime
                </a>
            </details>
            {deliveryReportEnabled(c) && (
                <section data-delivery-report="">
                    <h3>
                        {t.delivery} · {period} {locale}
                    </h3>
                    <p class="field-description">{t.delivery_note}</p>
                    <dl class="growth-stats">
                        {row(
                            period + " · UTC",
                            filtered.length
                                ? format.format(
                                      totals.reduce((a, b) => a + b, 0),
                                  )
                                : t.unmeasured,
                        )}
                        {period === now.slice(0, 7) &&
                            row(
                                now.slice(0, 10) + " · UTC",
                                today?.home != null
                                    ? format.format(dayTotal(today))
                                    : t.unmeasured,
                            )}
                        {surfaces.map((key, i) =>
                            row(
                                key === "subtopic"
                                    ? e.subtopics
                                    : l.placements[key],
                                filtered.length
                                    ? format.format(totals[i]!)
                                    : t.unmeasured,
                            ),
                        )}
                    </dl>
                    {clipped && (
                        <p role="status">
                            {e.limited} · {format.format(responseLimit)} / UTC
                        </p>
                    )}
                    {filtered.length > 0 && (
                        <details>
                            <summary>{t.delivery} · UTC</summary>
                            <dl class="growth-stats">
                                {filtered.map((day) =>
                                    row(
                                        String(day.day),
                                        format.format(dayTotal(day)) +
                                            (Number(day.total) >= responseLimit
                                                ? " · " + e.limited
                                                : ""),
                                    ),
                                )}
                            </dl>
                        </details>
                    )}
                </section>
            )}
            {visits!.results.length > 0 && (
                <h3>
                    {l.placements.traffic} · {period} {locale}
                </h3>
            )}
            {visits!.results.length > 0 && (
                <dl class="growth-stats">
                    {visits!.results.map((r) =>
                        row(
                            (r.surface === "subtopic"
                                ? e.subtopics
                                : l.placements[
                                      r.surface as "home" | "topic" | "story"
                                  ]) +
                                " · " +
                                r.latest,
                            r.n,
                        ),
                    )}
                </dl>
            )}
            {await searchReport(c, l, period, q, search)}
            <details
                data-legacy-inventory=""
                id="legacy"
                open={!!q.legacy_page}
            >
                <summary>
                    {t.legacy} · {legacy[0]?.evidence_date} · {legacy.length}
                </summary>
                <p class="field-description">{e.note}</p>
                {Array.from(new Set(entries.map((r) => r.final_status))).map(
                    (status) => (
                        <details>
                            <summary>
                                HTTP {status} ·{" "}
                                {
                                    entries.filter(
                                        (r) => r.final_status === status,
                                    ).length
                                }
                            </summary>
                            {entries
                                .filter((r) => r.final_status === status)
                                .map((r) => (
                                    <details>
                                        <summary>
                                            {r.old_url} · HTTP {r.before_status}{" "}
                                            → {r.final_status}
                                        </summary>
                                        <dl class="growth-stats">
                                            {row(t.checked, r.checked_at)}
                                            {row(
                                                "Location",
                                                r.initial_location || null,
                                            )}
                                            {row("HTTP →", r.hops)}
                                            {row("URL", r.target_url || null)}
                                            {row(
                                                "canonical",
                                                r.final_canonical || null,
                                            )}
                                            {row("robots", r.robots || null)}
                                            {row(
                                                "Google canonical",
                                                r.google_canonical || null,
                                            )}
                                            {row(
                                                e.crawled,
                                                r.last_crawl || null,
                                            )}
                                            {row(
                                                e.issues,
                                                r.owner === "Mail"
                                                    ? "Mail · " +
                                                          e.service_error
                                                    : r.hops === "2"
                                                      ? e.wrong_canonical
                                                      : r.final_status === "404"
                                                        ? e.unavailable
                                                        : t.next,
                                            )}
                                        </dl>
                                    </details>
                                ))}
                        </details>
                    ),
                )}
                <Pagination
                    l={l}
                    page={current}
                    last={last}
                    href={(n) =>
                        "?" +
                        new URLSearchParams({ ...q, legacy_page: String(n) }) +
                        "#legacy"
                    }
                />
            </details>
            {devices!.results.map((r) => (
                <details>
                    <summary>
                        {String(r.device)} · {period}
                    </summary>
                    <dl class="growth-stats">
                        {row(g.impressions, r.impressions)}
                        {row(g.clicks, r.clicks)}
                        {row(
                            "CTR",
                            r.impressions
                                ? (
                                      (100 * Number(r.clicks)) /
                                      Number(r.impressions)
                                  ).toFixed(2) + "%"
                                : null,
                        )}
                        {row(
                            e.position,
                            r.pos == null ? null : Number(r.pos).toFixed(2),
                        )}
                    </dl>
                </details>
            ))}
            {checks!.results.map((r) => (
                <details>
                    <summary>
                        {value(r.locale)} · {value(r.checked_at)} ·{" "}
                        {value(r.verdict)}
                    </summary>
                    <dl class="growth-stats">
                        {row(e.signal, r.diagnosis)}
                        {row(e.problem, r.coverage)}
                        {row("robots", r.robots)}
                        {row("indexingState", r.indexing_state)}
                        {row("pageFetchState", r.fetch_state)}
                        {row(e.crawled, r.last_crawl)}
                        {r.last_crawl &&
                            String(r.last_crawl) < String(r.changed) &&
                            row(t.stale, r.changed)}
                        <div>
                            <dt>HTTP · {t.unconfirmed}</dt>
                            <dd>
                                <a
                                    rel="noreferrer"
                                    href={
                                        "/" +
                                        languages.find(
                                            (x) => x.code === r.locale,
                                        )?.segment +
                                        "/confession/" +
                                        r.public_id
                                    }
                                >
                                    {r.public_id}
                                </a>
                            </dd>
                        </div>
                        {row("canonical", r.declared)}
                        {row("Google canonical", r.selected)}
                        {row(g.sitemap_reference, flag(l, r.in_sitemap))}
                        {row(e.observed_at + " (h)", r.window_hours)}
                    </dl>
                </details>
            ))}
        </section>
    );
}
