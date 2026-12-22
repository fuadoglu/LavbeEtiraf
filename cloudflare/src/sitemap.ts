import { Hono } from "hono";
import catalog from "../.generated/catalog.json";
import {
    alternates,
    counts,
    iso,
    lang,
    languages,
    thresholdQuery,
    visible,
    type Bindings,
    type Language,
    type Stats,
} from "./data";

type App = { Bindings: Bindings; Variables: { now: string } };
type Config = {
    limit: number;
    reserved: number;
    batch: number;
    maxBatch: number;
};
type StoryRow = { id: number | string; public_id: string; lastmod: string };
const protocolMax = 50_000;
// Allow two local groups and up to three cross-language eligibility probes
// within D1's free-tier ceiling of 50 statements per Worker invocation.
const storyReadBudget = 44;

export function sitemapPlan(
    stories: number,
    landings: number,
    config: Config = catalog.sitemap,
) {
    const limit = Math.max(1, Math.min(protocolMax, Math.trunc(config.limit)));
    const perPage = Math.max(
        1,
        limit - Math.max(1, Math.trunc(config.reserved)),
    );
    const batch = Math.max(
        1,
        Math.min(Math.trunc(config.maxBatch), Math.trunc(config.batch)),
    );
    const parts = Math.max(
        Math.ceil(stories / perPage),
        Math.ceil((stories + landings) / limit),
    );
    function slice(page: number) {
        // Story boundaries stay fixed when topics gain or lose eligibility.
        // Spill landing pages into the unused tail of the final story part.
        const offset = Math.min(stories, (page - 1) * perPage);
        const size = Math.min(perPage, stories - offset);
        const landingOffset = (page - 1) * limit - offset;
        const landingSize = Math.max(
            0,
            Math.min(limit - size, landings - landingOffset),
        );
        // For full-size shards one D1 read can feed several XML chunks.
        const readSize =
            batch * Math.max(1, Math.ceil(size / (batch * storyReadBudget)));
        return { offset, size, landingOffset, landingSize, batch, readSize };
    }
    return { parts, slice };
}

