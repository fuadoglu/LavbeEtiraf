import catalog from "../.generated/catalog.json";
import { commentsGranted } from "./grants";
import { visible, visibleAs, type Language, type Story } from "./data";
export type ReaderStory = Story & {
    status: string;
    reviews_open: number;
    response_expectation: string | null;
    author_display_name: string | null;
    public_updated_at: string | null;
    unique_read_count: string | number;
};
export type DiscussionPage = {
    comments_page: number;
    continuations_page: number;
    reply_page: number;
    thread?: string;
};
export const uuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export function pages(params: URLSearchParams): DiscussionPage | undefined {
    const page: DiscussionPage = {
        comments_page: 1,
        continuations_page: 1,
        reply_page: 1,
    };
    for (const [k, v] of params) {
        if (!/(?:^|_)page(?:$|\[)/.test(k)) continue;
        if (
            k.includes("[") ||
            params.getAll(k).length !== 1 ||
            !/^[1-9]\d*$/.test(v) ||
            !Number.isSafeInteger(Number(v) * 100)
        )
            return;
        if (
            k === "comments_page" ||
            k === "continuations_page" ||
            k === "reply_page"
        )
            page[k] = Number(v);
    }
    const thread = params.get("thread");
    if (thread && uuid.test(thread) && params.getAll("thread").length === 1)
        page.thread = thread;
    if (
        params.has("reply_page") &&
        (!page.thread || [...params.keys()].some((key) => key.startsWith("thread[")))
    )
        return;
    return page;
}
export type Comment = {
    public_id: string;
    body: string;
    author_alias: string;
    published_at: string;
    origin: string;
    reaction_count: number;
    reacted: number;
    owned: number;
    response: string | null;
    preview?: string;
    replies?: number;
};
export type Candidate = Pick<Story, "public_id" | "title" | "category_key"> & {
    pass?: number;
    id: string | number;
    active_supports: number;
    unique_read_count: number | string;
};
export type Identity = { session: string | null; comments: (string | null)[] };
export const liveComment = (alias: string) =>
    alias +
    ".status='public' AND " +
    alias +
    ".approved=1 AND " +
    alias +
    ".published_at<=?";
export const liveThread =
    "(m.parent IS NULL OR EXISTS(SELECT 1 FROM reader_comments p WHERE p.id=m.parent AND p.story=m.story AND p.parent IS NULL AND " +
    liveComment("p") +
    "))";
// A thread hide increments child versions without issuing individual decisions.
export const commentAppeal =
    " LEFT JOIN moderation_decisions d ON d.id=(SELECT id FROM moderation_decisions WHERE target_type='comment' AND target_id=m.id ORDER BY id DESC LIMIT 1)" +
    " AND d.story=m.story AND d.decision='hide_comment' AND d.resulting_lock_version=m.version" +
    " LEFT JOIN reader_appeals a ON a.hide_audit_id=d.id ";
const commentFields =
    "m.public_id, m.author_alias, m.origin, m.published_at, m.body, m.reaction_count, CASE WHEN m.response_approved=1 THEN m.response END AS response, COALESCE(" +
    commentsGranted +
    ",0) AS owned, EXISTS(SELECT 1 FROM reader_comment_reactions a WHERE a.comment=m.id AND a.participant=? AND a.active=1) AS reacted";
const previewColumns = [
    "public_id",
    "author_alias",
    "origin",
    "published_at",
    "body",
    "reaction_count",
    "response",
    "owned",
    "reacted",
]
    .map((k) => "'" + k + "'," + k)
    .join(",");
export function detailQueries(
    db: D1Database,
    now: string,
    language: Language,
    storyId: number | string,
    category: string,
    page: DiscussionPage = {
        comments_page: 1,
        continuations_page: 1,
        reply_page: 1,
    },
    identity: Identity = { session: null, comments: [null, null, null, "[]"] },
): D1PreparedStatement[] {
    const l = language.detail;
    const ids = [...identity.comments, identity.session];
    const statements = [
        db
            .prepare(
                "SELECT count(*) AS roots, count(CASE WHEN m.origin!='ai' THEN 1 END) AS counted, (SELECT count(*) FROM reader_continuations n WHERE n.story=? AND " +
                    liveComment("n") +
                    ") AS series FROM reader_comments m WHERE m.story=? AND m.parent IS NULL AND " +
                    liveComment("m"),
            )
            .bind(storyId, now, storyId, now),
        db
            .prepare(
                "SELECT body,published_at FROM reader_continuations n WHERE story=? AND " +
                    liveComment("n") +
                    " ORDER BY published_at,id LIMIT ? OFFSET ?",
            )
            .bind(
                storyId,
                now,
                l.continuations,
                (page.continuations_page - 1) * l.continuations,
            ),
        db
            .prepare(
                "SELECT " +
                    commentFields +
                    ", (SELECT count(*) FROM reader_comments r WHERE r.story=m.story AND r.parent=m.id AND " +
                    liveComment("r") +
                    ") AS replies, " +
                    "(SELECT json_group_array(json_object(" +
                    previewColumns +
                    ")) FROM (SELECT " +
                    commentFields +
                    " FROM reader_comments m WHERE m.story=? AND m.parent=root.id AND " +
                    liveComment("m") +
                    " ORDER BY m.published_at,m.id LIMIT ?)) AS preview " +
                    "FROM reader_comments root JOIN reader_comments m ON m.id=root.id WHERE root.story=? AND root.parent IS NULL AND " +
                    liveComment("root") +
                    " ORDER BY root.published_at,root.id LIMIT ? OFFSET ?",
            )
            .bind(
                ...ids,
                now,
                ...ids,
                storyId,
                now,
                l.preview,
                storyId,
                now,
                l.comments,
                (page.comments_page - 1) * l.comments,
            ),
    ];
    // Carry the small public projection through each ordered seek. Hydrating
    // the IDs afterwards would read each matching story a second time.
    const keys = Object.keys(language.categories).filter(
        (key) => key !== category,
    );
    // Move one feed page forward within the language, then wrap. Global IDs
    // have large holes between batches. An arithmetic offset in ID space
    // sends entire languages to the same few posts. Read at most one page
    // plus the fallback slots, then recheck each candidate's public revision.
    // The migration reader exposes padded BIGINTs via a read-only view.
    // Never coerce those keys into numeric offsets or require table indexes on a view.
    const numericId =
        typeof storyId === "number" && Number.isSafeInteger(storyId);
    const eligibleIds =
        " FROM stories INDEXED BY discover_locale_id WHERE locale=? AND status='public' AND approved=1 AND deleted_at IS NULL";
    const span = catalog.size + l.recommendations;
    const rotation =
        ", ahead AS (SELECT id" +
        eligibleIds +
        " AND id>? ORDER BY id LIMIT ?)" +
        ", wrapped AS (SELECT id" +
        eligibleIds +
        " AND id<? ORDER BY id LIMIT ?)" +
        ", sample AS MATERIALIZED (SELECT id FROM ahead UNION ALL SELECT id FROM wrapped LIMIT ? OFFSET ?) " +
        "SELECT s.id,s.public_id,s.title,s.category_key,s.active_supports,s.unique_read_count,-1 AS pass," +
        "row_number() OVER (ORDER BY s.id<?,s.id) AS position " +
        "FROM sample a CROSS JOIN stories s ON s.id=a.id WHERE " +
        visibleAs("s") +
        " UNION ALL ";
    const recentLimit = Math.floor(l.pool / 2);
    const seek = (bySupport: boolean) =>
        "(SELECT json_group_array(json_array(id,public_id,title,active_supports,unique_read_count)) FROM (" +
        "SELECT id,public_id,title,active_supports,unique_read_count FROM stories WHERE locale=? AND category_key=t.topic AND " +
        visible +
        " ORDER BY " +
        (bySupport ? "active_supports DESC," : "") +
        "published_at DESC,id DESC LIMIT ?))";
    const unpack = (pass: number, items: string) =>
        "SELECT json_extract(j.value,'$[0]') id,json_extract(j.value,'$[1]') public_id," +
        "json_extract(j.value,'$[2]') title,t.topic category_key,json_extract(j.value,'$[3]') active_supports," +
        "json_extract(j.value,'$[4]') unique_read_count," +
        pass +
        " AS pass,j.key AS position FROM recent t CROSS JOIN json_each(" +
        items +
        ") j";
    // A short first page already contains the entire category. Keep both
    // passes for the historical string-key transfer view.
    const supported = numericId
        ? "CASE WHEN json_array_length(t.items)<=? THEN '[]' ELSE " +
          seek(true) +
          " END"
        : seek(true);
    statements.push(
        db
            .prepare(
                "WITH topics(topic) AS (VALUES " +
                    keys.map(() => "(?)").join(",") +
                    "), recent AS MATERIALIZED (SELECT t.topic," +
                    seek(false) +
                    " AS items FROM topics t)" +
                    (numericId ? rotation : " ") +
                    unpack(0, "t.items") +
                    " WHERE j.key < ? UNION ALL " +
                    unpack(1, supported) +
                    " ORDER BY pass,position",
            )
            .bind(
                ...keys,
                language.code,
                now,
                recentLimit + 1,
                ...(numericId
                    ? [
                          language.code,
                          storyId,
                          span,
                          language.code,
                          storyId,
                          span,
                          l.recommendations,
                          catalog.size,
                          storyId,
                          now,
                      ]
                    : []),
                recentLimit,
                ...(numericId ? [recentLimit] : []),
                language.code,
                now,
                l.pool,
            ),
    );
    if (page.thread) {
        const parent =
            "p.story=? AND p.public_id=? AND p.parent IS NULL AND " +
            liveComment("p");
        statements.push(
            db
                .prepare(
                    "SELECT (SELECT count(*) FROM reader_comments r WHERE r.story=p.story AND r.parent=p.id AND " +
                        liveComment("r") +
                        ") AS n FROM reader_comments p WHERE " +
                        parent,
                )
                .bind(now, storyId, page.thread, now),
            db
                .prepare(
                    "SELECT " +
                        commentFields +
                        " FROM reader_comments m JOIN reader_comments p ON p.id=m.parent AND p.story=m.story WHERE " +
                        parent +
                        " AND " +
                        liveComment("m") +
                        " ORDER BY m.published_at,m.id LIMIT ? OFFSET ?",
                )
                .bind(
                    ...ids,
                    storyId,
                    page.thread,
                    now,
                    now,
                    l.replies,
                    (page.reply_page - 1) * l.replies,
                ),
        );
    }
    return statements;
}
export function description(body: string, limit: number) {
    const text = body.replace(/[\s\u0085]+/gu, " ").trim();
    const chars = Array.from(text);
    if (chars.length <= limit) return text;
    const prefix = chars.slice(0, limit + 1).join("");
    for (const match of Array.from(
        prefix.matchAll(/[.!?…]+(?=\s)|[。！？]+/gu),
    ).reverse()) {
        const sentence = prefix.slice(0, match.index + match[0].length);
        const length = Array.from(sentence).length;
        if (length > limit / 2 && length <= limit) return sentence;
    }
    // Grapheme boundaries preserve combining marks, modifiers and emoji sequences.
    const safe = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    const clipped: string[] = [];
    for (const { segment } of safe.segment(text)) {
        if (clipped.length + Array.from(segment).length > limit - 1) break;
        clipped.push(...Array.from(segment));
    }
    const boundary = clipped.lastIndexOf(" ");
    return (
        (boundary > limit / 2 ? clipped.slice(0, boundary) : clipped)
            .join("")
            .trimEnd() + "…"
    );
}

export function discussionQuery(page: DiscussionPage) {
    const params = new URLSearchParams();
    if (page.comments_page > 1)
        params.set("comments_page", String(page.comments_page));
    if (page.continuations_page > 1)
        params.set("continuations_page", String(page.continuations_page));
    if (page.thread) {
        params.set("thread", page.thread);
        if (page.reply_page > 1)
            params.set("reply_page", String(page.reply_page));
    }
    return params.size ? "?" + params.toString() : "";
}

export type History = Map<string, string[]>;
const terms = (title: string) =>
    new Set((title ?? "").toLowerCase().match(/[\p{L}\p{M}]{4,}/gu));
export function selectCandidates(
    candidates: Candidate[],
    story: ReaderStory,
    l: Language,
    history: History,
) {
    const d = l.detail,
        limit = d.recommendations;
    const related =
        (d.related as Record<string, string[]>)[story.category_key] ?? [];
    const source = terms(story.title);
    const pool = new Map<string, Candidate>();
    for (const row of candidates) {
        if (
            row.category_key === story.category_key ||
            row.public_id === story.public_id
        )
            continue;
        const key = String(row.id);
        if (pool.has(key)) continue;
        const categoryLimit = Array.from(pool.values()).filter(
            (v) => v.category_key === row.category_key,
        ).length;
        if (categoryLimit < d.pool) pool.set(key, row);
    }
    const rank = (row: Candidate) => {
        const support = row.active_supports,
            reads = Number(row.unique_read_count);
        const common = Array.from(terms(row.title)).filter((t) =>
            source.has(t),
        ).length;
        return (
            common +
            d.weight * (support / (support + d.supportPrior)) +
            (1 - d.weight) * (reads / (reads + d.readPrior))
        );
    };
    const selected: Candidate[] = [];
    const hasCategory = (key: string) =>
        selected.some((v) => v.category_key === key);
    for (const visited of [false, true]) {
        const remaining = new Map(
            [...pool].filter(([id]) => history.has(id) === visited),
        );
        for (const id of history.get(String(story.id)) ?? []) {
            const item = remaining.get(id);
            if (
                item &&
                !hasCategory(item.category_key) &&
                selected.length < limit
            )
                selected.push(item);
        }
        if (!selected.length && limit > 1) {
            const rotation = Array.from(remaining.values()).find(
                (r) => r.pass === -1,
            );
            if (rotation) selected.push(rotation);
        }
        if (selected.length === limit) break;
        const groups = new Map<string, Candidate>();
        const mixed = Array.from(remaining.values())
            .map((row) => ({ row, order: Math.random() }))
            .sort((a, b) => a.order - b.order);
        for (const { row } of mixed) {
            if (hasCategory(row.category_key)) continue;
            const best = groups.get(row.category_key);
            if (!best || rank(row) > rank(best))
                groups.set(row.category_key, row);
        }
        const adjacent: Candidate[] = [],
            discovery: Candidate[] = [];
        for (const row of groups.values())
            (related.includes(row.category_key) ? adjacent : discovery).push(
                row,
            );
        const slots = limit - selected.length;
        const reserve =
            discovery.length > 0 &&
            limit > 1 &&
            selected.every((v) => related.includes(v.category_key))
                ? 1
                : 0;
        selected.push(
            ...[
                ...adjacent.splice(0, slots - reserve),
                ...discovery,
                ...adjacent,
            ].slice(0, slots),
        );
    }
    return selected;
}
