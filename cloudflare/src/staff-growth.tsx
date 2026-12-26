import { countrySnapshot } from "./search-snapshot";
import { description } from "./detail-data";
import { serviceStatus } from "./service-status";
import { localEnabled } from "./local-counts";
import { getContext } from "hono/context-storage";
import { publicAnalytics } from "./public-analytics";
import { Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import catalog from "../.generated/catalog.json";
import {
    enabledRuntime,
    visibleAs,
    isHosted,
    isWorkspace,
    lang,
    languages,
    iso,
    type Bindings,
    type Language,
} from "./data";
import type { ReaderApp, ReaderContext } from "./grants";
import { csrfToken, digest, recoveryHash } from "./session";
import {
    activeAdminSql,
    freshAdminSql,
    currentStaff,
    staffChallenge,
    type Staff,
} from "./staff-auth";
import { StaffPage } from "./staff-shell";
import { Pagination } from "./search-page";
import { readSettings, adSettingsBlock, analyticsBlock } from "./ads-check";

export const staffGrowth = new Hono<ReaderApp>();
const route = "/:locale/moderation/growth",
    settings = catalog.staff,
    limits = settings.evidence;
const engines = [
    "google",
    "bing",
    "yandex",
    "naver",
    "yahoo_japan",
    "duckduckgo",
];
const signals = ["crawled", "indexed", "excluded", "observed", "clicks"];
const problems = [
    "privacy",
    "service_error",
    "unavailable",
    "not_indexable",
    "wrong_canonical",
    "sitemap_errors",
    "missing_link",
    "stalled_job",
    "quota",
    "category_gap",
    "subtopic_gap",
];
const columns = ["engine", "locale", "url", "signal", "observed_at", "value"];
const search = ["locale", "indexed_pages", "impressions", "clicks"];
const ads = ["locale", "ad_impressions", "earnings", "currency"];
const extended = [...ads, "ad_page_views", "active_view_pct"];
const formatFields = [
    "engine",
    "source",
    "confidence",
    "locale",
    "category",
    "version",
    "url",
    "signal",
    "observed_at",
    "value",
] as const;
const epoch = () => Math.floor(Date.now() / 1000);
const uuid = (s: string) =>
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
        s,
    );
const month = (s: string) => /^\d{4}-(?:0[1-9]|1[0-2])$/.test(s);
const locale = (code: string) => languages.find((item) => item.code === code);
const encode = (s: string) => new TextEncoder().encode(s);
const notice = "__Host-lavbe-growth";
const cookies = {
    path: "/",
    httpOnly: true,
    secure: true,
    sameSite: "Strict",
    maxAge: limits.preview_minutes * 60,
} as const;
type Screen = {
    c: ReaderContext;
    staff: Staff;
    l: Language;
    site: string;
    base: string;
    now: string;
};
type Fields = Record<string, string>;
type RecordItem = {
    engine: string;
    locale: string;
    uuid: string;
    signal: string;
    observed_at: string;
    value: string | null;
    line: number;
};
type Item = RecordItem & {
    id: string;
    version: string;
    revision: string;
    published: string;
    updated: string | null;
};
type Batch = { items: Item[]; total: number };
type Upload = (ctx: Screen) => Promise<Response>;

function reportingOrigin(c: ReaderContext) {
    return isHosted(c.env) ? new URL(c.req.url).origin : settings.growthOrigin;
}

export function indexNowSummary(env: Bindings, l: Language) {
    // Production exposes delivery history here, not the scheduler's credentials
    // or switch. Only the workspace is guaranteed to have sending disabled.
    return isWorkspace(env) ? l.moderation.workspace_disabled : l.growth.jobs;
}

function endpoint(path: string, handle: Upload) {
    const execute = async (c: ReaderContext) => {
        const l = lang(c.req.param("locale") ?? ""),
            staff = await currentStaff(c);
        if (
            !l ||
            !staff?.admin ||
            !enabledRuntime(c.env) ||
            !/^https:\/\/[a-z0-9.-]+\.invalid$/.test(settings.growthOrigin)
        )
            return c.notFound();
        if (path !== "GET" && !staff.fresh) return c.notFound();
        return handle({
            c,
            l,
            staff,
            site: await digest(reportingOrigin(c)),
            base: "/" + l.segment + "/moderation/growth",
            now: c.get("now"),
        });
    };
    if (path === "GET") staffGrowth.get(route, execute);
    else staffGrowth.post(route + path, execute);
}
const url = (code: string, id: string) =>
    reportingOrigin(getContext<ReaderApp>()) +
    "/" +
    locale(code)!.segment +
    "/confession/" +
    id;
