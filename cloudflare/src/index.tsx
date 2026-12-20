import { manifest, isStatic } from "./pwa";
import { monday, valid, query } from "./navigation";
import { owners } from "./ownership";
import { Hono } from "hono";
import catalog from "../.generated/catalog.json";
import {
    subtopicQuery,
    alternates,
    byNewest,
    eligible,
    lang,
    visible,
    type Bindings,
    type Story,
} from "./data";
import { filter } from "./search";
import { sitemap } from "./sitemap";
import { Page } from "./view";

const app = new Hono<{ Bindings: Bindings; Variables: { now: string } }>();
app.use("*", async (c, next) => {
    const url = new URL(c.req.url);
    if (
        c.env.LAB !== "synthetic" ||
        !["localhost", "127.0.0.1"].includes(url.hostname) ||
        !c.env.CLOCK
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
    c.header(
        "Content-Security-Policy",
        "default-src 'none'; worker-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    );
});
app.get("/:locale/manifest.webmanifest", (c) => {
    const language = lang(c.req.param("locale"));
    if (!language) return c.notFound();
    return c.json(manifest(language, new URL(c.req.url).origin), 200, {
        "Cache-Control": "max-age=" + catalog.manifestTtl + ", public",
    });
});
app.get("/sitemap.xml", (c) =>
    sitemap(c.env.DB, c.get("now"), new URL(c.req.url).origin),
);
app.get("/:part{sitemap-[a-z-]+-1[.]xml}", (c) =>
    sitemap(
        c.env.DB,
        c.get("now"),
        new URL(c.req.url).origin,
        c.req.param("part").slice(8, -6),
    ),
);
app.on(["GET", "POST"], "/:locale/search", async (c) => {
    const language = lang(c.req.param("locale"));
    if (!language) return c.notFound();
    c.header("X-Robots-Tag", "noindex");
    const data = c.req.method === "POST" ? await c.req.parseBody() : {};
    if (data.q !== undefined && typeof data.q !== "string")
        return c.body(null, 422);
    const search = (data.q ?? "").trim();
    if (Array.from(search).length > catalog.queryLimit || search.includes("\0"))
        return c.body(null, 422);
    const origin = new URL(c.req.url).origin;
    const { sql, args } = filter(search, language.code, true);
    const rows = search
        ? (
              await c.env.DB.prepare(
                  "SELECT * FROM stories WHERE locale=? AND " +
                      visible +
                      sql +
                      byNewest,
              )
                  .bind(language.code, c.get("now"), ...args, catalog.size, 0)
                  .all<Story>()
          ).results
        : [];
    return c.html(
        <Page
            {...{
                language,
                origin,
                search,
                rows,
                title: language.search,
                heading: language.search,
            }}
        />,
    );
});
app.get("/:locale/confession/:id", async (c) => {
    const language = lang(c.req.param("locale"));
    if (!language) return c.notFound();
    const story = await c.env.DB.prepare(
        "SELECT * FROM stories WHERE locale=? AND public_id=? AND ((" +
            visible +
            ") OR (status='deleted' AND ever_public=1))",
    )
        .bind(language.code, c.req.param("id"), c.get("now"))
        .first<Story & { status: string }>();
    if (!story) return c.notFound();
    if (story.status === "deleted")
        return c.html(
            <Page
                language={language}
                title={language.gone}
                heading={language.gone}
                origin={new URL(c.req.url).origin}
                rows={[]}
            />,
            410,
        );
    const { origin, pathname } = new URL(c.req.url),
        title = story.title;
    c.header("X-Robots-Tag", "index, follow");
    const meta = {
        language,
        origin,
        url: origin + pathname,
        title,
        story,
        index: true,
        alternates: [],
        description: story.body.trim().replace(/\s+/g, " "),
        cat: story.category_key,
        sub: story.subtopic ?? undefined,
    };
    return c.html(
        <Page
            {...{ language, origin, title, heading: title, meta, rows: [] }}
        />,
    );
});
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
        const stats = await eligible(c.env.DB, now, path, cat, sub);
        const current = stats.find((r) => r.code === language.code);
        if (!current?.n && sub) return c.notFound();
        const where =
            (cat ? " AND category_key=?" : "") +
            (sub ? " AND subtopic=?" : "") +
            (sort === "weekly" ? " AND published_at>=?" : "");
        const order =
            sort === "popular"
                ? " ORDER BY active_supports*?+commenters*? DESC,published_at DESC,id DESC LIMIT ? OFFSET ?"
                : byNewest;
        const rows = (
            await c.env.DB.prepare(
                "SELECT * FROM stories WHERE locale=? AND " +
                    visible +
                    where +
                    order,
            )
                .bind(
                    language.code,
                    now,
                    ...(cat ? [cat] : []),
                    ...(sub ? [sub] : []),
                    ...(sort === "weekly" ? [monday(now)] : []),
                    ...(sort === "popular"
                        ? [catalog.weights.support, catalog.weights.commenter]
                        : []),
                    catalog.size + 1,
                    (page - 1) * catalog.size,
                )
                .all<Story>()
        ).results;
        if (page > 1 && !rows.length) return c.notFound();
        if (
            legacy ||
            searchParams.get("page") === "1" ||
            searchParams.get("sort") === "new"
        ) {
            return c.redirect(
                origin +
                    pathname +
                    (legacy ? "/topics/" + cat : "") +
                    query(sort, page, searchParams),
                301,
            );
        }
        const options = cat
            ? subtopicQuery(c.env.DB, now, language, cat)
            : undefined;
        const available = options
            ? (await options.all<{ key: string }>()).results.map(
                  (row) => row.key,
              )
            : [];
        const more = rows.length > catalog.size;
        if (more) rows.pop();
        const source = topic ?? category;
        const heading = source?.label ?? language.title;
        const title =
            (source?.title ?? language.title) +
            (page > 1
                ? " · " + language.page.replace("{n}", String(page))
                : "");
        const index = sort === "new" && (current?.indexable ?? false);
        const meta = {
            language,
            origin,
            url: origin + pathname + (page > 1 ? "?page=" + page : ""),
            title,
            cat,
            sub,
            index,
            description: source?.description ?? language.description,
            alternates: index && page === 1 ? alternates(stats, path) : [],
            next: more ? origin + pathname + query(sort, page + 1) : undefined,
        };
        return c.html(
            <Page
                {...{
                    language,
                    origin,
                    title,
                    heading,
                    meta,
                    rows,
                    sort,
                    available,
                    page,
                }}
            />,
        );
    },
);
app.route("/", owners);
export default app;
