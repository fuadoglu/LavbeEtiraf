import { browserProblem } from "./problem";
import { admitted, publicRequest } from "./workspace-runtime";
import { measurementPolicy } from "./public-analytics";
import { adChecks, recordFeed } from "./ads-check";
import { staffRoutes } from "./staff";
import { scheduled, queue } from "./scheduler";
import { operations } from "./probes";
import { bodyLimit } from "hono/body-limit";
import { consent } from "./consent";
import { contextStorage } from "hono/context-storage";
import { appeal } from "./appeal";
import { transfer } from "./transfer";
import { report } from "./report";
import { finishVisit } from "./local-counts";
import { deviceRoutes } from "./device";
import { legal } from "./legal";
import { manifest, isStatic } from "./pwa";
import { monday, valid, query } from "./navigation";
import { localeRoutes } from "./locale";
import { supportRoutes } from "./support";
import { detail } from "./detail";
import { Hono } from "hono";
import catalog from "../.generated/catalog.json";
import {
    subtopicQuery,
    alternates,
    byNewest,
    cardQuery,
    eligible,
    lang,
    visible,
    type Bindings,
    type Story,
} from "./data";
import { csrfToken, protect } from "./session";
import { searchPage } from "./search-page";
import { write } from "./write";
import { sitemapRoutes } from "./sitemap";
import { discoveryRoutes } from "./discovery";
import { Page } from "./view";

