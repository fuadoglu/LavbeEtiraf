import type { ReaderContext } from "./grants";
import { visibleAs, type Language } from "./data";
import type { Settings } from "./ads-check";
import { publisher, analyticsBlock } from "./ads-check";
import { localEnabled } from "./local-counts";

export async function serviceStatus(
    c: ReaderContext,
    l: Language,
    site: string,
    settings: Settings,
    period: string,
    locale: string,
    details: boolean,
) {
    const db = c.env.DB,
        now = c.get("now"),
        g = l.growth,
        t = l.telemetry,
        e = l.evidence;
    const [sync, queue, sources, devices, visits, checks] = await db.batch<
        Record<string, string | number | null>
    >([
        db.prepare(
            "SELECT state,attempted_at,last_success,next_at,json_extract(evidence,'$.downloaded') downloaded,json_extract(evidence,'$.errors') errors FROM search_sync WHERE service='google'",
        ),
        db
            .prepare(
                "SELECT attempted_at,completed_at,next_attempt_at,last_issue,(SELECT response_code FROM discovery_outbox WHERE last_attempt_at=attempted_at ORDER BY id DESC LIMIT 1) code FROM discovery_tasks WHERE task='indexnow' AND site_key=?",
            )
            .bind(site),
        db
            .prepare(
                "SELECT (SELECT max(updated_at) FROM growth_performance WHERE site_key=?) perf,(SELECT max(observed_at) FROM growth_observations WHERE site_key=? AND engine='bing') bing,(SELECT max(ads_updated_at) FROM growth_months) ads,(SELECT count(*) FROM stories s WHERE " +
                    visibleAs("s") +
                    " AND s.reviews_open=1) opened",
            )
            .bind(site, site, now),
        db
            .prepare(
                "SELECT device,sum(impressions) impressions,sum(clicks) clicks,sum(impressions*position)/nullif(sum(impressions),0) pos FROM search_devices WHERE day BETWEEN ? AND ? AND (?='' OR locale=?) GROUP BY device",
            )
            .bind(period + "-01", period + "-31", locale, locale),
        db
            .prepare(
                "SELECT surface,sum(responses) n,max(day) latest FROM reader_daily WHERE day BETWEEN ? AND ? AND (?='' OR locale=?) GROUP BY surface",
            )
            .bind(period + "-01", period + "-31", locale, locale),
        details
            ? db
                  .prepare(
                      "SELECT i.*,s.locale FROM search_samples i JOIN stories s ON s.id=i.story AND s.visibility_version=i.version AND coalesce(s.public_revision,0)=i.revision WHERE " +
                          visibleAs("s") +
                          " AND (?='' OR s.locale=?) AND i.checked_at>=max(s.published_at,coalesce(s.public_updated_at,s.published_at)) ORDER BY checked_at DESC LIMIT 12",
                  )
                  .bind(now, locale, locale)
            : db.prepare("SELECT 1 WHERE 0"),
    ]);
    const google = sync!.results[0],
        job = queue!.results[0],
        facts = sources!.results[0]!,
        live = c.env.SERVICES;
    const value = (x: unknown) => (x == null ? g.unknown : String(x));
    const state = !live?.gsc
        ? t.disconnected
        : google?.state === "denied"
          ? t.denied
          : google?.state === "quota"
            ? e.quota
            : google?.state === "delayed" ||
                (google?.next_at && String(google.next_at) < now)
              ? t.delayed
              : google?.state === "data"
                ? t.data
                : t.partial;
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
    return (
        <section
            class="moderation-panel growth-panel"
            id="sources"
            tabindex={-1}
            data-service-status=""
        >
            <h2>{t.sources} · UTC</h2>
            <dl class="growth-stats">
                {row("Google Search Console", state)}
                {row(g.updated, google?.last_success)}
                {row(t.next, google?.next_at)}
                {row(e.sitemap, google?.downloaded)}
                {row(g.sitemap_errors, google?.errors)}
                {row("Search Analytics · PT", facts.perf)}
                {row("Bing · CSV", facts.bing ?? t.disconnected)}
                {row("IndexNow", queueState)}
                {row("HTTP", job?.code)}
                {row(e.observed_at, job?.attempted_at)}
                {row(t.next, job?.next_attempt_at)}
                {row(
                    "GA4",
                    analyticsBlock(c, settings) ? t.unmeasured : t.partial,
                )}
                {row(g.form, facts.opened)}
                {row(
                    "ads.txt",
                    publisher(settings)
                        ? l.moderation.workspace_enabled
                        : l.moderation.workspace_disabled,
                )}
                {row(
                    "AdSense · " + t.ad,
                    !live?.ads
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
                        {row("canonical", r.declared)}
                        {row("Google canonical", r.selected)}
                        {row(e.sitemap, r.in_sitemap)}
                        {row(e.observed_at + " (h)", r.window_hours)}
                    </dl>
                </details>
            ))}
        </section>
    );
}