const auth = (ctx: Screen) => [ctx.staff.session, epoch()];
function redirect(ctx: Screen, message: string, period?: string) {
    setCookie(ctx.c, notice, message, cookies);
    return ctx.c.redirect(
        ctx.base +
            (period ? "?month=" + period : "") +
            (message === "monthly" || message === "invalid"
                ? "#monthly-import"
                : "#evidence-import"),
        303,
    );
}
async function csv(
    c: ReaderContext,
    field: string,
    bound: number,
    lines: number,
) {
    const form = await c.req.formData().catch(() => null);
    if (!form) return;
    const files = form.getAll(field);
    const file = files[0];
    if (
        files.length !== 1 ||
        !file ||
        typeof file === "string" ||
        !file.size ||
        file.size > bound ||
        !file.name.toLowerCase().endsWith(".csv")
    )
        return;
    try {
        const raw = new TextDecoder("utf-8", { fatal: true }).decode(
            await file.arrayBuffer(),
        );
        const rows = raw
            .replace(/(?:\r\n|\r|\n)$/, "")
            .split(/\r\n|\r|\n/, lines + 2);
        if (rows.length < 2 || rows.length > lines + 1) return;
        const records = rows.map((row) =>
            row.split(",", 8).map((cell) => {
                const v =
                    cell.length >= 2 &&
                    cell.startsWith('"') &&
                    cell.endsWith('"')
                        ? cell.slice(1, -1)
                        : cell;
                if (/^\s|[\x00-\x1f\x7f"]/.test(v)) throw Error("Invalid CSV");
                return v;
            }),
        );
        return { form, header: records.shift()!.join(","), records };
    } catch {
        return;
    }
}
function decimalCount(s: string) {
    return /^\d{1,15}$/.test(s);
}
function aggregate(input: string[], searching: boolean) {
    const [code, a, b, c, pages = "", percent = ""] = input;
    if (
        !code ||
        !locale(code) ||
        a === undefined ||
        b === undefined ||
        c === undefined
    )
        return;
    if (searching) {
        if (
            (a !== "" && !decimalCount(a)) ||
            !decimalCount(b) ||
            !decimalCount(c) ||
            Number(c) > Number(b)
        )
            return;
        return {
            locale: code,
            indexed_pages: a || null,
            impressions: b,
            clicks: c,
        };
    }
    if (
        !decimalCount(a) ||
        !/^-?[0-9]{1,12}(?:\.[0-9]{1,4})?$/.test(b) ||
        !/^[A-Z]{3}$/.test(c) ||
        (pages && !decimalCount(pages)) ||
        (percent &&
            (!/^\d{1,3}(?:\.\d{1,2})?$/.test(percent) || Number(percent) > 100))
    )
        return;
    return {
        locale: code,
        ad_impressions: a,
        earnings: b,
        currency: c,
        ad_page_views: pages || null,
        active_view_pct: percent || null,
    };
}

endpoint("", async (ctx) => {
    const { c, staff, now } = ctx,
        db = c.env.DB;
    const parsed = await csv(
        c,
        "report",
        settings.monthlyUploadKb * 1024,
        languages.length,
    );
    const invalid = () => redirect(ctx, "invalid");
    if (!parsed) return invalid();
    const { form, header, records } = parsed;
    const period = form.get("month"),
        schema = [search, ads, extended].find(
            (cols) => cols.join(",") === header,
        );
    if (
        !schema ||
        !period ||
        typeof period !== "string" ||
        form.getAll("month").length !== 1 ||
        !month(period) ||
        period > now.slice(0, 7)
    )
        return invalid();
    const isSearch = schema === search;
    const rows = records.map((row) =>
        row.length === schema.length ? aggregate(row, isSearch) : undefined,
    );
    if (
        rows.some((row) => !row) ||
        new Set(rows.map((row) => row?.locale)).size !== rows.length
    )
        return invalid();
    // Each source owns its fields. Replacing the short ad format must clear
    // stale page-view and Active View denominators, without touching search.
    const keys = (isSearch ? search : extended).slice(1),
        source = isSearch ? "search" : "ads";
    const stamp = source + "_updated_at";
    const sql =
        "INSERT INTO growth_months(month,locale," +
        keys.join(",") +
        "," +
        stamp +
        ") SELECT ?,json_extract(value,'$.locale')," +
        keys.map((k) => "json_extract(value,'$." + k + "')").join(",") +
        ",? FROM json_each(?) WHERE changes()=1 ON CONFLICT(month,locale) DO UPDATE SET " +
        [...keys, stamp].map((k) => k + "=excluded." + k).join(",");
    const [change] = await db.batch([
        db
            .prepare(
                "INSERT INTO staff_audit(actor,action,target) SELECT ?,'import_metrics',? WHERE EXISTS(" +
                    freshAdminSql +
                    ") RETURNING 1",
            )
            .bind(staff.id, "growth_" + source, ...auth(ctx)),
        db.prepare(sql).bind(period, now, JSON.stringify(rows)),
    ]);
    return change?.results.length
        ? redirect(ctx, "monthly", period)
        : c.notFound();
});

function timestamp(raw: string) {
    if (
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/.test(
            raw,
        )
    )
        return;
    const local = new Date(raw.slice(0, 19) + "Z");
    const normalized = new Date(raw);
    if (
        raw.endsWith("-00:00") ||
        !Number.isFinite(+local) ||
        !Number.isFinite(+normalized) ||
        local.toISOString().slice(0, 19) !== raw.slice(0, 19)
    )
        return;
    return normalized.toISOString().slice(0, 19).replace("T", " ");
}
function parseObservation(
    fields: string[],
    now: string,
    line: number,
): RecordItem | undefined {
    const [engine, code, address, signal, date, raw] = fields;
    if (
        fields.length !== 6 ||
        !engine ||
        !engines.includes(engine) ||
        !code ||
        !locale(code) ||
        !address ||
        !signal ||
        !signals.includes(signal) ||
        !date ||
        raw === undefined
    )
        return;
    const id = address.slice(-36),
        at = timestamp(date);
    if (!uuid(id) || url(code, id) !== address || !at || at > now) return;
    if (
        raw &&
        (!["observed", "clicks"].includes(signal) ||
            !/^[1-9]\d{0,18}$/.test(raw) ||
            BigInt(raw) > 9223372036854775807n)
    )
        return;
    return {
        engine,
        locale: code,
        uuid: id,
        signal,
        observed_at: at,
        value: raw || null,
        line,
    };
}

const evidenceScope = visibleAs("s");
const publicIdentity =
    "CAST(s.id AS TEXT) id,CAST(s.visibility_version AS TEXT) version,CAST(coalesce(s.public_revision,0) AS TEXT) revision,s.published_at published,s.public_updated_at updated";
async function snapshot(ctx: Screen, items: RecordItem[]) {
    const rows = await ctx.c.env.DB.prepare(
        "SELECT s.public_id,s.locale," +
            publicIdentity +
            " FROM stories s WHERE s.public_id IN (SELECT json_extract(value,'$.uuid') FROM json_each(?)) AND " +
            evidenceScope +
            " AND EXISTS(" +
            freshAdminSql +
            ")",
    )
        .bind(JSON.stringify(items), ctx.now, ...auth(ctx))
        .all<
            Pick<
                Item,
                "id" | "version" | "revision" | "published" | "updated"
            > & { public_id: string; locale: string }
        >();
    const records = new Map(rows.results.map((row) => [row.public_id, row]));
    const result: Item[] = [];
    for (const item of items) {
        const match = records.get(item.uuid);
        if (
            !match ||
            item.locale !== match.locale ||
            item.observed_at < match.published ||
            (match.updated && item.observed_at < match.updated)
        )
            return item.line;
        const { public_id, ...values } = match;
        if (
            "id" in item &&
            Object.entries(values).some(
                ([key, value]) => item[key as keyof typeof item] !== value,
            )
        )
            return item.line;
        result.push({ ...item, ...values });
    }
    return result;
}

async function proof(ctx: Screen, token: string) {
    const { c, site, staff, l } = ctx;
    const ref = await recoveryHash(
        c,
        JSON.stringify([
            "staff-growth",
            site,
            staff.id,
            staff.session,
            l.code,
            token,
        ]),
    );
    const material = await recoveryHash(c, "staff-growth-preview:v1");
    const key = await crypto.subtle.importKey(
        "raw",
        Uint8Array.from(material.match(/../g)!, (v) => parseInt(v, 16)),
        "AES-GCM",
        false,
        ["encrypt", "decrypt"],
    );
    return { ref, key, additionalData: encode(ref) };
}
async function review(ctx: Screen, token: string) {
    if (!uuid(token) || !ctx.staff.fresh) return;
    const { ref, key, additionalData } = await proof(ctx, token);
    const row = await ctx.c.env.DB.prepare(
        "SELECT ciphertext,iv FROM staff_growth_previews WHERE token_hash=? AND session_hash=? AND expires>unixepoch() AND EXISTS(" +
            freshAdminSql +
            ")",
    )
        .bind(ref, ctx.staff.session, ...auth(ctx))
        .first<{ ciphertext: number[]; iv: number[] }>();
    if (!row) return;
    try {
        const plain = await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: new Uint8Array(row.iv), additionalData },
            key,
            new Uint8Array(row.ciphertext),
        );
        const batch: Batch = JSON.parse(new TextDecoder().decode(plain));
        return { ...batch, ref };
    } catch {
        return;
    }
}
endpoint("/evidence/preview", async (ctx) => {
    const file = await csv(
        ctx.c,
        "evidence_file",
        limits.import_bytes,
        limits.import_rows,
    );
    if (!file || file.header !== columns.join(","))
        return redirect(ctx, "import_invalid");
    const seen = new Map<string, RecordItem>();
    for (const [i, fields] of file.records.entries()) {
        const item = parseObservation(fields, ctx.now, i + 2);
        if (!item) return redirect(ctx, "row-" + (i + 2));
        const key = [
            item.engine,
            item.locale,
            item.uuid,
            item.signal === "excluded" ? "indexed" : item.signal,
            item.observed_at,
        ].join("|");
        const old = seen.get(key);
        if (old && (old.signal !== item.signal || old.value !== item.value))
            return redirect(ctx, "row-" + (i + 2));
        if (!old) seen.set(key, item);
    }
    const items = await snapshot(ctx, [...seen.values()]);
    if (typeof items === "number") return redirect(ctx, "row-" + items);
    const token = crypto.randomUUID(),
        iv = crypto.getRandomValues(new Uint8Array(12));
    const { ref, key, additionalData } = await proof(ctx, token);
    const ciphertext = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData },
        key,
        encode(JSON.stringify({ items, total: file.records.length })),
    );
    const saved = await ctx.c.env.DB.prepare(
        "INSERT INTO staff_growth_previews(token_hash,session_hash,ciphertext,iv,expires) SELECT ?,?,?,?,unixepoch()+? WHERE EXISTS(" +
            freshAdminSql +
            ") RETURNING 1",
    )
        .bind(
            ref,
            ctx.staff.session,
            ciphertext,
            iv,
            limits.preview_minutes * 60,
            ...auth(ctx),
        )
        .first();
    return saved ? redirect(ctx, "preview-" + token) : ctx.c.notFound();
});

const incoming =
    "WITH incoming AS (SELECT " +
    [
        "id",
        "uuid",
        "locale",
        "version",
        "revision",
        "published",
        "updated",
        "engine",
        "signal",
        "observed_at",
    ]
        .map((key) => "json_extract(value,'$." + key + "') " + key)
        .join(",") +
    ",CAST(json_extract(value,'$.value') AS INTEGER) amount FROM json_each(?)) ";
endpoint("/evidence/confirm", async (ctx) => {
    const { c, staff, now, site } = ctx,
        db = c.env.DB;
    const form = await c.req.formData().catch(() => null);
    if (!form) return c.body(null, 400);
    const token = form.get("evidence_preview");
    const expired = () => redirect(ctx, "import_expired");
    if (
        typeof token !== "string" ||
        form.getAll("evidence_preview").length !== 1
    )
        return expired();
    const batch = await review(ctx, token);
    if (!batch) return expired();
    if (
        form.getAll("evidence_verified").length !== 1 ||
        form.get("evidence_verified") !== "1"
    )
        return redirect(ctx, "required-" + token);
    const rows = JSON.stringify(batch.items);
    // The single-use claim and the full write run in one D1 transaction. A
    // revoked grant, changed publication, or conflict fails the entire CSV.
    const claim = db
        .prepare(
            incoming +
                "DELETE FROM staff_growth_previews WHERE token_hash=? AND session_hash=? AND expires>unixepoch() AND EXISTS(" +
                freshAdminSql +
                ")" +
                " AND NOT EXISTS(SELECT 1 FROM incoming i LEFT JOIN stories s ON s.id=i.id AND s.public_id=i.uuid AND s.locale=i.locale" +
                " AND CAST(s.visibility_version AS TEXT)=i.version AND CAST(coalesce(s.public_revision,0) AS TEXT)=i.revision" +
                " AND s.published_at=i.published AND s.public_updated_at IS i.updated AND " +
                evidenceScope +
                " WHERE s.id IS NULL OR i.observed_at>? OR EXISTS(SELECT 1 FROM growth_observations e" +
                " WHERE e.site_key=? AND e.story=s.id AND e.visibility_version=s.visibility_version AND e.public_revision_id=coalesce(s.public_revision,0)" +
                " AND e.engine=i.engine AND e.source='operator' AND e.observed_at=i.observed_at AND ((e.signal=i.signal AND e.value IS NOT i.amount)" +
                " OR (e.signal IN ('indexed','excluded','unknown') AND i.signal IN ('indexed','excluded') AND e.signal<>i.signal)))) RETURNING 1",
        )
        .bind(rows, batch.ref, staff.session, ...auth(ctx), now, now, site);
    const write = db
        .prepare(
            incoming +
                "INSERT INTO growth_observations(site_key,story,visibility_version,public_revision_id,engine,source,signal,observed_at,value,created_at)" +
                " SELECT ?,id,version,revision,engine,'operator',signal,observed_at,amount,? FROM incoming WHERE changes()=1 ON CONFLICT DO NOTHING RETURNING 1",
        )
        .bind(rows, site, now);
    const [won, inserted] = await db.batch([
        claim,
        write,
        db
            .prepare(
                "INSERT INTO staff_audit(actor,action,target) SELECT ?,'import_evidence','growth_evidence' WHERE changes()>0",
            )
            .bind(staff.id),
        // A failed attestation cannot become actionable if a grant is restored.
        db
            .prepare(
                "DELETE FROM staff_growth_previews WHERE token_hash=? AND session_hash=?",
            )
            .bind(batch.ref, staff.session),
    ]);
    if (!won?.results.length) return expired();
    const saved = inserted!.results.length;
    return redirect(ctx, "saved-" + saved + "-" + (batch.total - saved));
});

