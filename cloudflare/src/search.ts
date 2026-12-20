// Same normalization is used on ingestion and for every lookup. Trigrams are only a candidate filter.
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
    const direct = new RegExp(
        query.replace(/[.*+?^$()|[\]\\]/g, "\\$&"),
        "iu",
    ).exec(body);
    let start = direct?.index ?? -1,
        end = start + (direct?.[0].length ?? 0);
    if (!direct) {
        const needle = fold(query, code),
            offset = fold(body, code).indexOf(needle);
        if (offset < 0 || !needle) return null;
        let pos = 0;
        for (const { segment, index } of new Intl.Segmenter(code).segment(
            body,
        )) {
            pos += fold(segment, code).length;
            if (pos > offset && start < 0) start = index;
            if (pos >= offset + needle.length) {
                end = index + segment.length;
                break;
            }
        }
    }
    const before = Array.from(body.slice(0, start)),
        after = Array.from(body.slice(end)),
        match = body.slice(start, end);
    const space = Math.max(0, limit - Array.from(match).length);
    const a = Math.min(before.length, Math.floor(space / 6)),
        b = Math.min(after.length, space - a);
    return {
        before:
            (a < before.length ? "…" : "") +
            before.slice(before.length - a).join(""),
        match,
        after: after.slice(0, b).join("") + (b < after.length ? "…" : ""),
    };
}
// For a bounded first page, walk the locale index in reverse publication order.
// A global trigram posting list is costlier for common terms across 17 languages.
export function filter(q: string, code: string, pageOnly = false) {
    const text = fold(q, code);
    const trigram = !pageOnly && Array.from(text).length >= 3;
    return {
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
