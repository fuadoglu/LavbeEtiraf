import catalog from "../.generated/catalog.json";
export const legalPages = [
    "terms",
    "community",
    "privacy",
    "cookies",
    "illegal_content",
    "data_request",
    "operator",
] as const;

export type Topic = { label: string; title: string; description: string };
export type Language = Omit<
    (typeof catalog.languages)[number],
    "categories" | "terms"
> & {
    terms: Record<string, Record<string, string[]>>;
    categories: Record<
        string,
        Topic & { icon: string; subtopics: Record<string, Topic> }
    >;
};
export const languages: Language[] = catalog.languages;
export const lang = (s: string) => languages.find((l) => l.segment === s);
// Migration 0025 defaulted historical rows to guest. Only the original
// submission record can attest a reader channel. Never infer it from a name.
export const submissionKind = (alias: "stories" | "card" | "s") =>
    `CASE WHEN ${alias}.origin='ai' THEN 'ai'
        WHEN ${alias}.origin='staff' OR ${alias}.staff_actor IS NOT NULL THEN 'staff'
        WHEN ${alias}.origin='guest' AND EXISTS(SELECT 1 FROM ownership o WHERE o.story=${alias}.id) THEN 'guest'
        ELSE 'unknown' END`;
export type Story = {
    submission_kind?: "staff" | "guest" | "ai" | "unknown";
    id: number;
    public_id: string;
    public_updated_at?: string | null;
    active_supports: number;
    unique_read_count?: number | string;
    public_comment_count?: number;
    has_continuation?: number;
    author_alias: string | null;
    locale: string;
    category_key: string;
    subtopic: string | null;
    title: string;
    body: string;
    published_at: string;
};
// Historical fixtures can have a public snapshot without revision history.
// A subsequent edit may retain the title or the body. Never treat its entire
// unapproved text, or a missing pointer after approval, as a legacy snapshot.
// In the normal linked path the composite primary key gives a single lookup.
export function approvedEdition(table: "stories" | "s") {
    return `(CASE WHEN ${table}.public_revision IS NULL THEN
        ${table}.ever_public=1 AND NOT EXISTS (
            SELECT 1 FROM write_revisions draft WHERE draft.story=${table}.id
            AND (draft.status='approved' OR (draft.title=${table}.title AND draft.body=${table}.body))
        )
    ELSE EXISTS (
        SELECT 1 FROM write_revisions edition
        WHERE edition.story=${table}.id AND edition.revision=${table}.public_revision
        AND edition.status='approved' AND edition.title=${table}.title AND edition.body=${table}.body
        AND (${table}.author_display_name IS NULL OR edition.author_display_name=${table}.author_display_name)
    ) END)`;
}
export const visibleAs = (table: "stories" | "s") =>
    `${table}.status='public' AND ${table}.approved=1 AND ${table}.deleted_at IS NULL AND ${table}.published_at<=? AND ` +
    approvedEdition(table);
export const visible = visibleAs("stories");
export const iso = (v: string) => v.replace(" ", "T") + "+00:00";
// Activity belongs to the already ranked, bounded page. Replies, AI comments,
// pending revisions and future publications must not inflate public card counts.
export const cardQuery = (
    pageSql: string,
) => `SELECT card.*, ${submissionKind("card")} AS submission_kind,
    (SELECT count(*) FROM reader_comments m WHERE m.story=card.id
        AND m.parent IS NULL AND m.origin!='ai' AND m.status='public'
        AND m.approved=1 AND m.published_at<=?) AS public_comment_count,
    EXISTS(SELECT 1 FROM reader_continuations n WHERE n.story=card.id
        AND n.status='public' AND n.approved=1 AND n.published_at<=?) AS has_continuation
    FROM (${pageSql}) card`;

export const byNewest = " ORDER BY published_at DESC,id DESC LIMIT ? OFFSET ?";
export type Bindings = {
    DB: D1Database;
    ASSETS?: Fetcher;
    LAB?: string;
    WORKSPACE?: true;
    PRODUCTION?: true;
    PUBLIC_ANALYTICS?: boolean;
    SERVICES?: {
        gsc: boolean;
        ga4Report?: boolean;
        indexnow: boolean;
        local: boolean;
        delivery?: boolean;
        scopes?: Record<
            "advanced" | "delivery" | "ads",
            import("./measurement-regions").ApprovalScope
        >;
        advanced?: boolean;
        ads: boolean;
    };
    OPERATOR_EMAIL?: string;
    OPERATOR_NAME?: string;
    PRIVACY_EMAIL?: string;
    OPERATOR_NOTICES?: Record<string, string>;
    INDEX_HEADER_MODE?: string;
    DISCOVERY_JOBS?: "synthetic";
    DISCOVERY_FAULT?: "timeout" | "quota" | "denied" | "redirect" | "invalid";
    DISCOVERY_PASS?: "indexed" | "excluded";
    SCHEDULER_OWNER?: "worker-lab" | "legacy";
    ALERT_SINK?: "local";
    TEST_RETENTION?: { rejected?: number; resolved?: number; deleted?: number };
    DISCOVERY_SAMPLE?: "ads" | "key" | "both";
    CLOCK?: string;
    TEST_MFA_KEY?: string;
    TEST_KEY?: string;
    TEST_TAGS?: "analytics" | "both";
    TEST_TRAFFIC?: "aggregate";
    AUTOMATION_LAB?: "synthetic";
    AUTOMATION_LAB_NOTICE_SINCE?: string;
    AUTOMATION_LAB_MONTHLY_CENTS?: number;
};
export const isWorkspace = (env: Bindings) =>
    env.WORKSPACE === true && env.LAB === "workspace" && !env.PRODUCTION;