function filters(ctx: Screen) {
    const date = (s: string) =>
        s >= "1970-01-01" &&
        s <= ctx.now.slice(0, 10) &&
        !!timestamp(s + "T00:00:00Z");
    const page = (s: string) => /^[1-9][0-9]{0,5}$/.test(s);
    const rules: Record<string, (s: string) => boolean> = {
        language: (v) => !!locale(v),
        device: (v) => ["DESKTOP", "MOBILE", "TABLET"].includes(v),
        country: (v) => /^[A-Z]{3}$/.test(v),
        month,
        engine: (v) => engines.includes(v),
        category: (v) => Object.hasOwn(ctx.l.categories, v),
        problem: (v) => problems.includes(v),
        signal: (v) => [...signals, "delivered", "unknown"].includes(v),
        from: date,
        to: date,
        version: (v) => /^(?:0|[1-9][0-9]{0,15})$/.test(v),
        observations_page: page,
        countries_page: page,
        legacy_page: page,
        staff_page: page,
        details: (v) => v === "1",
    };
    const out: Fields = {};
    for (const [key, values] of Object.entries(ctx.c.req.queries())) {
        if (!Object.hasOwn(rules, key) || values?.length !== 1) return;
        if (!values[0]) continue;
        if (!rules[key]!(values[0])) return;
        out[key] = values[0];
    }
    if (out.to && out.from && out.to < out.from) return;
    return out;
}
type Observation = {
    engine: string;
    source: string;
    signal: string;
    locale: string;
    category: string;
    version: string;
    public_id: string;
    observed_at: string;
    value: string | null;
};
type Group = {
    engine: string;
    source: string;
    signal: string;
    amount: number;
    latest: string;
};
function publicScope(ctx: Screen, q: Fields, guard: string) {
    const args = [ctx.now, ...auth(ctx)];
    let where = evidenceScope + " AND EXISTS(" + guard + ")";
    for (const [k, field] of [
        ["language", "locale"],
        ["category", "category_key"],
        ["version", "visibility_version"],
    ] as const) {
        if (q[k]) {
            where += " AND s." + field + "=?";
            args.push(q[k]!);
        }
    }
    return { where, args };
}

function evidence(ctx: Screen, q: Fields, guard = freshAdminSql) {
    const { where, args } = publicScope(ctx, q, guard),
        db = ctx.c.env.DB;
    const catalogue =
        "WITH catalogue AS (SELECT s.id,s.locale,s.category_key category,s.public_id,s.visibility_version version," +
        "coalesce(s.public_revision,0) revision,max(s.published_at,coalesce(s.public_updated_at,s.published_at)) start" +
        " FROM stories s WHERE " +
        where +
        ")";
    const eligible = db
        .prepare(catalogue + " SELECT count(*) amount FROM catalogue")
        .bind(...args);
    const join = (table: string) =>
        " FROM catalogue c JOIN " +
        table +
        " e ON e.story=c.id AND e.visibility_version=c.version AND e.public_revision_id=c.revision AND e.site_key=?";
    const candidates = [
        "SELECT c.*,e.engine,e.source,e.signal,e.observed_at,CAST(e.value AS TEXT) value" +
            join("growth_observations") +
            " WHERE e.observed_at>=c.start",
    ];
    args.push(ctx.site);
    if (!q.engine || q.engine === "google") {
        candidates.push(
            "SELECT c.*,'google','api',e.signal,e.checked_at,NULL" +
                join("growth_inspections") +
                " WHERE e.checked_at>=c.start",
            "SELECT c.*,'google','api','crawled',e.last_crawled_at,NULL" +
                join("growth_inspections") +
                " WHERE e.last_crawled_at>=c.start AND e.last_crawled_at<=e.checked_at AND e.checked_at<=?",
        );
        args.push(ctx.site, ctx.site, ctx.now);
    }
    if (!q.engine) {
        candidates.push(
            "SELECT c.*,'IndexNow','api','delivered',e.delivered_at,NULL" +
                join("growth_deliveries") +
                " WHERE e.delivered_at>=c.start AND e.response_code IN (200,202) AND e.event_type IN ('publish','restore','update_continuation')",
        );
        args.push(ctx.site);
    }
    // Filter by time before ranking, but only then filter the latest verdict.
    // An exclusion supersedes an earlier index check, while a click never does.
    let condition = "observed_at<=?";
    args.push(ctx.now);
    if (q.from) {
        condition += " AND observed_at>=?";
        args.push(q.from + " 00:00:00");
    }
    if (q.to) {
        condition += " AND observed_at<=?";
        args.push(q.to + " 23:59:59");
    }
    if (q.engine) {
        condition += " AND engine=?";
        args.push(q.engine);
    }
    if (q.signal) args.push(q.signal);
    const sql =
        catalogue +
        ", observations AS (" +
        candidates.join(" UNION ALL ") +
        "), ranked AS (" +
        "SELECT *,ROW_NUMBER() OVER(PARTITION BY id,engine,source,CASE WHEN signal IN ('indexed','excluded','unknown') THEN 'verdict' ELSE signal END" +
        " ORDER BY observed_at DESC,signal) recency FROM observations WHERE " +
        condition +
        ")," +
        " facts AS (SELECT * FROM ranked WHERE recency=1" +
        (q.signal ? " AND signal=?" : "") +
        ") ";
    const groups = db
        .prepare(
            sql +
                "SELECT engine,source,signal,count(DISTINCT id) amount,max(observed_at) latest FROM facts" +
                " GROUP BY engine,source,signal ORDER BY latest DESC,engine,signal,source",
        )
        .bind(...args);
    const rows = (limit: number, offset = 0) =>
        db
            .prepare(
                sql +
                    "SELECT locale,category,CAST(version AS TEXT) version,public_id,engine,source,signal,observed_at,value FROM facts" +
                    " ORDER BY observed_at DESC,id,engine,source,signal LIMIT ? OFFSET ?",
            )
            .bind(...args, limit, offset);
    return { eligible, groups, rows };
}

