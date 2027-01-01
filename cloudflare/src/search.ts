// Same normalization is used on ingestion and for every lookup. Trigrams are only a candidate filter.
import catalog from "../.generated/catalog.json";
import { cardQuery, visible } from "./data";
import exceptions from "../.generated/fold.json";
const special: Record<string, string> = exceptions;
export function fold(text: string, code: string) {
    if (code === "tr" || code === "az")
        text = text.replace(/I\u0307|İ/g, "i").replaceAll("I", "ı");
    return Array.from(text, (c) => special[c] ?? c.toLowerCase())
        .join("")
        .normalize("NFD")
        .replace(/(\p{Script=Latin})\p{Mark}+/gu, "$1")
        .normalize("NFC");
}
export function preview(
    body: string,
    query: string,
    code: string,
    limit: number,
) {
    if (!query) return null;
    const needle = fold(query, code),
        offset = fold(body, code).indexOf(needle);
    if (offset < 0 || !needle) return null;
    let start = -1,
        end = -1,
        pos = 0;
    const clusters = new Intl.Segmenter(code).segment(body);
    for (const { segment, index } of clusters) {
        pos += fold(segment, code).length;
        if (pos > offset && start < 0) start = index;
        if (pos >= offset + needle.length) {
            end = index + segment.length;
            break;
        }
    }
    if (start < 0 || end < 0) return null;
    const before = Array.from(body.slice(0, start)),
        after = Array.from(body.slice(end)),
        match = body.slice(start, end);
    const space = Math.max(0, limit - Array.from(match).length);
    const a = Math.min(before.length, Math.floor(space / 6)),
        b = Math.min(after.length, space - a);
    // Keep the code point budgets, but move both cuts inside the window
    // when a flag, accent or other grapheme crosses the proposed boundary.
    let left = start - before.slice(before.length - a).join("").length;
    const first = clusters.containing(left);
    if (first && first.index < left) left = first.index + first.segment.length;
    const right = end + after.slice(0, b).join("").length;
    const last = clusters.containing(right)?.index ?? body.length;
    return {
        before: (left ? "…" : "") + body.slice(left, start),
        match,
        after: body.slice(end, last) + (last < body.length ? "…" : ""),
    };
}
// For a bounded first page, walk the locale index in reverse publication order.
// A global trigram posting list is costlier for common terms across 17 languages.
export function filter(q: string, code: string, pageOnly = false) {
    const text = fold(q, code);
    const trigram = !pageOnly && Array.from(text).length >= 3;
    return {
        text,
        sql:
            (trigram
                ? " AND id IN (SELECT rowid FROM terms WHERE terms MATCH ?)"
                : "") +
            " AND (instr(folded_title,?)>0 OR instr(folded_body,?)>0)",
        args: [
            ...(trigram ? ['"' + text.replaceAll('"', '""') + '"'] : []),
            text,
            text,
        ],
    };
}

export type SearchFields = {
    q: string;
    category: string;
    subtopic: string;
    page: number;
};

// Count and rank the same snapshot. Only load full bodies and per-story activity
// after the page boundary, also for the compatibility view with text BIGINTs.
export function searchQuery(
    db: D1Database,
    locale: string,
    now: string,
    { q, category, subtopic, page }: SearchFields,
    indexed = true,
) {
    const match = q ? filter(q, locale, true) : null;
    const titleRank = match ? "instr(folded_title, ?) > 0" : "0";
    const scope =
        (category ? " AND category_key=?" : "") +
        (subtopic ? " AND subtopic=?" : "");
    // Probe a bounded global posting list. Large lists (often in another
    // language) must never truncate the exact locale-scoped result set.
    const text = match?.text ?? "";
    const probe =
        indexed && Array.from(text).length >= 3 && !text.includes("\0");
    const cap = catalog.size;
    const select = `SELECT public_id, published_at, stories.id, ${titleRank} AS title_hit FROM`;
    const where = `locale=? AND ${visible}${scope}${match?.sql ?? ""}`;
    const args = [
        ...(match ? [text] : []),
        locale,
        now,
        ...(category ? [category] : []),
        ...(subtopic ? [subtopic] : []),
        ...(match?.args ?? []),
    ];
    const lookup = probe
        ? `hits AS MATERIALIZED (SELECT rowid AS rid FROM terms WHERE terms MATCH ? LIMIT ${cap + 1}),`
        : "";
    // Start with the smaller relation. The one-row guard prevents an
    // otherwise unnecessary locale scan when the probe is exhaustive.
    const candidates = probe
        ? `${select} hits CROSS JOIN stories NOT INDEXED ON stories.id=hits.rid
           WHERE (SELECT count(*) FROM hits) <= ${cap} AND ${where}
           UNION ALL
           ${select} (SELECT 1 WHERE (SELECT count(*) FROM hits) > ${cap}) CROSS JOIN stories WHERE ${where}`
        : `${select} stories WHERE ${where}`;
    // Share one visibility check per candidate between count and page.
    // Keep only ranking fields here. Long bodies are fetched after LIMIT.
    return db
        .prepare(
            cardQuery(`WITH ${lookup}
        candidates AS MATERIALIZED (${candidates}),
        ranked AS (
            SELECT public_id,title_hit FROM candidates
            ORDER BY title_hit DESC, published_at DESC, id DESC
            LIMIT ? OFFSET ?
        )
        SELECT s.*, (SELECT count(*) FROM candidates) AS search_total
        FROM ranked r CROSS JOIN stories s ON s.public_id=r.public_id
        ORDER BY r.title_hit DESC, s.published_at DESC, s.id DESC`),
        )
        .bind(
            now,
            now,
            ...(probe ? ['"' + text.replaceAll('"', '""') + '"', ...args] : []),
            ...args,
            catalog.size,
            (page - 1) * catalog.size,
        );
}