type App = { Bindings: Bindings; Variables: { now: string } };
const app = new Hono<App>();
// Only the sealed public entry and local comparison fixture may index pages.
// Keep noindex headers set on private routes in all environments.
app.use("*", async (c, next) => {
    await next();
    if (
        c.env.INDEX_HEADER_MODE !== "compare" &&
        !publicRequest(c.env, new URL(c.req.url).origin)
    ) {
        c.header("X-Robots-Tag", "noindex, nofollow, noarchive");
        c.header("Cache-Control", "private, no-store");
    }
});
app.use("*", async (c, next) => {
    const url = new URL(c.req.url);
    if (
        !c.env.CLOCK ||
        (!admitted(c.env, url.origin) &&
            (c.env.LAB !== "synthetic" ||
                !!c.env.WORKSPACE ||
                !!c.env.PRODUCTION ||
                !["localhost", "127.0.0.1"].includes(url.hostname)))
    )
        return new Response(null, {
            status: 403,
            headers: { "X-Robots-Tag": "noindex", "Cache-Control": "no-store" },
        });
    if (isStatic(url.pathname)) {
        const missing = () =>
            new Response(null, {
                status: 404,
                headers: { "Cache-Control": "private, no-store" },
            });
        if (!c.env.ASSETS || !["GET", "HEAD"].includes(c.req.method))
            return missing();
        const result = await c.env.ASSETS.fetch(
            new Request(url.origin + url.pathname, {
                method: c.req.method,
                redirect: "manual",
            }),
        );
        if (result.status !== 200 || result.headers.has("set-cookie"))
            return missing();
        const headers = new Headers(result.headers);
        headers.set("X-Content-Type-Options", "nosniff");
        headers.set(
            "Cache-Control",
            url.pathname.startsWith("/build/assets/")
                ? "public, max-age=31536000, immutable"
                : "no-cache",
        );
        return new Response(result.body, { headers });
    }
    c.set("now", c.env.CLOCK);
    await next();
    if (!c.res.headers.has("Cache-Control"))
        c.header("Cache-Control", "private, no-store");
    c.header("Referrer-Policy", "no-referrer");
    c.header("Content-Security-Policy", measurementPolicy(c));
    await finishVisit(c);
});
app.get("/:locale/manifest.webmanifest", (c) => {
    const language = lang(c.req.param("locale"));
    if (!language) return c.notFound();
    return c.json(manifest(language, new URL(c.req.url).origin), 200, {
        "Cache-Control": "max-age=" + catalog.manifestTtl + ", public",
    });
});
const privateForm: import("hono").MiddlewareHandler<App> = async (c, next) => {
    c.header("Cache-Control", "private, no-store");
    c.header("X-Robots-Tag", "noindex, nofollow, noarchive");
    await next();
};
app.route("/", operations);
app.route("/", sitemapRoutes);
app.route("/", discoveryRoutes);
app.use("*", contextStorage());
app.use("*", browserProblem);
// URL encoding can use three bytes per UTF-8 byte. Handlers also enforce
// the smaller limit on the decoded CSV file before parsing records.
app.use("*", (c, next) =>
    bodyLimit({
        maxSize: /^\/[^/]+\/moderation\/bulk-write\/preview$/.test(c.req.path)
            ? catalog.bulk.max_bytes * 3 + 8192
            : /^\/[^/]+\/moderation\/growth\/evidence\/preview$/.test(
                    c.req.path,
                )
              ? catalog.staff.evidence.import_bytes + 8192
              : 131072,
        onError: (c) => c.body(null, 413),
    })(c, next),
);
app.use("/:locale/moderation/*", privateForm);
app.use("*", protect);
app.route("/", staffRoutes);
app.route("/", searchPage);
app.route("/", write);
app.use("/:locale/appeal/*", privateForm);
app.use("/:locale/my/transfer", privateForm);
app.use("/:locale/my/transfer/*", privateForm);
app.route("/", appeal);
app.route("/", transfer);
app.route("/", report);
app.route("/", consent);
app.route("/", deviceRoutes);
app.route("/", legal);
app.route("/", localeRoutes);
app.route("/", supportRoutes);
app.route("/", adChecks);
app.route("/", detail);
app.on(
    "GET",
    [
        "/:locale",
        "/:locale/topics/:category",
        "/:locale/topics/:category/:subtopic",
    ],
    async (c) => {
        const language = lang(c.req.param("locale")!);
        if (!language) return c.notFound();
        const { origin, pathname, searchParams } = new URL(c.req.url);
        const legacy = searchParams.has("category");
        if (!valid(searchParams) || (legacy && c.req.param("category")))
            return c.notFound();
        const sort = searchParams.get("sort") ?? "new";
        const cat =
                c.req.param("category") ??
                searchParams.get("category") ??
                undefined,
            sub = c.req.param("subtopic");
        const category =
            cat && Object.hasOwn(language.categories, cat)
                ? language.categories[cat]
                : undefined;
        const topic =
            sub && category && Object.hasOwn(category.subtopics, sub)
                ? category.subtopics[sub]
                : undefined;
        if ((cat !== undefined && !category) || (sub && !topic))
            return c.notFound();
        const p = searchParams.get("page") ?? "1",
            page = Number(p);
        if (!/^[1-9]\d*$/.test(p) || !Number.isSafeInteger(page * catalog.size))
            return c.notFound();
        const now = c.get("now"),
            path = pathname.slice(language.segment.length + 1);
        const where =
            (cat ? " AND category_key=?" : "") +
            (sub ? " AND subtopic=?" : "");
        const week = sort === "weekly" ? " AND published_at>=?" : "";
        const order =
            sort === "popular"
                ? " ORDER BY active_supports*?+commenters*? DESC,published_at DESC,id DESC LIMIT ? OFFSET ?"
                : byNewest;
        const predicates = " WHERE locale=? AND " + visible + where;
        // Match Subtopics::stories before filtering the week or sorting.
        // Imported BIGINT ids are zero-padded, so MIN also preserves their order.
        const scope = sub
            ? " FROM stories WHERE id IN (SELECT MIN(id) FROM stories" +
              predicates +
              " GROUP BY content_hash)" +
              week
            : " FROM stories" + predicates + week;
        const filters = [
            language.code,
            now,
            ...(cat ? [cat] : []),
            ...(sub ? [sub] : []),
            ...(sort === "weekly" ? [monday(now)] : []),
        ];
        const redirect =
            legacy ||
            searchParams.get("page") === "1" ||
            searchParams.get("sort") === "new";
        // Reciprocal hreflang exists only on canonical first pages.
        // Subtopic admission always checks the current locale, even for
        // a weekly feed without any publications during the current week.
        // On a subsequent home page the public rows themselves prove the
        // one-story threshold. The grouped badge count already gives the
        // total, so do not load metadata for a thirteenth, invisible card.
        const pagedHome = !cat && page > 1;
        const stats =
            sub || (!redirect && sort === "new" && !pagedHome)
                ? await eligible(
                      c.env.DB,
                      now,
                      path,
                      cat,
                      sub,
                      !redirect && sort === "new" && page === 1
                          ? undefined
                          : language,
                  )
                : [];
        const current = stats.find((r) => r.code === language.code);
        if (!current?.n && sub) return c.notFound();
        if (redirect) {
            // Page one is valid even when the feed is empty. Further pages
            // must exist but no card, ranking or discussion metadata is needed.
            if (
                page > 1 &&
                !(await c.env.DB.prepare(
                    "SELECT 1" + scope + " LIMIT 1 OFFSET ?",
                )
                    .bind(...filters, (page - 1) * catalog.size)
                    .first())
            )
                return c.notFound();
            return c.redirect(
                origin +
                    pathname +
                    (legacy ? "/topics/" + cat : "") +
                    query(sort, page, searchParams),
                301,
            );
        }
        const rows = (
            await c.env.DB.prepare(cardQuery("SELECT *" + scope + order))
                .bind(
                    now,
                    now,
                    ...filters,
                    ...(sort === "popular"
                        ? [catalog.weights.support, catalog.weights.commenter]
                        : []),
                    pagedHome ? catalog.size : catalog.size + 1,
                    (page - 1) * catalog.size,
                )
                .all<Story>()
        ).results;
        if (page > 1 && !rows.length) return c.notFound();
        const options = cat
            ? subtopicQuery(c.env.DB, now, language, cat)
            : undefined;
        const available = options
            ? (await options.all<{ key: string }>()).results.map(
                  (row) => row.key,
              )
            : [];
        let more = rows.length > catalog.size;
        if (more) rows.pop();
        // A complete first page already contains every category. For longer
        // home feeds group the pagination count, including on the last page.
        // Count stories, not the distinct texts used for search eligibility.
        let total = (page - 1) * catalog.size + rows.length;
        let topicCounts: Map<string, number> | undefined;
        if (!cat) {
            topicCounts = new Map();
            if (page === 1 && !more) {
                for (const { category_key: key } of rows)
                    topicCounts.set(key, (topicCounts.get(key) ?? 0) + 1);
            } else {
                // Stream all-time groups in category order, avoiding a second
                // scan of a temporary sort. Keep the date range for weekly.
                const countScope = sort === "weekly"
                    ? scope
                    : " FROM stories INDEXED BY category_feed" + predicates;
                const groups = await c.env.DB.prepare(
                    "SELECT category_key, count(*) AS total" +
                        countScope +
                        " GROUP BY category_key",
                )
                    .bind(...filters)
                    .all<{ category_key: string; total: number }>();
                total = 0;
                for (const group of groups.results) {
                    topicCounts.set(group.category_key, group.total);
                    total += group.total;
                }
                if (pagedHome) more = total > page * catalog.size;
            }
        } else if (more) {
            total =
                (await c.env.DB.prepare("SELECT count(*) AS total" + scope)
                    .bind(...filters)
                    .first<number>("total")) ?? 0;
        }
        const lastPage = more ? Math.ceil(total / catalog.size) : page;
        const analytics = await recordFeed(
            c,
            language,
            { sort, page, cat, sub },
            rows,
        );
        const source = topic ?? category;
        const heading = source?.label ?? language.title;
        const title =
            (source?.title ?? language.telemetry.title) +
            (page > 1
                ? " · " + language.page.replace("{n}", String(page))
                : "");
        const index = sort === "new" && (pagedHome || !!current?.indexable);
        const meta = {
            language,
            origin,
            url: origin + pathname + (page > 1 ? "?page=" + page : ""),
            title,
            cat,
            sub,
            index,
            description: (source?.description ?? language.description)+(page>1?" · "+language.page.replace("{n}",String(page)):""),
            alternates: index && page === 1 ? alternates(stats, path) : [],
            next: more ? origin + pathname + query(sort, page + 1) : undefined,
        };
        return c.html(
            <Page
                {...{
                    language,
                    origin,
                    analytics,
                    title,
                    heading,
                    meta,
                    rows,
                    sort,
                    csrf: csrfToken(c),
                    returnTo: pathname + query(sort, page),
                    available,
                    page,
                    lastPage,
                    topicCounts,
                    topicTotal: cat && !sub ? total : undefined,
                }}
            />,
        );
    },
);

// Never pass raw D1 or validation errors (which may contain private input) to the default logger.
app.onError((_error, c) =>
    c.body(null, 503, {
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
    }),
);
export default Object.assign(app, { scheduled, queue });
