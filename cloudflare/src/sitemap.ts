import {
    alternates,
    counts,
    iso,
    lang,
    languages,
    visible,
    type Story,
} from "./data";
const prefix = '<?xml version="1.0" encoding="UTF-8"?>';
const ns = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';
const xml = (body: string) =>
    new Response(prefix + body, {
        headers: {
            "Content-Type": "application/xml",
            "Cache-Control": "no-store",
        },
    });
export async function sitemap(
    db: D1Database,
    now: string,
    origin: string,
    part?: string,
) {
    const stats = await counts(db, now);
    if (!part)
        return xml(
            "<sitemapindex " +
                ns +
                ">" +
                languages
                    .filter((l) =>
                        stats.some((r) => !r.path && r.code === l.code),
                    )
                    .map(
                        (l) =>
                            "<sitemap><loc>" +
                            origin +
                            "/sitemap-" +
                            l.segment +
                            "-1.xml</loc></sitemap>",
                    )
                    .join("") +
                "</sitemapindex>",
        );
    const l = lang(part);
    if (!l || !stats.some((r) => r.code === l.code && !r.path))
        return new Response(null, { status: 404 });
    // The trial supports one shard. Refuse truncation on datasets outside the test envelope.
    if (stats.some((r) => r.code === l.code && !r.path && r.n > 1000))
        return new Response(null, { status: 503 });
    const urls = stats
        .filter((r) => r.code === l.code && r.indexable)
        .map(
            ({ path }) =>
                "<url><loc>" +
                origin +
                "/" +
                part +
                path +
                "</loc>" +
                alternates(stats, path)
                    .map(
                        (a) =>
                            '<xhtml:link rel="alternate" hreflang="' +
                            a.code +
                            '" href="' +
                            origin +
                            a.path +
                            '"/>',
                    )
                    .join("") +
                "</url>",
        );
    const rows = await db
        .prepare(
            "SELECT public_id,published_at FROM stories WHERE locale=? AND " +
                visible +
                " ORDER BY id",
        )
        .bind(l.code, now)
        .all<Story>();
    for (const r of rows.results)
        urls.push(
            "<url><loc>" +
                origin +
                "/" +
                part +
                "/confession/" +
                encodeURIComponent(r.public_id) +
                "</loc><lastmod>" +
                iso(r.published_at) +
                "</lastmod></url>",
        );
    return xml(
        "<urlset " +
            ns +
            ' xmlns:xhtml="http://www.w3.org/1999/xhtml">' +
            urls.join("") +
            "</urlset>",
    );
}