function present(row: Observation) {
    return {
        ...row,
        confidence: row.source === "api" ? "verified" : "attested",
        url: url(row.locale, row.public_id),
        observed_at: iso(row.observed_at),
    };
}
function cell(value: string | null) {
    let s = value ?? "";
    if (/^[\x00-\x20]*[=+@-]|^[\t\r\n]/.test(s)) s = "'" + s;
    return /[,"\r\n]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
}
endpoint("/evidence/export", async (ctx) => {
    const { c, l } = ctx,
        db = c.env.DB,
        q = filters(ctx);
    if (!q) return c.notFound();
    const cap = limits.export_rows;
    const [grant, data] = await db.batch<Observation>([
        db.prepare(freshAdminSql).bind(...auth(ctx)),
        evidence(ctx, q).rows(cap + 1),
    ]);
    if (!grant?.results.length) return c.notFound();
    if (data!.results.length > cap)
        return c.text(
            l.evidence.export_limit.replace(":rows", String(cap)),
            422,
        );
    const lines = data!.results.map((row) => {
        const item = present(row);
        return formatFields.map((key) => cell(item[key])).join(",");
    });
    return c.body([formatFields.join(","), ...lines, ""].join("\r\n"), 200, {
        "Content-Type": "text/csv; charset=UTF-8",
        "Content-Disposition": 'attachment; filename="search-observations.csv"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Robots-Tag": "noindex",
    });
});

type ReviewPair = {
    locale: string;
    public_id: string;
    other: string;
    title: string;
    excerpt: string;
};
type Coverage = {
    links: number;
    guest: number;
    staff: number;
    fiction: number;
    titles: number;
    updated: string;
    checked: number;
    indexed_count: number;
    latest: string | null;
    locale: string;
    category: string;
    sub: string | null;
    n: number;
};
type Issue = {
    locale: string;
    problem: string;
    amount: number;
    checked_at: string;
};
type Stats = {
    locale: string;
    items: number;
    fiction: number;
    titles: number;
    bodies: number;
    language: number;
    form: number;
    approved: number;
    rejected: number;
    pending: number;
};
const feedDecisions = ["approved", "pending", "rejected"] as const;
type ReviewStat = (typeof feedDecisions)[number] | "form";
type Sample = {
    locale: string;
    checked: number;
    indexed_count: number;
    latest: string;
};
type Metrics = {
    locale: string;
    indexed_pages: number | null;
    clicks: number | null;
    impressions: number | null;
    search_updated_at: string | null;
    ad_impressions: number | null;
    ad_page_views: number | null;
    active_view_pct: string | null;
    earnings: string | null;
    currency: string | null;
    ads_updated_at: string | null;
};
type Performance = {
    locale: string;
    country: string;
    clicks: number;
    impressions: number;
    position: number | null;
    api?: number;
    limited: number;
    incomplete: number;
    delayed: number;
    updated_at: string;
    days: number;
    total: number;
};
type Delivery = {
    last_delivery: string | null;
    pending: number;
    failed: number;
    retrying: number;
    oldest: string | null;
};
type Measured = { locale: string; responses: number; slot_responses: number };
type FieldRows<T> = { results: T[] };
function group<T extends { locale: string }>(rows: T[]) {
    return new Map(rows.map((item) => [item.locale, item]));
}
function coverage(ctx: Screen, q: Fields, rows: Coverage[], issues: Issue[]) {
    const available = new Map(
        rows.map((r) => [[r.locale, r.category, r.sub].join("/"), r]),
    );
    const selected = languages.filter(
        (l) => !q.language || q.language === l.code,
    );
    const categories = Object.keys(ctx.l.categories).filter(
        (cat) => !q.category || q.category === cat,
    );
    const sections = selected.map((l) => {
        const topics = categories.flatMap((cat) =>
            [null, ...Object.keys(ctx.l.categories[cat]!.subtopics)].map(
                (sub) => {
                    const metrics = available.get([l.code, cat, sub].join("/"));
                    const count = metrics?.n ?? 0;
                    const threshold = sub
                        ? catalog.subMin
                        : catalog.categoryMin;
                    return {
                        cat,
                        sub,
                        count,
                        threshold,
                        gap: Math.max(0, threshold - count),
                        metrics,
                    };
                },
            ),
        );
        const category_gap = topics.reduce(
            (v, t) => (t.sub ? v : v + t.gap),
            0,
        );
        const subtopic_gap = topics.reduce(
            (v, t) => (t.sub ? v + t.gap : v),
            0,
        );
        for (const [problem, amount] of Object.entries({
            category_gap,
            subtopic_gap,
        }))
            if (amount)
                issues.push({
                    problem,
                    amount,
                    locale: l.code,
                    checked_at: ctx.now,
                });
        return { l, topics, category_gap, subtopic_gap };
    });
    return {
        sections,
        issues: issues
            .filter(
                (row) =>
                    row.amount > 0 && (!q.problem || row.problem === q.problem),
            )
            .sort(
                (a, b) =>
                    problems.indexOf(a.problem) - problems.indexOf(b.problem) ||
                    a.locale.localeCompare(b.locale),
            ),
    };
}

async function dashboard(ctx: Screen, q: Fields) {
    const { c, now, site } = ctx,
        db = c.env.DB;
    // Only aggregate reports use the ordinary admin session. The URL-level
    // detail view and exports retain a fresh MFA check in the D1 transaction.
    const guard = q.details ? freshAdminSql : activeAdminSql;
    const latest = await db
        .prepare(
            "SELECT max(month) month FROM growth_months WHERE month<=? AND EXISTS(" +
                guard +
                ")",
        )
        .bind(now.slice(0, 7), ...auth(ctx))
        .first<string>("month");
    const period = q.month ?? latest ?? now.slice(0, 7);
    const report = evidence(ctx, q, guard),
        page = Number(q.observations_page || 1),
        countriesPage = Number(q.countries_page || 1);
    // Catalogue coverage and health are independent of the evidence window.
    const scope = publicScope(
        ctx,
        { language: q.language ?? "", category: q.category ?? "" },
        guard,
    );
    const base = " FROM stories s WHERE " + scope.where;
    // One breadcrumb per visible story to its category and, when set, its subtopic.
    // Legacy imports default to guest in storage. Do not infer authorship from that default.
    const measures =
        "count(DISTINCT content_hash) n,count(*) links," +
        "sum(kind='staff') staff,sum(kind='guest') guest,sum(kind='ai') fiction," +
        "count(*)-count(DISTINCT trim(folded_title)) titles,max(updated) updated," +
        "count(checked_at) checked,sum(signal='indexed') indexed_count,max(checked_at) latest";
    const coverageQuery =
        "WITH items AS MATERIALIZED (SELECT s.locale,s.category_key category,s.subtopic sub,s.content_hash,s.folded_title," +
        "coalesce(s.public_updated_at,s.published_at) updated, CASE WHEN s.origin='ai' THEN 'ai' " +
        "WHEN s.origin='staff' OR s.staff_actor IS NOT NULL THEN 'staff' " +
        "WHEN s.origin='guest' AND EXISTS(SELECT 1 FROM ownership o WHERE o.story=s.id) THEN 'guest' ELSE 'unknown' END kind," +
        "i.checked_at,i.signal FROM stories s LEFT JOIN growth_inspections i ON i.story=s.id AND i.site_key=? " +
        "AND i.visibility_version=s.visibility_version AND i.public_revision_id=coalesce(s.public_revision,0) " +
        "AND i.checked_at=(SELECT max(g.checked_at) FROM growth_inspections g WHERE g.site_key=i.site_key AND g.story=s.id " +
        "AND g.visibility_version=s.visibility_version AND g.public_revision_id=coalesce(s.public_revision,0) " +
        "AND g.checked_at>=max(coalesce(s.public_updated_at,s.published_at),datetime(?,?)) AND g.checked_at<=?) WHERE " +
        scope.where +
        ") SELECT locale,category,NULL sub," +
        measures +
        " FROM items GROUP BY locale,category" +
        " UNION ALL SELECT locale,category,sub," +
        measures +
        " FROM items WHERE sub IS NOT NULL GROUP BY locale,category,sub";
    // Review only. Neither the prefix nor a title match is proof of duplication.
    // Scope guards above also run in the same batch as this fresh-MFA query.
    const reviewQuery =
        "WITH candidates AS (SELECT s.id,s.locale,s.public_id," +
        "lag(s.public_id) OVER(PARTITION BY s.locale,s.content_hash ORDER BY s.id) exact_match," +
        "CASE WHEN length(trim(s.folded_title))>=8 THEN lag(s.public_id) OVER(PARTITION BY s.locale,trim(s.folded_title) ORDER BY s.id) END similar_title," +
        "CASE WHEN length(s.folded_body)>=96 THEN lag(s.public_id) OVER(PARTITION BY s.locale,substr(s.folded_body,1,96) ORDER BY s.id) END similar_text" +
        base +
        ") SELECT a.locale,a.public_id,coalesce(a.exact_match,a.similar_text,a.similar_title) other,s.title,substr(s.body,1,?) excerpt " +
        "FROM candidates a JOIN stories s ON s.id=a.id WHERE coalesce(a.exact_match,a.similar_text,a.similar_title) IS NOT NULL ORDER BY a.id DESC LIMIT ?";
    // A card can be approved for a feed even when the story accepts comments.
    // Count the form independently of review decisions and per-request ad gates.
    const statsQuery =
        "WITH items AS (SELECT s.locale,s.origin,s.folded_title,s.content_hash,s.reviews_open," +
        " CASE WHEN s.locale IN (SELECT value FROM json_each(?)) THEN 'language'" +
        " WHEN s.origin IN ('guest','staff') AND s.visibility_version>0 THEN s.ad_decision ELSE 'excluded' END state" +
        base +
        ")" +
        " SELECT locale,count(*) items,sum(origin='ai') fiction,count(*)-count(DISTINCT trim(folded_title)) titles,count(*)-count(DISTINCT content_hash) bodies," +
        "sum(reviews_open=1) form," +
        ["language", ...feedDecisions]
            .map((key) => "sum(state='" + key + "') " + key)
            .join(",") +
        " FROM items GROUP BY locale";
    const sampleQuery =
        "WITH samples AS (SELECT s.locale,i.signal,i.checked_at,row_number() OVER(PARTITION BY i.story ORDER BY i.checked_at DESC) rn" +
        " FROM growth_inspections i JOIN stories s ON s.id=i.story AND s.visibility_version=i.visibility_version AND coalesce(s.public_revision,0)=i.public_revision_id" +
        " WHERE i.site_key=? AND i.checked_at>=datetime(?,?) AND i.checked_at<=? AND i.checked_at>=coalesce(s.public_updated_at,s.published_at) AND " +
        scope.where +
        ")" +
        " SELECT locale,count(*) checked,sum(signal='indexed') indexed_count,max(checked_at) latest FROM samples WHERE rn=1 GROUP BY locale";
    const deliveryQuery =
        "SELECT max(CASE WHEN delivered_at<=? AND response_code IN (200,202) THEN delivered_at END) last_delivery," +
        " count(failed_at) failed,count(CASE WHEN delivered_at IS NULL AND failed_at IS NULL THEN 1 END) pending," +
        " count(CASE WHEN next_attempt_at IS NOT NULL AND attempts>0 AND delivered_at IS NULL AND failed_at IS NULL THEN 1 END) retrying," +
        " min(CASE WHEN delivered_at IS NULL AND failed_at IS NULL THEN created_at END) oldest FROM growth_deliveries e JOIN stories s ON s.id=e.story" +
        " WHERE e.site_key=? AND e.created_at<=? AND (?='' OR s.locale=?) AND (?='' OR s.category_key=?)" +
        " AND ((" +
        evidenceScope +
        ") OR (s.ever_public=1 AND s.status IN ('withdrawn','hidden','deleted')))" +
        " AND ((e.delivered_at IS NOT NULL AND e.delivered_at<=? AND e.response_code IN (200,202))" +
        " OR (e.delivered_at IS NULL AND (e.event_type IN ('withdraw','hide','terminal_delete') OR (s.status='public'" +
        " AND NOT EXISTS(SELECT 1 FROM growth_deliveries newer WHERE newer.site_key=e.site_key AND newer.story=e.story" +
        " AND newer.visibility_version>e.visibility_version AND newer.event_type IN ('withdraw','hide','terminal_delete'))))))";
    const language = q.language ?? "",
        country = q.country ?? "";
    // Only daily rows contribute to daily metrics. Never add the by-country
    // subset to the corresponding full language totals.
    const performance = (countries: boolean) =>
        (countries ? countrySnapshot : "") +
        (countries ? "SELECT api," : "SELECT ") +
        "locale,country,sum(clicks) clicks,sum(impressions) impressions,max(limited) limited,max(incomplete) incomplete,max(delayed) delayed," +
        " CASE WHEN max(position IS NULL AND impressions>0)=0 THEN sum(position*impressions)/nullif(sum(impressions),0) END position," +
        " max(updated_at) updated_at,count(*) days,count(*) OVER() total FROM " +
        (countries ? "countries" : "growth_performance") +
        " WHERE site_key=?1 AND period BETWEEN ?2 AND ?3 AND period<=?4" +
        " AND updated_at<=?5 AND (?6='' OR locale=?7) AND ?8=0 AND ";
    const bounds = [
        site,
        period + "-01",
        period + "-31",
        now.slice(0, 10),
        now,
        language,
        language,
        Number(!!q.category),
    ];
    const staffPage = Number(q.staff_page || 1);
    const queries = [
        db.prepare(guard).bind(...auth(ctx)),
        report.groups,
        db
            .prepare(coverageQuery)
            .bind(
                site,
                now,
                "-" + settings.inspectionDays + " days",
                now,
                ...scope.args,
            ),
        db
            .prepare(statsQuery)
            .bind(JSON.stringify(settings.excludedAds), ...scope.args),
        db
            .prepare(sampleQuery)
            .bind(
                site,
                now,
                "-" + settings.inspectionDays + " days",
                now,
                ...scope.args,
            ),
        db
            .prepare(deliveryQuery)
            .bind(
                now,
                site,
                now,
                language,
                language,
                q.category ?? "",
                q.category ?? "",
                now,
                now,
            ),
        db
            .prepare(
                "SELECT locale,problem,amount,checked_at FROM growth_checks WHERE site_key=? AND checked_at<=? AND (?='' OR locale=?) AND ?=0 AND amount>0",
            )
            .bind(site, now, language, language, Number(!!q.category)),
        db
            .prepare(
                "SELECT * FROM growth_months WHERE month=? AND (?='' OR locale=?) AND ?=0",
            )
            .bind(period, language, language, Number(!!q.category)),
        db
            .prepare(
                "SELECT locale,responses,slot_responses FROM staff_tag_months WHERE month=? AND surface='story' AND (?='' OR locale=?) AND ?=0",
            )
            .bind(period, language, language, Number(!!q.category)),
        db
            .prepare(performance(false) + "country='' GROUP BY locale,country")
            .bind(...bounds),
        db
            .prepare(
                performance(true) +
                    "country<>'' AND (?='' OR country=?) GROUP BY locale,country,api ORDER BY clicks DESC,impressions DESC,country,locale,api LIMIT ? OFFSET ?",
            )
            .bind(
                ...bounds,
                country,
                country,
                settings.pageSize,
                (countriesPage - 1) * settings.pageSize,
            ),
        db
            .prepare(
                countrySnapshot +
                    "SELECT DISTINCT country FROM countries WHERE period<=?4 AND country GLOB '[A-Z][A-Z][A-Z]'" +
                    " AND updated_at<=?5 AND (?6='' OR locale=?7) AND ?8=0 ORDER BY country LIMIT 300",
            )
            .bind(...bounds),
        db
            .prepare(
                "SELECT surface,sum(responses) responses,sum(slot_responses) slot_responses FROM public_traffic_months WHERE month=? AND (?='' OR locale=?) AND ?=0 GROUP BY surface",
            )
            .bind(period, language, language, Number(!!q.category)),
        outcomes(ctx, period, staffPage),
    ];
    if (q.details)
        queries.push(
            report.rows(limits.per_page, (page - 1) * limits.per_page),
            db
                .prepare(reviewQuery)
                .bind(...scope.args, catalog.excerpt + 16, limits.per_page),
        );
    // Only a version filter can narrow the evidence denominator beyond
    // the authorized locale totals already computed in this snapshot.
    if (q.version) queries.push(report.eligible);
    const snapshot = await db.batch<Record<string, unknown>>(queries);
    const versionCount = q.version
        ? Number(snapshot.pop()!.results[0]!.amount)
        : undefined;
    const [
        admin,
        groups,
        topics,
        stats,
        samples,
        delivery,
        issues,
        reports,
        tags,
        performanceRows,
        countries,
        regions,
        traffic,
        outcome,
        observations,
        review,
    ] = snapshot as unknown as [
        FieldRows<unknown>,
        FieldRows<Group>,
        FieldRows<Coverage>,
        FieldRows<Stats>,
        FieldRows<Sample>,
        FieldRows<Delivery>,
        FieldRows<Issue>,
        FieldRows<Metrics>,
        FieldRows<Measured>,
        FieldRows<Performance>,
        FieldRows<Performance>,
        FieldRows<{ country: string }>,
        FieldRows<Traffic>,
        FieldRows<Outcome>,
        FieldRows<Observation>?,
        FieldRows<ReviewPair>?,
    ];
    const last = Math.max(
        1,
        Math.ceil(
            groups.results.reduce((sum, g) => sum + g.amount, 0) /
                limits.per_page,
        ),
    );
    const countriesLast = Math.max(
        1,
        Math.ceil((countries.results[0]?.total ?? 0) / settings.pageSize),
    );
    const staffLast = Math.max(
        1,
        Math.ceil((outcome.results[0]?.total ?? 0) / settings.pageSize),
    );
    if (
        staffPage > staffLast ||
        !admin.results.length ||
        (q.details && page > last) ||
        countriesPage > countriesLast
    )
        return;
    return {
        period,
        page,
        last,
        traffic: traffic.results,
        staffPage,
        staffLast,
        outcome: outcome.results,
        countriesPage,
        countriesLast,
        eligible:
            versionCount ??
            stats.results.reduce((sum, row) => sum + row.items, 0),
        groups: groups.results,
        stats: group(stats.results),
        samples: group(samples.results),
        delivery: delivery.results[0]!,
        metrics: group(reports.results),
        tags: group(tags.results),
        daily: group(performanceRows.results),
        countries: countries.results,
        regions: regions.results.map((row) => row.country),
        observations: observations?.results.map(present),
        review: review?.results,
        ...coverage(ctx, q, topics.results, issues.results),
    };
}

type Board = NonNullable<Awaited<ReturnType<typeof dashboard>>>;
type Panel = { ctx: Screen; q: Fields; data: Board };
const link = (base: string, q: Fields) => base + "?" + new URLSearchParams(q);
function caption(l: Language, key: string) {
    return Object.hasOwn(l.evidence, key)
        ? l.evidence[key as keyof Language["evidence"]]
        : key;
}
function PerformancePanel({ l, row }: { l: Language; row: Performance }) {
    const g = l.growth,
        e = l.evidence;
    return (
        <article class="growth-country">
            <header>
                <strong>{row.country || e.daily}</strong> ·{" "}
                {locale(row.locale)?.native}
                {row.country && (
                    <small>
                        {e.source} · {row.api ? "Search Console API" : "—"}
                    </small>
                )}
                <small>
                    {g.updated} · {row.updated_at} UTC
                </small>
            </header>
            <dl class="growth-stats">
                <div>
                    <dt>{g.clicks}</dt>
                    <dd>{row.clicks}</dd>
                </div>
                <div>
                    <dt>{g.impressions}</dt>
                    <dd>{row.impressions}</dd>
                </div>
                <div>
                    <dt>CTR</dt>
                    <dd>
                        {row.impressions
                            ? ((100 * row.clicks) / row.impressions).toFixed(
                                  2,
                              ) + "%"
                            : g.unknown}
                    </dd>
                </div>
                <div>
                    <dt>{e.position}</dt>
                    <dd>
                        {row.position === null
                            ? g.unknown
                            : row.position.toFixed(2)}
                    </dd>
                </div>
            </dl>
            {!!row.limited && <p>{e.limited}</p>}
            {!!row.incomplete && <p>{e.incomplete}</p>}
            {!!row.delayed && <p>{e.delayed}</p>}
        </article>
    );
}

async function evidenceForm(ctx: Screen, flash: string) {
    const { l, c, base } = ctx,
        e = l.evidence;
    const label = (key: string) => caption(l, key);
    const verified = /^(preview|required)-(.+)$/.exec(flash);
    const token = verified?.[2] ?? "";
    const batch = token ? await review(ctx, token) : undefined;
    const items = batch ? await snapshot(ctx, batch.items) : undefined;
    const preview = Array.isArray(items) ? items : null;
    const saved = /^saved-(\d{1,5})-(\d{1,5})$/.exec(flash);
    const error =
        (verified && !preview) || flash === "import_expired"
            ? e.import_expired
            : verified?.[1] === "required"
              ? e.import_required
              : flash === "import_invalid"
                ? e.import_invalid
                : /^row-\d{1,5}$/.test(flash)
                  ? e.import_row.replace(":row", flash.slice(4))
                  : "";
    const csrf = (
        <input
            name="_token"
            type="hidden"
            autocomplete="off"
            value={csrfToken(c)}
        />
    );
    return (
        <details id="evidence-import" open={!!(error || saved || preview)}>
            <summary>{e.import_title}</summary>
            {error && (
                <p class="field-description" role="alert">
                    {error}
                </p>
            )}
            {saved && (
                <p role="status">
                    {e.import_saved
                        .replace(":saved", saved[1]!)
                        .replace(":duplicates", saved[2]!)}
                </p>
            )}
            {preview && (
                <>
                    <h3>{e.import_preview}</h3>
                    <p role="status">
                        {e.import_count.replace(
                            ":rows",
                            String(preview.length),
                        )}
                    </p>
                    {preview.map((item) => (
                        <article class="growth-country">
                            <header>
                                <strong>
                                    {label(item.engine)} · {label(item.signal)}
                                </strong>{" "}
                                · {item.locale}
                                {item.value && (
                                    <span>
                                        {" "}
                                        · {e.value} · {item.value}
                                    </span>
                                )}
                            </header>
                            <p class="field-description">
                                <bdi dir="ltr">
                                    {url(item.locale, item.uuid)}
                                </bdi>
                            </p>
                            <time datetime={iso(item.observed_at)}>
                                {iso(item.observed_at)}
                            </time>
                        </article>
                    ))}
                    <form
                        class="write-form"
                        method="post"
                        action={base + "/evidence/confirm"}
                    >
                        {csrf}
                        <input
                            name="evidence_preview"
                            type="hidden"
                            value={token}
                            autocomplete="off"
                        />
                        <label class="age-confirmation">
                            <input
                                type="checkbox"
                                name="evidence_verified"
                                value="1"
                                required
                            />
                            <span>{e.import_attest}</span>
                        </label>
                        <button class="button button-primary" type="submit">
                            {e.import_confirm}
                        </button>
                    </form>
                </>
            )}
            <p id="evidence-hint" class="field-description">
                {e.import_hint
                    .replace(":rows", String(limits.import_rows))
                    .replace(
                        ":kb",
                        String(Math.floor(limits.import_bytes / 1024)),
                    )}
            </p>
            <p>
                <code dir="ltr">{columns.join(",")}</code>
            </p>
            <ul class="field-description">
                <li>
                    {e.engine} · <bdi dir="ltr">{engines.join(", ")}</bdi>
                </li>
                <li>
                    {e.locale} ·{" "}
                    <bdi dir="ltr">
                        {languages.map((x) => x.code).join(", ")}
                    </bdi>
                </li>
                <li>
                    {e.signal} · <bdi dir="ltr">{signals.join(", ")}</bdi>
                </li>
                <li>
                    {e.observed_at} ·{" "}
                    <code dir="ltr">YYYY-MM-DDThh:mm:ssZ</code>
                </li>
                <li>
                    {e.value} · <code dir="ltr">observed, clicks ≥ 1</code>
                </li>
            </ul>
            <form
                class="workspace-toolbar"
                method="post"
                action={base + "/evidence/preview"}
                enctype="multipart/form-data"
            >
                {csrf}
                <label>
                    {e.import_file}
                    <input
                        type="file"
                        name="evidence_file"
                        accept=".csv,text/csv"
                        aria-describedby="evidence-hint"
                        required
                    />
                </label>
                <button type="submit" class="button button-secondary">
                    {e.import_preview}
                </button>
            </form>
        </details>
    );
}

function EvidencePanel({ ctx, data, q }: Panel) {
    const { l, base, c } = ctx,
        e = l.evidence,
        m = l.moderation;
    const label = (key: string) => caption(l, key);
    const options: Record<string, string[]> = {
        engine: engines,
        language: languages.map((x) => x.code),
        category: Object.keys(l.categories),
        signal: [...signals, "unknown", "delivered"],
        problem: problems,
    };
    const fields = [
        "engine",
        "signal",
        "count",
        "source",
        "confidence",
        "observed_at",
    ];
    return (
        <>
            <div>
                <header class="moderation-panel-heading">
                    <h2>{e.title}</h2>
                </header>
                <dl class="growth-stats">
                    <div>
                        <dt>{e.sitemap}</dt>
                        <dd data-eligible={data.eligible}>{data.eligible}</dd>
                    </div>
                    <div>
                        <dt>{l.growth.updated} · UTC</dt>
                        <dd>{data.groups[0]?.latest ?? l.growth.unknown}</dd>
                    </div>
                </dl>
                <details open={Object.keys(q).length > 0}>
                    <summary>{m.workspace_filter}</summary>
                    <form
                        method="get"
                        action={base + "#visibility"}
                        class="workspace-toolbar evidence-filters"
                    >
                        <input name="month" type="hidden" value={data.period} />
                        {Object.entries(options).map(([key, choices]) => (
                            <label>
                                {key === "language"
                                    ? e.locale
                                    : key === "category"
                                      ? m.topic
                                      : label(key)}
                                <select name={key}>
                                    <option value="">{e.all}</option>
                                    {choices.map((v) => (
                                        <option
                                            value={v}
                                            selected={q[key] === v}
                                        >
                                            {key === "language"
                                                ? locale(v)?.native
                                                : key === "category"
                                                  ? l.categories[v]?.label
                                                  : label(v)}
                                        </option>
                                    ))}
                                </select>
                            </label>
                        ))}
                        {["from", "to"].map((key) => (
                            <label>
                                {label(key)} · UTC
                                <input
                                    type="date"
                                    min="1970-01-01"
                                    max={ctx.now.slice(0, 10)}
                                    name={key}
                                    value={q[key] ?? ""}
                                />
                            </label>
                        ))}
                        <label>
                            {e.version}
                            <input
                                name="version"
                                inputmode="numeric"
                                pattern="0|[1-9][0-9]{0,15}"
                                value={q.version ?? ""}
                            />
                        </label>
                        <button type="submit" class="button">
                            {e.filter}
                        </button>
                        <a
                            class="button button-secondary"
                            href={base + "#visibility"}
                        >
                            {e.reset}
                        </a>
                    </form>
                </details>
                {!data.groups.length ? (
                    <p class="field-description">
                        {e.empty}{" "}
                        <a href="#evidence-import">{e.import_title}</a>
                    </p>
                ) : (
                    <>
                        <div
                            role="region"
                            tabindex={0}
                            class="evidence-table"
                            aria-label={e.title}
                        >
                            <table>
                                <caption class="field-description">
                                    {e.note}
                                </caption>
                                <thead>
                                    <tr>
                                        {fields.map((key) => (
                                            <th scope="col">
                                                {label(key)}
                                                {key === "observed_at"
                                                    ? " · UTC"
                                                    : ""}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.groups.map((row) => (
                                        <tr
                                            data-engine={row.engine}
                                            data-signal={row.signal}
                                            data-source={row.source}
                                        >
                                            <th scope="row">
                                                {label(row.engine)}
                                            </th>
                                            <td>{label(row.signal)}</td>
                                            <td>{row.amount}</td>
                                            <td>{label(row.source)}</td>
                                            <td>
                                                {label(
                                                    row.source === "api"
                                                        ? "verified"
                                                        : "attested",
                                                )}
                                            </td>
                                            <td>{row.latest}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <form
                            class="workspace-toolbar"
                            method="post"
                            action={link(base + "/evidence/export", q)}
                        >
                            <input
                                type="hidden"
                                name="_token"
                                value={csrfToken(c)}
                                autocomplete="off"
                            />
                            <a
                                class="button button-secondary"
                                href={
                                    link(base, {
                                        ...q,
                                        details: "1",
                                        observations_page: "1",
                                    }) + "#visibility-details"
                                }
                            >
                                {e.details}
                            </a>
                            <button
                                class="button button-secondary"
                                type="submit"
                            >
                                {e.export}
                            </button>
                        </form>
                    </>
                )}
                {data.observations && (
                    <div id="visibility-details">
                        {data.observations.map((row) => (
                            <article class="growth-country">
                                <div>
                                    <strong>
                                        {label(row.engine)} ·{" "}
                                        {label(row.signal)} {row.value}
                                    </strong>
                                    <p>
                                        {label(row.source)} ·{" "}
                                        {label(row.confidence)}
                                    </p>
                                    <time datetime={row.observed_at}>
                                        {row.observed_at}
                                    </time>
                                </div>
                                <div>
                                    <p>
                                        {row.locale} ·{" "}
                                        {l.categories[row.category]?.label} ·{" "}
                                        {e.version} {row.version}
                                    </p>
                                    <a
                                        dir="ltr"
                                        href={row.url}
                                        rel="noreferrer"
                                    >
                                        {row.url}
                                    </a>
                                </div>
                            </article>
                        ))}
                        <Pagination
                            l={l}
                            page={data.page}
                            last={data.last}
                            href={(n) =>
                                link(base, {
                                    ...q,
                                    observations_page: String(n),
                                }) + "#visibility-details"
                            }
                        />
                    </div>
                )}
            </div>
            <details id="visibility-issues" open={!!q.problem}>
                <summary>
                    {e.issues} · {data.issues.length}
                </summary>
                <p class="field-description">{e.current}</p>
                {data.issues.map((issue) => (
                    <article
                        class="growth-country"
                        data-problem={issue.problem}
                    >
                        <div>
                            <strong>{label(issue.problem)}</strong>
                            <p>
                                {issue.locale} · {issue.amount}
                            </p>
                        </div>
                        <time datetime={iso(issue.checked_at)}>
                            {issue.checked_at} UTC
                        </time>
                    </article>
                ))}
            </details>
        </>
    );
}

type Traffic = { surface: string; responses: number; slot_responses: number };
const metrics = [
    "review",
    "report",
    "uphold_appeal",
    "restore_appeal",
    "close_appeal",
    "overdue",
] as const;
type Outcome = {
    staff: string | null;
    mean_seconds: number | null;
    total: number;
} & Record<(typeof metrics)[number], number>;
function outcomes(ctx: Screen, period: string, page: number) {
    // Count each decision once, using its original revision timestamp. Authoring
    // and later visibility changes do not belong in the guest review sample.
    const sql =
        "WITH bounds AS (SELECT ? start,datetime(?,'+1 month') finish)," +
        " decisions AS (" +
        " SELECT a.actor staff,'review' outcome,a.created_at,r.submitted_at submitted FROM staff_story_commands a" +
        " JOIN stories s ON s.id=a.story AND s.origin='guest' JOIN write_revisions r ON r.story=a.story AND r.revision=a.revision" +
        " WHERE a.decision IN ('approve','reject','request_changes')" +
        " UNION ALL SELECT a.actor,'review',a.created_at,coalesce(c.created_at,r.submitted_at,k.submitted_at) FROM staff_participation_commands a" +
        " LEFT JOIN reader_comments c ON a.kind='comment' AND c.id=a.target_id" +
        " LEFT JOIN reader_response_revisions r ON a.kind='response' AND r.id=a.revision" +
        " LEFT JOIN reader_continuations k ON a.kind='continuation' AND k.id=a.target_id" +
        " WHERE a.decision IN ('approve','reject') AND coalesce(c.id,r.id,k.id) IS NOT NULL" +
        " UNION ALL SELECT actor,CASE WHEN kind='appeal' THEN decision||'_appeal' ELSE 'report' END,created_at,NULL FROM staff_case_commands)," +
        " events AS (SELECT staff,outcome,CASE WHEN created_at>=submitted THEN unixepoch(created_at)-unixepoch(submitted) END seconds FROM decisions,bounds" +
        " WHERE created_at>=start AND created_at<finish UNION ALL" +
        " SELECT staff_assignee_id,'overdue',NULL FROM reader_report_groups WHERE status='pending' AND" +
        " coalesce(review_started_at,first_reported_at)<=datetime(?,'-'||CASE priority WHEN 'urgent' THEN ? WHEN 'legal' THEN ? ELSE ? END||' hours'))" +
        " SELECT staff,avg(seconds) mean_seconds,count(*) OVER() total," +
        metrics
            .map((field) => "sum(outcome='" + field + "') " + field)
            .join(",") +
        " FROM events GROUP BY staff ORDER BY staff LIMIT ? OFFSET ?";
    const start = period + "-01 00:00:00",
        hours = settings.reviewHours;
    return ctx.c.env.DB.prepare(sql).bind(
        start,
        start,
        ctx.now,
        hours.urgent,
        hours.legal,
        hours.normal,
        settings.pageSize,
        (page - 1) * settings.pageSize,
    );
}

function StaffOutcomes({ ctx, data, q }: Panel) {
    const { l, base } = ctx,
        t = l.staff_outcomes;
    return (
        <section
            class="moderation-panel growth-panel"
            id="staff-outcomes"
            tabindex={-1}
        >
            <header class="moderation-panel-heading">
                <h2>
                    {t.title} · {data.period} UTC
                </h2>
            </header>
            <p class="field-description">{t.scope}</p>
            {data.outcome.map((row) => (
                <article class="growth-country">
                    <header>
                        <strong>
                            {row.staff
                                ? "#" + row.staff
                                : l.moderation.assignment_unassigned}
                        </strong>
                    </header>
                    <dl class="growth-stats">
                        {row.staff && (
                            <div>
                                <dt>{t.mean_seconds}</dt>
                                <dd>
                                    {row.mean_seconds === null
                                        ? l.growth.unknown
                                        : (row.mean_seconds / 60).toFixed(1)}
                                </dd>
                            </div>
                        )}
                        {metrics
                            .filter((key) => !!row.staff || key === "overdue")
                            .map((key) => (
                                <div>
                                    <dt>{t[key]}</dt>
                                    <dd>{row[key]}</dd>
                                </div>
                            ))}
                    </dl>
                </article>
            ))}
            {!data.outcome.length && <p>{l.growth.unknown}</p>}
            <Pagination
                l={l}
                page={data.staffPage}
                last={data.staffLast}
                href={(n) =>
                    link(base, { ...q, staff_page: String(n) }) +
                    "#staff-outcomes"
                }
            />
        </section>
    );
}

function Reports({ ctx, data, q, flash }: Panel & { flash: string }) {
    const { l, base, c } = ctx,
        g = l.growth,
        m = l.moderation,
        e = l.evidence;
    const { period } = data;
    return (
        <section
            class="moderation-panel growth-panel"
            id="reports"
            tabindex={-1}
        >
            <header class="moderation-panel-heading">
                <h2>{g.search_console} · AdSense</h2>
            </header>
            <form method="get" action={base} class="workspace-toolbar">
                <label>
                    {g.month}
                    <input
                        name="month"
                        type="month"
                        required
                        value={period}
                        max={ctx.now.slice(0, 7)}
                    />
                </label>
                <label>
                    {e.locale}
                    <select name="language">
                        <option value="">{e.all}</option>
                        {languages.map((item) => (
                            <option
                                value={item.code}
                                selected={q.language === item.code}
                            >
                                {item.native}
                            </option>
                        ))}
                    </select>
                </label>
                <label>
                    {g.country}
                    <select name="country">
                        <option value="">{g.all_countries}</option>
                        {data.regions.map((code) => (
                            <option value={code} selected={q.country === code}>
                                {code}
                            </option>
                        ))}
                    </select>
                </label>
                <button type="submit" class="button">
                    {e.filter}
                </button>
            </form>
            {!q.category && (
                <details
                    id="growth-countries"
                    open={!!(q.country || q.countries_page)}
                >
                    <summary>
                        {g.countries} · {period}
                    </summary>
                    <p class="field-description">{g.country_note}</p>
                    {data.countries.map((row) => (
                        <PerformancePanel l={l} row={row} />
                    ))}
                    {!data.countries.length && <p>{g.unknown}</p>}
                    <Pagination
                        l={l}
                        page={data.countriesPage}
                        last={data.countriesLast}
                        href={(n) =>
                            link(base, { ...q, countries_page: String(n) }) +
                            "#growth-countries"
                        }
                    />
                </details>
            )}
            <details
                id="monthly-import"
                open={flash === "monthly" || flash === "invalid"}
            >
                <summary>{g.import}</summary>
                {flash === "monthly" && <p role="status">{g.imported}</p>}
                {flash === "invalid" && <p role="alert">{g.invalid}</p>}
                <p class="field-description">{g.instructions}</p>
                <p>
                    {m.target_language} ·{" "}
                    {languages.map((item) => item.code).join(", ")}
                </p>
                {[search, ads, extended].map((schema, i) => (
                    <p>
                        {
                            [
                                g.search_console,
                                "AdSense",
                                "AdSense · Active View",
                            ][i]
                        }
                        <br />
                        <code>{schema.join(",")}</code>
                    </p>
                ))}
                <p class="field-description">{l.monetization.metrics}</p>
                <form
                    class="workspace-toolbar"
                    method="post"
                    action={base}
                    enctype="multipart/form-data"
                >
                    <input
                        name="_token"
                        type="hidden"
                        autocomplete="off"
                        value={csrfToken(c)}
                    />
                    <label>
                        {g.month}
                        <input
                            name="month"
                            type="month"
                            required
                            value={period}
                            max={ctx.now.slice(0, 7)}
                        />
                    </label>
                    <label>
                        {m.bulk_file}
                        <input
                            name="report"
                            type="file"
                            accept=".csv,text/csv"
                            required
                        />
                    </label>
                    <button class="button button-secondary" type="submit">
                        {g.import}
                    </button>
                </form>
            </details>
        </section>
    );
}

function TrafficPanel({ data, ctx, q }: Panel) {
    if (q.category) return null;
    const { l, c } = ctx,
        p = l.placements,
        g = l.growth;
    return (
        <section
            class="moderation-panel growth-panel"
            id="traffic"
            tabindex={-1}
        >
            <header class="moderation-panel-heading">
                <h2>
                    {p.traffic} · {data.period} {q.language}
                </h2>
                {!localEnabled(c) && c.env.TEST_TRAFFIC !== "aggregate" && (
                    <span class="moderation-pill moderation-pill--inactive">
                        {l.moderation.workspace_disabled}
                    </span>
                )}
            </header>
            <p class="field-description">{p.notice}</p>
            <dl class="growth-stats">
                {(["home", "topic", "story"] as const).map((surface) => {
                    const row = data.traffic.find(
                        (item) => item.surface === surface,
                    );
                    return (
                        <div>
                            <dt>{p[surface]}</dt>
                            <dd>{row?.responses ?? g.unknown}</dd>
                            {row && (
                                <>
                                    <dt>{g.with_ad}</dt>
                                    <dd>
                                        {row.slot_responses}{" "}
                                        {row.responses
                                            ? "(" +
                                              (
                                                  (100 * row.slot_responses) /
                                                  row.responses
                                              ).toFixed(1) +
                                              "%)"
                                            : ""}
                                    </dd>
                                </>
                            )}
                        </div>
                    );
                })}
            </dl>
        </section>
    );
}

function reviewStats(l: Language, count: (key: ReviewStat) => number) {
    return (
        <>
            {feedDecisions.map((key) => (
                <div>
                    <dt>
                        {l.growth[key]} · {l.placements.home} /{" "}
                        {l.placements.topic}
                    </dt>
                    <dd data-feed-review={key}>{count(key)}</dd>
                </div>
            ))}
            <div>
                <dt>{l.growth.form}</dt>
                <dd data-open-forms="">{count("form")}</dd>
            </div>
        </>
    );
}

function CoveragePanel({ data, ctx, q }: Panel) {
    const { l } = ctx,
        e = l.evidence,
        g = l.growth;
    return (
        <section
            class="moderation-panel growth-panel"
            id="coverage"
            tabindex={-1}
        >
            <header class="moderation-panel-heading">
                <h2>
                    SEO ·{" "}
                    {q.language
                        ? locale(q.language)?.native
                        : l.moderation.all_languages}
                </h2>
            </header>
            <p class="field-description">
                {g.topics.replace(":count", String(catalog.categoryMin))}
            </p>
            <div id="duplicate-review">
                {data.review ? (
                    <details open={!!data.review.length}>
                        <summary>
                            {l.telemetry.duplicates} · ≤ {limits.per_page}
                        </summary>
                        {data.review.map((r) => (
                            <article data-possible-duplicate="" lang={r.locale}>
                                <a href={url(r.locale, r.public_id)}>
                                    {r.title || l.moderation.open_review}
                                </a>
                                <p>{description(r.excerpt, catalog.excerpt)}</p>
                                <a href={url(r.locale, r.other)}>
                                    {l.telemetry.duplicates}
                                </a>
                            </article>
                        ))}
                    </details>
                ) : (
                    <a
                        href={
                            link(ctx.base, {
                                ...q,
                                details: "1",
                                observations_page: "1",
                            }) + "#duplicate-review"
                        }
                    >
                        {l.telemetry.duplicates}
                    </a>
                )}
            </div>
            {data.sections.map((section) => {
                const { code, native } = section.l;
                const stats = data.stats.get(code),
                    sample = data.samples.get(code),
                    report = data.metrics.get(code),
                    daily = data.daily.get(code),
                    tags = data.tags.get(code);
                const ready = section.topics.filter((item) => !item.gap);
                const n = section.topics.filter((item) => !item.sub).length;
                return (
                    <details
                        data-locale={code}
                        data-category-gap={section.category_gap}
                        data-subtopic-gap={section.subtopic_gap}
                        open={q.language === code}
                    >
                        <summary>
                            <strong lang={code}>{native}</strong> ·{" "}
                            {stats?.items ?? 0} · {e.categories}{" "}
                            {ready.filter((t) => !t.sub).length}/{n}
                            {" · "}
                            {e.subtopics} {ready.filter((t) => t.sub).length}/
                            {section.topics.length - n}
                        </summary>
                        <dl class="growth-stats">
                            <div>
                                <dt>{g.inspection_sample}</dt>
                                <dd data-inspection={code}>
                                    {sample
                                        ? sample.indexed_count +
                                          " / " +
                                          sample.checked
                                        : g.unknown}
                                </dd>
                                {sample && (
                                    <dd>
                                        <small>{sample.latest} UTC</small>
                                    </dd>
                                )}
                            </div>
                            {(["titles", "bodies", "language"] as const).map(
                                (key) => (
                                    <div>
                                        <dt>{g[key]}</dt>
                                        <dd>{stats?.[key] ?? 0}</dd>
                                    </div>
                                ),
                            )}
                            {reviewStats(l, (key) => stats?.[key] ?? 0)}
                            {!!stats?.fiction && (
                                <div>
                                    <dt>AI</dt>
                                    <dd>{stats.fiction}</dd>
                                </div>
                            )}
                            {!q.category && (
                                <>
                                    <div>
                                        <dt>{g.measured}</dt>
                                        <dd>{tags?.responses ?? g.unknown}</dd>
                                    </div>
                                    <div>
                                        <dt>{g.with_ad}</dt>
                                        <dd>
                                            {tags?.slot_responses ?? g.unknown}
                                        </dd>
                                    </div>
                                </>
                            )}
                        </dl>
                        {daily && <PerformancePanel l={l} row={daily} />}
                        {report?.search_updated_at && (
                            <>
                                <h3>
                                    {g.search_console} · {e.operator} ·{" "}
                                    {data.period}
                                </h3>
                                <p>
                                    {g.updated} · {report.search_updated_at} UTC
                                </p>
                                <dl class="growth-stats">
                                    {(
                                        [
                                            "indexed_pages",
                                            "impressions",
                                            "clicks",
                                        ] as const
                                    ).map((key) => (
                                        <div>
                                            <dt>{g[key]}</dt>
                                            <dd>{report[key] ?? g.unknown}</dd>
                                        </div>
                                    ))}
                                    <div>
                                        <dt>CTR</dt>
                                        <dd>
                                            {report.impressions &&
                                            report.clicks !== null
                                                ? (
                                                      (100 * report.clicks) /
                                                      report.impressions
                                                  ).toFixed(2) + "%"
                                                : g.unknown}
                                        </dd>
                                    </div>
                                </dl>
                            </>
                        )}
                        {report?.ads_updated_at && (
                            <>
                                <h3>
                                    AdSense · {e.operator} · {data.period}
                                </h3>
                                <p>
                                    {g.updated} · {report.ads_updated_at} UTC
                                </p>
                                <dl class="growth-stats">
                                    <div>
                                        <dt>{g.impressions}</dt>
                                        <dd>
                                            {report.ad_impressions ?? g.unknown}
                                        </dd>
                                    </div>
                                    <div>
                                        <dt>{l.monetization.page_views}</dt>
                                        <dd>
                                            {report.ad_page_views ?? g.unknown}
                                        </dd>
                                    </div>
                                    <div>
                                        <dt>Page RPM</dt>
                                        <dd>
                                            {report.ad_page_views &&
                                            report.earnings !== null
                                                ? (
                                                      (1000 *
                                                          Number(
                                                              report.earnings,
                                                          )) /
                                                      report.ad_page_views
                                                  ).toFixed(2) +
                                                  " " +
                                                  report.currency
                                                : g.unknown}
                                        </dd>
                                    </div>
                                    <div>
                                        <dt>Active View</dt>
                                        <dd>
                                            {report.active_view_pct !== null
                                                ? Number(
                                                      report.active_view_pct,
                                                  ).toFixed(2) + "%"
                                                : g.unknown}
                                        </dd>
                                    </div>
                                    <div>
                                        <dt>{g.earnings}</dt>
                                        <dd>
                                            {report.earnings ?? g.unknown}{" "}
                                            {report.currency}
                                        </dd>
                                    </div>
                                </dl>
                            </>
                        )}
                        <details>
                            <summary>
                                {e.categories} · {e.subtopics}
                            </summary>
                            <p>
                                {e.count} / {e.threshold}
                            </p>
                            {!q.language && (
                                <p>
                                    <a
                                        href={
                                            link(ctx.base, {
                                                language: code,
                                                ...(q.category
                                                    ? { category: q.category }
                                                    : {}),
                                            }) + "#coverage"
                                        }
                                    >
                                        {e.details} · {native}
                                    </a>
                                </p>
                            )}
                            <ul>
                                {section.topics.map((row) => {
                                    const metric = row.metrics;
                                    const category = l.categories[row.cat]!;
                                    const name = row.sub
                                        ? category.subtopics[row.sub]!.label
                                        : category.label;
                                    return (
                                        <li
                                            data-category={row.cat}
                                            data-subtopic={row.sub ?? ""}
                                            data-gap={row.gap}
                                        >
                                            {row.sub ? (
                                                name
                                            ) : (
                                                <strong>{name}</strong>
                                            )}{" "}
                                            · {row.count}/{row.threshold}
                                            {(q.language || q.category) && (
                                                <div
                                                    data-eligibility={
                                                        row.gap
                                                            ? "noindex"
                                                            : "sitemap"
                                                    }
                                                >
                                                    <small>
                                                        {row.gap
                                                            ? "noindex · " +
                                                              l.telemetry
                                                                  .missing +
                                                              " " +
                                                              row.gap
                                                            : e.sitemap}{" "}
                                                        · {l.telemetry.inbound}{" "}
                                                        {metric?.links ?? 0}
                                                    </small>
                                                    {metric && (
                                                        <details>
                                                            <summary>
                                                                {g.updated} ·{" "}
                                                                {metric.updated}{" "}
                                                                UTC
                                                            </summary>
                                                            <p>
                                                                {e.source} ·{" "}
                                                                {
                                                                    l.automation
                                                                        .guest
                                                                }{" "}
                                                                {metric.guest} ·{" "}
                                                                {
                                                                    l.automation
                                                                        .staff
                                                                }{" "}
                                                                {metric.staff} ·
                                                                AI{" "}
                                                                {metric.fiction}{" "}
                                                                ·{" "}
                                                                {
                                                                    l.telemetry
                                                                        .unverified
                                                                }{" "}
                                                                {metric.links -
                                                                    metric.guest -
                                                                    metric.staff -
                                                                    metric.fiction}
                                                            </p>
                                                            <p>
                                                                {g.titles}{" "}
                                                                {metric.titles}{" "}
                                                                · {g.bodies}{" "}
                                                                {metric.links -
                                                                    row.count}
                                                            </p>
                                                            <p>
                                                                GSC ·{" "}
                                                                {e.indexed}{" "}
                                                                {metric.checked
                                                                    ? (metric.indexed_count ??
                                                                          0) +
                                                                      " / " +
                                                                      metric.checked +
                                                                      " · " +
                                                                      metric.latest +
                                                                      " UTC"
                                                                    : g.unknown}
                                                            </p>
                                                        </details>
                                                    )}
                                                </div>
                                            )}
                                        </li>
                                    );
                                })}
                            </ul>
                        </details>
                    </details>
                );
            })}
        </section>
    );
}
endpoint("GET", async (ctx) => {
    const { l, c, staff } = ctx,
        q = filters(ctx);
    if (!q) return c.notFound();
    if (q.details && !staff.fresh) return staffChallenge(c);
    const data = await dashboard(ctx, q);
    if (!data) return c.notFound();
    const panel = { ctx, q, data },
        m = l.moderation,
        g = l.growth;
    const flash = getCookie(c, notice) ?? "";
    if (flash)
        deleteCookie(c, notice, {
            path: "/",
            secure: true,
            httpOnly: true,
            sameSite: "Strict",
        });
    const form = await evidenceForm(ctx, flash);
    const state = await readSettings(c),
        analytics = analyticsBlock(c, state);
    const status = await serviceStatus(
        c,
        l,
        ctx.site,
        state,
        data.period,
        q.language ?? "",
        !!q.details && staff.fresh,
        q,
    );
    const total = (key: "items" | ReviewStat) =>
        [...data.stats.values()].reduce((sum, row) => sum + row[key], 0);
    return c.html(
        <StaffPage l={l} title={g.title} staff={staff} csrf={csrfToken(c)}>
            <nav class="workspace-jump-links" aria-label={g.title}>
                <a href="#sources">{l.telemetry.sources}</a>
                <a href="#health">{g.health}</a>
                <a href="#visibility">{l.evidence.title}</a>
                <a href="#reports">{g.search_console} · AdSense</a>
                <a href="#coverage">SEO</a>
                {!q.category && <a href="#traffic">{l.placements.traffic}</a>}
                <a href="#staff-outcomes">{l.staff_outcomes.title}</a>
            </nav>
            {status}
            <section
                class="moderation-panel growth-panel"
                id="health"
                tabindex={-1}
            >
                <header class="moderation-panel-heading">
                    <h2>{g.health}</h2>
                    <a
                        class="button button-secondary"
                        href={"/" + l.segment + "/moderation/settings"}
                    >
                        {m.settings_title}
                    </a>
                </header>
                <dl class="growth-stats">
                    <div>
                        <dt>{m.state_public}</dt>
                        <dd>{total("items")}</dd>
                    </div>
                    {reviewStats(l, total)}
                    {(["home", "topic"] as const).map((surface) => {
                        const block = adSettingsBlock(c, state, surface);
                        return (
                            <div>
                                <dt>
                                    AdSense · {m.settings_title} ·{" "}
                                    {l.placements[surface]}
                                </dt>
                                <dd data-feed-settings={surface}>
                                    {isHosted(c.env) &&
                                    !c.env.SERVICES?.ads &&
                                    !c.env.SERVICES?.scopes?.ads
                                        ? m.workspace_disabled
                                        : block
                                          ? g[block]
                                          : m.workspace_enabled}
                                </dd>
                            </div>
                        );
                    })}
                    <div>
                        <dt>{m.settings_ga4}</dt>
                        <dd>
                            {isHosted(c.env) && !publicAnalytics(c)
                                ? m.workspace_disabled
                                : !analytics
                                  ? m.workspace_enabled
                                  : analytics === "workspace_disabled"
                                    ? m.workspace_disabled
                                    : g[analytics]}
                        </dd>
                    </div>
                </dl>
                <p class="field-description">{g.consent}</p>
                <details open={data.delivery.failed > 0}>
                    <summary>IndexNow · {indexNowSummary(c.env, l)}</summary>
                    <dl class="growth-stats">
                        {(
                            [
                                "last_delivery",
                                "pending",
                                "retrying",
                                "failed",
                                "oldest",
                            ] as const
                        ).map((key) => (
                            <div>
                                <dt>{g[key]}</dt>
                                <dd>{data.delivery[key] ?? g.unknown}</dd>
                            </div>
                        ))}
                    </dl>
                </details>
            </section>
            <section
                class="moderation-panel growth-panel"
                id="visibility"
                tabindex={-1}
            >
                <EvidencePanel {...panel} />
                {form}
            </section>
            <Reports {...panel} flash={flash} />
            <CoveragePanel {...panel} />
            <TrafficPanel {...panel} />
            <StaffOutcomes {...panel} />
        </StaffPage>,
    );
});