const prefix = '<?xml version="1.0" encoding="UTF-8"?>';
const ns = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';
const urlset = "<urlset " + ns + ' xmlns:xhtml="http://www.w3.org/1999/xhtml">';
const headers = {
    "Content-Type": "application/xml; charset=UTF-8",
    "Cache-Control": "must-revalidate, no-cache, public",
};
const entities: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&apos;",
};
const xml = (v: string) => v.replace(/[&<>"']/g, (ch) => entities[ch]!);

function planLanguage(language: Language, stats: Stats, config: Config) {
    const local = stats.filter((row) => row.code === language.code);
    const stories = local.find((row) => row.path === "")?.n ?? 0;
    const eligible = new Set(
        local.filter((row) => row.indexable).map((row) => row.path),
    );
    const paths = [""];
    for (const [key, category] of Object.entries(language.categories)) {
        const path = "/topics/" + key;
        paths.push(
            path,
            ...Object.keys(category.subtopics).map((sub) => path + "/" + sub),
        );
    }
    const landings = paths.filter((path) => eligible.has(path));
    return { landings, ...sitemapPlan(stories, landings.length, config) };
}

// A shard usually contains fewer than a full story page. Counting every
// distinct topic in every language cannot change its part count in that case.
async function indexParts(db: D1Database, now: string, config: Config) {
    // A bounded integer primary key span proves that even the entire
    // catalogue fits alongside all possible landings in one shard. The
    // existence probes share its snapshot. Sparse IDs and text-key views
    // that cannot prove this bound still get exact counts.
    const maxLandings = (l: Language) =>
        1 +
        Object.values(l.categories).reduce(
            (total, category) =>
                total + 1 + Object.keys(category.subtopics).length,
            0,
        );
    const capacity =
        Math.min(protocolMax, Math.trunc(config.limit)) -
        Math.max(1, Math.trunc(config.reserved), ...languages.map(maxLandings));
    if (capacity > 0) {
        const [bound, seen] = await db.batch<{
            fits?: number;
            code?: string;
            n?: number;
        }>([
            db
                .prepare(
                    "WITH bounds AS (SELECT (SELECT min(id) FROM stories) lo,(SELECT max(id) FROM stories) hi) " +
                        "SELECT typeof(lo)='integer' AND typeof(hi)='integer' AND hi-lo<? AS fits FROM bounds",
                )
                .bind(capacity),
            thresholdQuery(db, now),
        ]);
        if (bound!.results[0]!.fits)
            return new Map(
                seen!.results
                    .filter((row) => row.n)
                    .map((row) => [row.code!, 1]),
            );
    }
    const { results } = await db
        .prepare(
            "SELECT locale,count(*) n FROM stories WHERE " +
                visible +
                " GROUP BY locale",
        )
        .bind(now)
        .all<{ locale: string; n: number }>();
    const totals = new Map(results.map((row) => [row.locale, row.n]));
    const parts = new Map<string, number>();
    let exact: Stats | undefined;
    for (const language of languages) {
        const n = totals.get(language.code) ?? 0;
        if (!n) continue;
        const maximum = maxLandings(language);
        const lower = sitemapPlan(n, 1, config).parts;
        if (lower === sitemapPlan(n, maximum, config).parts) {
            parts.set(language.code, lower);
        } else {
            // Includes tiny custom shard limits and spillover at 50,000 URLs.
            exact ??= await counts(db, now);
            parts.set(
                language.code,
                planLanguage(language, exact, config).parts,
            );
        }
    }
    return parts;
}

// Only a landing actually emitted on this page needs reciprocal hreflang.
// Stop at the eligibility threshold, independently for each language/path.
// Split by level to retain the locale/category/subtopic index prefixes.
async function landingStats(
    db: D1Database,
    now: string,
    language: Language,
    paths: string[],
    local: Stats,
): Promise<Stats> {
    const codes = languages
        .filter((l) => l.code !== language.code)
        .map((l) => l.code);
    if (!paths.length || !codes.length) return local;
    const statements: D1PreparedStatement[] = [];
    const groups = paths.map((path) => [path, ...path.split("/").slice(2)]);
    for (const level of [0, 1, 2]) {
        const wanted = groups.filter((parts) => parts.length === level + 1);
        if (!wanted.length) continue;
        const limit =
            level === 2 ? catalog.subMin : level ? catalog.categoryMin : 1;
        const probe =
            "SELECT " +
            (level ? "DISTINCT content_hash" : "1") +
            " FROM stories WHERE locale=l.value AND " +
            visible +
            (level
                ? " AND category_key=json_extract(p.value,'$[1]') AND content_hash IS NOT NULL"
                : "") +
            (level === 2 ? " AND subtopic=json_extract(p.value,'$[2]')" : "") +
            " LIMIT ?";
        statements.push(
            db
                .prepare(
                    "SELECT l.value code,json_extract(p.value,'$[0]') path,? n FROM json_each(?) p CROSS JOIN json_each(?) l " +
                        "WHERE (SELECT count(*) FROM (" +
                        probe +
                        "))>=?",
                )
                .bind(
                    limit,
                    JSON.stringify(wanted),
                    JSON.stringify(codes),
                    now,
                    limit,
                    limit,
                ),
        );
    }
    const batches = await db.batch<{ code: string; path: string; n: number }>(
        statements,
    );
    return local.concat(
        batches.flatMap((batch) =>
            batch.results.map((row) => ({ ...row, indexable: true })),
        ),
    );
}

function landingXML(
    origin: string,
    language: Language,
    stats: Stats,
    paths: string[],
) {
    const groups = new Map<string, Stats>();
    for (const row of stats) {
        if (!groups.has(row.path)) groups.set(row.path, []);
        groups.get(row.path)!.push(row);
    }
    return paths
        .map((path) => {
            const links = alternates(groups.get(path)!, path);
            return (
                "<url><loc>" +
                xml(origin + "/" + language.segment + path) +
                "</loc>" +
                links
                    .map(
                        (link) =>
                            '<xhtml:link rel="alternate" hreflang="' +
                            xml(link.code) +
                            '" href="' +
                            xml(origin + link.path) +
                            '"/>',
                    )
                    .join("") +
                "</url>"
            );
        })
        .join("");
}

function storyXML(base: string, row: StoryRow) {
    return (
        "<url><loc>" +
        xml(base + row.public_id) +
        "</loc><lastmod>" +
        xml(iso(row.lastmod)) +
        "</lastmod></url>"
    );
}

type Slice = ReturnType<ReturnType<typeof sitemapPlan>["slice"]>;
function streamPart(
    db: D1Database,
    now: string,
    origin: string,
    language: Language,
    landing: string,
    slice: Slice,
) {
    const encode = new TextEncoder();
    const base = origin + "/" + language.segment + "/confession/";
    let remaining = slice.size;
    let cursor: number | string = 0;
    let first = true;
    let pending: StoryRow[] = [];
    let next = 0;
    return new ReadableStream<Uint8Array>({
        start(controller) {
            controller.enqueue(encode.encode(prefix + urlset + landing));
        },
        async pull(controller) {
            if (next === pending.length && remaining > 0) {
                const take = Math.min(remaining, slice.readSize);
                // Apply OFFSET only to the initial seek. Preserve text keys on
                // imported BIGINT views, including values beyond JS's safe range.
                const rows = await db
                    .prepare(
                        "SELECT id,public_id,COALESCE(NULLIF(public_updated_at,''),published_at) AS lastmod " +
                            "FROM stories WHERE locale=? AND " +
                            visible +
                            " AND id" +
                            (first ? ">=" : ">") +
                            "? ORDER BY id LIMIT ?" +
                            (first ? " OFFSET ?" : ""),
                    )
                    .bind(
                        language.code,
                        now,
                        cursor,
                        take,
                        ...(first ? [slice.offset] : []),
                    )
                    .all<StoryRow>();
                first = false;
                pending = rows.results;
                next = 0;
                remaining =
                    pending.length < take ? 0 : remaining - pending.length;
                if (pending.length) cursor = pending.at(-1)!.id;
            }
            if (next === pending.length) {
                controller.enqueue(encode.encode("</urlset>"));
                controller.close();
                return;
            }
            const end = Math.min(pending.length, next + slice.batch);
            const chunk = pending
                .slice(next, end)
                .map((row) => storyXML(base, row))
                .join("");
            next = end;
            controller.enqueue(encode.encode(chunk));
        },
    });
}

export function createSitemapRoutes(config: Config) {
    const routes = new Hono<App>();
    routes.get("/sitemap.xml", async (c) => {
        const sizes = await indexParts(c.env.DB, c.get("now"), config);
        const { origin } = new URL(c.req.url);
        const parts: string[] = [];
        for (const language of languages) {
            const size = sizes.get(language.code) ?? 0;
            if (parts.length + size > protocolMax) return c.body(null, 503);
            for (let page = 1; page <= size; page++) {
                const url =
                    origin +
                    "/sitemap-" +
                    language.segment +
                    "-" +
                    page +
                    ".xml";
                parts.push("<sitemap><loc>" + xml(url) + "</loc></sitemap>");
            }
        }
        return new Response(
            prefix +
                "<sitemapindex " +
                ns +
                ">" +
                parts.join("") +
                "</sitemapindex>",
            { headers },
        );
    });
    routes.on(
        "GET",
        [
            "/:part{sitemap-[a-z0-9-]+-[1-9][0-9]*[.]xml}",
            "/:locale/sitemap.xml",
            "/:locale/:part{sitemap-[1-9][0-9]*[.]xml}",
        ],
        async (c) => {
            const legacy = c.req.param("locale");
            const part = c.req.param("part");
            const match = part?.match(
                /^sitemap-(?:([a-z0-9-]+)-)?([1-9]\d*)\.xml$/,
            );
            const language = lang(legacy ?? match?.[1] ?? "");
            const page = Number(match?.[2] ?? "1");
            if (!language || (part && !match) || !Number.isSafeInteger(page))
                return c.notFound();
            const now = c.get("now"),
                db = c.env.DB;
            const stats = await counts(db, now, language.code);
            const plan = planLanguage(language, stats, config);
            // Laravel keeps the two historical page-one URLs valid even after
            // the final withdrawal, but never advertises an empty canonical shard.
            if (page > plan.parts && !(legacy && page === 1))
                return c.notFound();
            const { origin } = new URL(c.req.url),
                slice = plan.slice(page);
            const paths = plan.landings.slice(
                slice.landingOffset,
                slice.landingOffset + slice.landingSize,
            );
            const landing =
                c.req.method === "HEAD"
                    ? ""
                    : landingXML(
                          origin,
                          language,
                          await landingStats(db, now, language, paths, stats),
                          paths,
                      );
            return new Response(
                c.req.method === "HEAD"
                    ? null
                    : streamPart(db, now, origin, language, landing, slice),
                { headers },
            );
        },
    );
    return routes;
}

export const sitemapRoutes = createSitemapRoutes(catalog.sitemap);