export const isProduction = (env: Bindings) =>
    env.PRODUCTION === true && env.LAB === undefined && !env.WORKSPACE;
// Hosted credentials and moderated writes are shared by the two sealed
// Workers. Admission and search indexing stay specific to each entrypoint.
export const isHosted = (env: Bindings) =>
    isWorkspace(env) || isProduction(env);
export const enabledRuntime = (env: Bindings) =>
    (env.LAB === "synthetic" && !env.WORKSPACE && !env.PRODUCTION) ||
    isHosted(env);
export async function counts(db: D1Database, now: string, locale?: string) {
    const base =
        " FROM stories WHERE " + (locale ? "locale=? AND " : "") + visible;
    const args = locale ? [locale, now] : [now];
    // Total visible stories, including repetitions, define the fixed story slices.
    // Eligibility for an individual landing uses distinct normalized texts only.
    const queries = [
        "SELECT locale, category_key AS cat, NULL AS sub, count(*) AS total, count(DISTINCT content_hash) AS n" +
            base +
            " GROUP BY locale,category_key",
        "SELECT locale, category_key AS cat, subtopic AS sub, 0 AS total, count(DISTINCT content_hash) AS n" +
            base +
            " AND subtopic IS NOT NULL GROUP BY locale,category_key,subtopic",
    ];
    const [category, subtopic] = await db.batch<{
        locale: string;
        cat: string;
        sub: string | null;
        total: number;
        n: number;
    }>(queries.map((sql) => db.prepare(sql).bind(...args)));
    const totals = new Map<string, number>();
    for (const r of category!.results)
        totals.set(r.locale, (totals.get(r.locale) ?? 0) + r.total);
    return [
        ...Array.from(totals, ([code, n]) => ({
            code,
            n,
            path: "",
            indexable: n > 0,
        })),
        ...[...category!.results, ...subtopic!.results]
            .filter((r) => !!r.cat)
            .map((r) => ({
                code: r.locale,
                path: "/topics/" + r.cat + (r.sub ? "/" + r.sub : ""),
                n: r.n,
                indexable:
                    r.n >= (r.sub ? catalog.subMin : catalog.categoryMin),
            })),
    ];
}
export type Stats = Awaited<ReturnType<typeof counts>>;
export function alternates(stats: Stats, path: string) {
    const links = languages
        .filter((l) =>
            stats.some(
                (r) => r.path === path && r.code === l.code && r.indexable,
            ),
        )
        .map((l) => ({ code: l.code, path: "/" + l.segment + path }));
    const en = links.find((l) => l.code === catalog.fallback);
    if (en) links.push({ code: "x-default", path: en.path });
    return links;
}
// A feed needs eligibility, not full counts across the catalogue. Bound each locale probe.
export function thresholdQuery(
    db: D1Database,
    now: string,
    cat?: string,
    sub?: string,
    only?: Language,
) {
    const limit = sub ? catalog.subMin : cat ? catalog.categoryMin : 1;
    const locales = only ? [only] : languages;
    const sql =
        "WITH locales(code) AS (VALUES " +
        locales.map(() => "(?)").join(",") +
        ") SELECT code,(SELECT count(*) FROM (SELECT " +
        (cat ? "DISTINCT content_hash" : "1") +
        " FROM stories WHERE locale=code AND " +
        visible +
        (cat ? " AND category_key=? AND content_hash IS NOT NULL" : "") +
        (sub ? " AND subtopic=?" : "") +
        " LIMIT ?)) n FROM locales";
    return db
        .prepare(sql)
        .bind(
            ...locales.map((l) => l.code),
            now,
            ...(cat ? [cat] : []),
            ...(sub ? [sub] : []),
            limit,
        );
}
export async function eligible(
    db: D1Database,
    now: string,
    path: string,
    cat?: string,
    sub?: string,
    only?: Language,
): Promise<Stats> {
    const result = await thresholdQuery(db, now, cat, sub, only).all<{
        code: string;
        n: number;
    }>();
    const limit = sub ? catalog.subMin : cat ? catalog.categoryMin : 1;
    return result.results.map((r) => ({ ...r, path, indexable: r.n >= limit }));
}

// One indexed existence check per configured subtopic bounds work for busy archives.
export function subtopicQuery(
    db: D1Database,
    now: string,
    language: Language,
    cat: string,
) {
    const keys = Object.keys(language.categories[cat]?.subtopics ?? {});
    if (!keys.length) return;
    return db
        .prepare(
            "WITH choices(key) AS (VALUES " +
                keys.map(() => "(?)").join(",") +
                ") SELECT key FROM choices WHERE EXISTS (SELECT 1 FROM stories WHERE locale=? AND category_key=? AND subtopic=choices.key AND " +
                visible +
                ")",
        )
        .bind(...keys, language.code, cat, now);
}
export function supportQuery(db: D1Database, id: string, sid?: string) {
    return db
        .prepare(
            "SELECT s.active_supports AS count,EXISTS(SELECT 1 FROM support p WHERE p.story=s.id AND p.active=1 AND p.device_hash=?) AS active FROM stories s WHERE s.public_id=?",
        )
        .bind(sid ?? null, id);
}
