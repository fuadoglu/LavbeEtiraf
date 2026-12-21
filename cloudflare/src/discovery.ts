import { publicRequest } from "./workspace-runtime";
import { publisherRecord } from "./ads-check";
import { Hono, type Context } from "hono";
import { getCookie } from "hono/cookie";
import catalog from "../.generated/catalog.json";
import { visible, type Bindings } from "./data";
import { resolve, negotiate } from "./locale";
import { legacy } from "./ownership";
import { monday, query, valid } from "./navigation";

type App = { Bindings: Bindings; Variables: { now: string } };
export const discoveryRoutes = new Hono<App>();
const files = catalog.discovery;
const privateHeaders = {
    "Cache-Control": "private, no-store, max-age=0",
    "X-Robots-Tag": "noindex, nofollow, noarchive",
};
const comparison = (c: Context<App>) =>
    c.env.LAB === "synthetic" &&
    c.env.INDEX_HEADER_MODE === "compare" &&
    ["localhost", "127.0.0.1"].includes(new URL(c.req.url).hostname);
function plain(
    body: string,
    status: 200 | 403 | 404,
    headers: Record<string, string>,
) {
    return new Response(body, {
        status,
        headers: {
            "Content-Type": files.textType,
            "X-Content-Type-Options": "nosniff",
            ...headers,
        },
    });
}
const cache = (seconds: number) => ({
    "Cache-Control": "max-age=" + seconds + ", public",
});

discoveryRoutes.get("/robots.txt", (c) => {
    if (!comparison(c) && !publicRequest(c.env, new URL(c.req.url).origin))
        return plain("User-agent: *\nDisallow: /\n", 200, privateHeaders);
    return plain(
        files.robots.replace("{origin}", new URL(c.req.url).origin),
        200,
        cache(files.robotsSeconds),
    );
});

// Public verification files are handled in the deployment entrypoint.
// Only fixed, non-sensitive comparison files can be served here on loopback.
discoveryRoutes.get("/ads.txt", async (c) => {
    if (!comparison(c)) return plain("", 403, privateHeaders);
    const sample = c.env.DISCOVERY_SAMPLE;
    const available = sample === "ads" || sample === "both";
    const record = available ? files.samplePublisher : await publisherRecord(c);
    return plain(record ?? "", record ? 200 : 404, {
        "Cache-Control": "no-store, private",
    });
});
discoveryRoutes.get("/:file{[A-Za-z0-9-]+[.]txt}", (c) => {
    if (!comparison(c)) return plain("", 403, privateHeaders);
    const sample = c.env.DISCOVERY_SAMPLE;
    if (
        (sample !== "key" && sample !== "both") ||
        c.req.param("file") !== files.sampleKey + ".txt"
    )
        return c.notFound();
    return plain(files.sampleKey, 200, cache(files.keySeconds));
});

discoveryRoutes.get("/topic/:category", async (c) => {
    const category = c.req.param("category");
    const { origin, searchParams } = new URL(c.req.url);
    if (!valid(searchParams) || searchParams.has("category"))
        return c.notFound();
    for (const [k, v] of searchParams) {
        // The Laravel pagination middleware applies to every *_page field.
        if (
            /(?:^|_)page(?:\[|$)/.test(k) &&
            (k.includes("[") ||
                !/^[1-9]\d*$/.test(v) ||
                !Number.isSafeInteger(+v))
        )
            return c.notFound();
    }
    const page = Number(searchParams.get("page") ?? 1);
    if (!Number.isSafeInteger(page * catalog.size)) return c.notFound();
    const sort = searchParams.get("sort") ?? "new";
    const cookie = getCookie(c, "lavbe_locale");
    const old =
        cookie && c.env.TEST_KEY && !resolve(cookie)
            ? await legacy("lavbe_locale", cookie, c.env.TEST_KEY)
            : undefined;
    // Unlike the homepage, legacy links never use country-based guessing.
    const language =
        resolve(old ?? cookie) ??
        negotiate(c.req.header("Accept-Language") ?? "") ??
        resolve(catalog.fallback)!;
    if (!Object.hasOwn(language.categories, category)) return c.notFound();
    if (page > 1) {
        const now = c.get("now");
        const found = await c.env.DB.prepare(
            "SELECT 1 FROM stories WHERE locale=? AND category_key=? AND " +
                visible +
                (sort === "weekly" ? " AND published_at>=?" : "") +
                " LIMIT 1 OFFSET ?",
        )
            .bind(
                language.code,
                category,
                now,
                ...(sort === "weekly" ? [monday(now)] : []),
                (page - 1) * catalog.size,
            )
            .first();
        if (!found) return c.notFound();
    }
    c.header("Cache-Control", "no-store, private");
    c.header("Vary", "Cookie, Accept-Language");
    return c.redirect(
        origin +
            "/" +
            language.segment +
            "/topics/" +
            category +
            query(sort, page, searchParams),
        301,
    );
});
