import { enabledRuntime } from "./data";
import { Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { decodeBase64, encodeBase64 } from "hono/utils/encode";
import type { Child } from "hono/jsx";
import { parse } from "csv-parse/browser/esm/sync";
import catalog from "../.generated/catalog.json";
import assets from "../.generated/assets.json";
import { lang, languages, type Language } from "./data";
import { safeId, type ReaderContext as C, type ReaderApp } from "./grants";
import { csrfToken, recoveryHash } from "./session";
import {
    currentStaff,
    activeAdminSql,
    activeStaffSql,
    type Staff,
} from "./staff-auth";
import { StaffPage } from "./staff-shell";
import { audit } from "./staff-effects";
import { publicationStatements, type PublicationRow } from "./staff-publish";

export const staffBulk = new Hono<ReaderApp>();
const path = "/:locale/moderation/bulk-write";
const base = (l: Language) => "/" + l.segment + "/moderation/bulk-write";
const now = () => Math.floor(Date.now() / 1000);
const bytes = (s: string) => new TextEncoder().encode(s);
const policy = catalog.bulk;
const simple = "locale,category,title,body",
    detailed = "locale,category,subtopic,title,body";
const code = (s: string) => languages.find((l) => l.code === s)!;
const allowed = (staff: Staff) =>
    languages.filter((l) => staff.locales.includes(l.code));
const quote = (s: string) => '"' + s.replaceAll('"', '""') + '"';
const field = (f: FormData, key: string) =>
    typeof f.get(key) === "string" && f.getAll(key).length === 1
        ? String(f.get(key))
        : "";
const accepted = (s: string) => ["yes", "1", "true", "on"].includes(s);
type Props = { l: Language; staff: Staff; csrf: string };
type Plan = {
    languages: string[];
    topics: string[];
    subtopics: Record<string, string[]>;
    total: number;
};
type Pair = { language: string; topic: string; sub: string; count: number };
type Item = PublicationRow;
type Batch = {
    rows: Item[];
    columns: string;
    plan: Plan | null;
    duplicates: (boolean | null)[];
    keys: string[];
};
type Preview = {
    id: string;
    actor: string;
    language: string;
    expires: number;
    payload: string;
};
const format = (copy: string, params: Record<string, string | number>) =>
    copy.replace(/:([a-z_]+)/g, (full: string, key: string) =>
        Object.hasOwn(params, key) ? String(params[key]) : full,
    );
const sample = (row: Item) => {
    const l = code(row.locale);
    return [l.bulkGuide.sample_body, l.bulkPlan.sample_text].some(
        (s) =>
            row.body === s ||
            (row.body.startsWith(s + " · ") && / #[0-9]+$/.test(row.body)),
    );
};
const initial = ({ l, staff }: Props): Plan => ({
    languages: [
        staff.locales.includes(l.code) ? l.segment : allowed(staff)[0]!.segment,
    ],
    topics: ["family"],
    subtopics: {},
    total: policy.max_rows,
});
function slots(p: Plan): Pair[] {
    const rows: Pair[] = [];
    for (const language of p.languages)
        for (const topic of p.topics)
            for (const sub of p.subtopics[topic] ?? [""])
                rows.push({ language, topic, sub, count: 0 });
    return rows.map((row, i) => ({
        ...row,
        count:
            Math.floor(p.total / rows.length) +
            Number(i < p.total % rows.length),
    }));
}
function selection(
    { l, staff }: Props,
    f: FormData,
    refresh: boolean,
): { plan: Plan; errors: string[] } {
    const t = l.bulkPlan,
        errors = new Set<string>();
    function selected(name: string, options: string[], invalid: string) {
        const entries = f.getAll(name + "[]");
        const list = options.filter((k) => entries.includes(k));
        if (entries.length !== list.length) errors.add(invalid);
        return list;
    }
    const topics = selected(
        "topics",
        Object.keys(l.categories),
        t.select_required,
    );
    const plan: Plan = {
        languages: selected(
            "languages",
            allowed(staff).map((a) => a.segment),
            t.select_required,
        ),
        topics,
        subtopics: {},
        total: Number(field(f, "total")),
    };
    const names = new Set<string>();
    for (const [topic, detail] of Object.entries(l.categories)) {
        names.add("subtopics[" + topic + "][]");
        const keys = selected(
            "subtopics[" + topic + "]",
            Object.keys(detail.subtopics),
            l.topics.invalid,
        );
        if (keys.length && topics.includes(topic)) plan.subtopics[topic] = keys;
        else if (keys.length && !refresh) errors.add(l.topics.invalid);
    }
    for (const key of f.keys())
        if (key.startsWith("subtopics") && !names.has(key))
            errors.add(l.topics.invalid);
    const min = slots(plan).length;
    if (!min) errors.add(t.select_required);
    if (!/^[1-9]\d*$/.test(field(f, "total")) || plan.total > policy.max_rows)
        errors.add(format(t.count_limit, { limit: policy.max_rows }));
    else if (plan.total < min) errors.add(format(t.count_min, { min }));
    return { plan, errors: [...errors] };
}
function lengths(total: number) {
    if (total <= 3)
        return [
            [0, 0, 0, 0],
            [0, 1, 0, 0],
            [1, 0, 1, 0],
            [1, 1, 1, 0],
        ][total]!;
    const weights = Object.values(policy.length_bands).map((b) => b[2]!);
    const sum = weights.reduce((n, k) => n + k, 0);
    const rest = weights.map((w) => w * (total - weights.length));
    const counts = rest.map((x) => 1 + Math.floor(x / sum));
    const byRemainder = weights
        .map((_, i) => i)
        .sort((a, b) => (rest[b]! % sum) - (rest[a]! % sum) || a - b);
    for (const i of byRemainder.slice(
        0,
        total - counts.reduce((n, k) => n + k, 0),
    ))
        counts[i] = counts[i]! + 1;
    return counts;
}
function pairLabel(l: Language, p: Pair, withSub: boolean) {
    const target = lang(p.language)!;
    const suffix = !withSub
        ? ""
        : " · " +
          (p.sub
              ? target.categories[p.topic]!.subtopics[p.sub]!.label +
                " (" +
                p.sub +
                ")"
              : l.topics.automatic);
    return (
        target.native +
        " (" +
        p.language +
        ") · " +
        l.categories[p.topic]!.label +
        " (" +
        p.topic +
        ")" +
        suffix
    );
}
function guide(l: Language, p: Plan, pairs: Pair[]) {
    const t = l.bulkPlan,
        g = l.bulkGuide;
    const withSub = !!Object.keys(p.subtopics).length;
    const counts = lengths(p.total);
    const bands = Object.entries(policy.length_bands).map(([key, band], i) => ({
        name:
            t[key as keyof typeof policy.length_bands] +
            " (" +
            band[0] +
            "–" +
            band[1] +
            ")",
        count: counts[i]!,
    }));
    const header = withSub ? detailed : simple;
    const example = [header];
    for (const { language, topic, sub, count } of pairs) {
        const target = lang(language)!,
            cat = target.categories[topic]!,
            family = topic === "family" && !sub;
        const title = family
            ? target.bulkGuide.sample_title
            : (cat.subtopics[sub]?.label ?? cat.label);
        const body = family
            ? target.bulkGuide.sample_body
            : target.bulkPlan.sample_text;
        for (let i = 1; i <= count; i++)
            example.push(
                [
                    language,
                    topic,
                    ...(withSub ? [sub] : []),
                    quote(title),
                    quote(
                        body +
                            (family && i === 1 ? "" : " · " + title + " #" + i),
                    ),
                ].join(","),
            );
    }
    const prompt = format(g.prompt, {
        count: p.total,
        header,
        title_limit: l.write.titleLimit,
        body_limit: l.write.bodyLimit,
    })
        .replaceAll("{pairs}", () =>
            [
                t.distribution,
                ...pairs.map(
                    (pair) => pairLabel(l, pair, withSub) + " — " + pair.count,
                ),
                ...(withSub ? [t.subtopic_prompt] : []),
            ].join("\n"),
        )
        .replaceAll("{topics}", () =>
            p.topics
                .map(
                    (k) =>
                        l.categories[k]!.label +
                        " (" +
                        k +
                        ") — " +
                        l.categories[k]!.description,
                )
                .join("\n"),
        )
        .replaceAll("{lengths}", () =>
            [t.lengths, ...bands.map((b) => b.name + " — " + b.count)].join(
                "\n",
            ),
        );
    return { prompt, bands, example: example.join("\n") };
}
function headers(plan: Plan | null) {
    if (!plan)
        return [simple, detailed, simple + ",author", detailed + ",author"];
    return Object.keys(plan.subtopics).length ? [detailed] : [simple, detailed];
}
function distribution(l: Language, p: Plan, rows: Item[]) {
    const errors: string[] = [],
        t = l.bulkPlan;
    const actual = new Map<string, number>();
    const group = (...items: (string | null)[]) =>
        items.filter(Boolean).join(" · ");
    for (const r of rows) {
        const k = group(code(r.locale).segment, r.category_key, r.subtopic_key);
        actual.set(k, (actual.get(k) ?? 0) + 1);
    }
    if (rows.length !== p.total)
        errors.push(
            format(t.total_error, { expected: p.total, actual: rows.length }),
        );
    for (const entry of slots(p)) {
        const pair = group(entry.language, entry.topic, entry.sub);
        const n = actual.get(pair) ?? 0;
        if (n !== entry.count)
            errors.push(
                format(t.pair_error, {
                    pair,
                    expected: entry.count,
                    actual: n,
                }),
            );
        actual.delete(pair);
    }
    for (const [pair, n] of actual)
        errors.push(format(t.pair_error, { pair, expected: 0, actual: n }));
    return errors;
}
const csvLine = (r: Item, columns: string) =>
    [
        code(r.locale).segment,
        r.category_key,
        ...(columns.includes("subtopic") ? [r.subtopic_key ?? ""] : []),
        quote(r.title),
        quote(r.body),
        ...(columns.endsWith("author")
            ? [quote(r.author_display_name ?? "")]
            : []),
    ].join(",");
function valid(csv: string) {
    return (
        csv.length <= policy.max_bytes &&
        bytes(csv).length <= policy.max_bytes &&
        !/[\0-\x08\x0b\x0c\x0e-\x1f\x7f\ufffd]/u.test(csv)
    );
}
async function extract(f: FormData) {
    const input = field(f, "csv"),
        file = f.get("csv_file");
    if (
        f.getAll("csv_file").length > 1 ||
        f.getAll("csv").length > 1 ||
        (typeof file === "string" && file !== "")
    )
        return null;
    const uploaded =
        file && typeof file !== "string" && (file.name || file.size)
            ? file
            : null;
    const indexed = [...f.keys()].filter((k) => k.startsWith("records"));
    if (indexed.length) {
        if (input || uploaded || indexed.length > policy.max_rows) return null;
        const records = f.getAll("records[]");
        if (!records.length)
            for (let i = 0; i < indexed.length; i++) {
                const line = f.getAll("records[" + i + "]");
                if (line.length !== 1) return null;
                records.push(line[0]!);
            }
        const skip = f.getAll("skip[]");
        if (
            records.length !== indexed.length ||
            records.some((x) => typeof x !== "string") ||
            skip.some(
                (x) =>
                    typeof x !== "string" ||
                    !/^(0|[1-9]\d*)$/.test(x) ||
                    Number(x) >= records.length,
            )
        )
            return null;
        const kept = records.filter((_, i) => !skip.includes(String(i)));
        return {
            csv: [field(f, "header"), ...kept].join("\n"),
            skip: kept.length < records.length,
        };
    }
    if (!uploaded) return { csv: input, skip: false };
    if (input.trim() || uploaded.size > policy.max_bytes) return null;
    try {
        return {
            csv: new TextDecoder("utf-8", { fatal: true }).decode(
                await uploaded.arrayBuffer(),
            ),
            skip: false,
        };
    } catch {
        return null;
    }
}
// csv-parse is strict about unclosed quotes and quoted-field boundaries. Stop
// after one excess row, even for deliberately oversized or malformed imports.
function parseCsv({ l, staff }: Props, csv: string, plan: Plan | null) {
    const t = l.bulkPlan,
        errors: string[] = [],
        rows: Item[] = [],
        records: string[] = [];
    const invalid = format(t.header_error, {
        header: headers(plan).join(" / "),
    });
    let parsed: string[][];
    try {
        parsed = parse(csv, {
            bom: true,
            cast(value, { index }) {
                // Do not allocate an unbounded array of empty fields.
                if (index >= 6) throw Error("Too many CSV fields");
                return value;
            },
            skip_empty_lines: true,
            relax_column_count: true,
            to: policy.max_rows + 2,
            max_record_size: policy.max_bytes,
        });
    } catch {
        return {
            errors: [l.moderation.bulk_invalid],
            columns: "",
            rows,
            records,
        };
    }
    const head = parsed.shift() ?? [],
        columns = head.join(",");
    if (
        !headers(plan).includes(columns) ||
        head.length !== columns.split(",").length
    )
        return { errors: [invalid], columns: "", rows, records };
    if (parsed.length > policy.max_rows)
        return {
            errors: [format(t.count_limit, { limit: policy.max_rows })],
            columns,
            rows,
            records,
        };
    if (!parsed.length)
        return { errors: [l.moderation.bulk_invalid], columns, rows, records };
    const seen = new Map<string, number>();
    for (const [i, cells] of parsed.entries()) {
        const add = (reason: string) =>
            errors.push(format(t.row_error, { row: i + 1, reason }));
        records.push(cells.map(quote).join(","));
        if (cells.length !== head.length) {
            add(format(t.columns_error, { count: head.length }));
            continue;
        }
        const record = Object.fromEntries(
            head.map((col, j) => [col, cells[j]!.trim()]),
        ) as Record<string, string>;
        const target = lang(record.locale!.toLowerCase()),
            category = record.category!,
            sub = record.subtopic ?? "";
        if (!target || !staff.locales.includes(target.code))
            add(format(t.field_code, { field: "locale" }));
        if (!Object.hasOwn(l.categories, category))
            add(format(t.field_code, { field: "category" }));
        else if (sub && !Object.hasOwn(l.categories[category]!.subtopics, sub))
            add(l.topics.invalid);
        for (const [key, limit] of [
            ["title", l.write.titleLimit],
            ["body", l.write.bodyLimit],
            ["author", l.write.authorLimit],
        ] as const) {
            const s = record[key] ?? "";
            if (key !== "author" && !s)
                add(format(t.field_required, { field: key }));
            if ([...s].length > limit)
                add(format(t.field_limit, { field: key, limit }));
        }
        if (!target || !record.body) continue;
        const key = canonical(target.code, record.body);
        if (plan && seen.has(key))
            add(format(t.duplicate, { first: seen.get(key)! }));
        seen.set(key, i + 1);
        rows.push({
            locale: target.code,
            category_key: category,
            subtopic_key: sub || null,
            title: record.title!,
            body: record.body,
            author_display_name: record.author || null,
        });
    }
    if (!errors.length && plan) errors.push(...distribution(l, plan, rows));
    return { errors, columns, rows, records };
}
const canonical = (locale: string, body: string) =>
    "bulk-body|" +
    locale +
    "|" +
    body.replace(/[\s\p{White_Space}]+/gu, " ").trim();

// D1 stores only an encrypted short-lived preview. The form carries a signed
// locator, never the CSV or a server grant. MFA rotates the session FK.
async function secret(c: C, p: Omit<Preview, "payload">) {
    if (!enabledRuntime(c.env) || !c.env.TEST_KEY)
        throw Error("Local preview unavailable");
    const root = await crypto.subtle.importKey(
        "raw",
        bytes(c.env.TEST_KEY),
        "HKDF",
        false,
        ["deriveKey"],
    );
    const key = await crypto.subtle.deriveKey(
        {
            name: "HKDF",
            hash: "SHA-256",
            salt: bytes("lavbe/lab/staff-bulk/v1"),
            info: bytes("preview"),
        },
        root,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"],
    );
    return {
        key,
        additionalData: bytes(
            JSON.stringify([p.id, p.actor, p.language, p.expires]),
        ),
    };
}
async function seal(c: C, p: Omit<Preview, "payload">, b: Batch) {
    const { key, additionalData } = await secret(c, p),
        iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData },
        key,
        bytes(JSON.stringify(b)),
    );
    return encodeBase64(iv.buffer) + "." + encodeBase64(ciphertext);
}
async function open(c: C, p: Preview): Promise<Batch | null> {
    try {
        const { key, additionalData } = await secret(c, p);
        const [iv, data] = p.payload.split(".");
        const clear = await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: decodeBase64(iv!), additionalData },
            key,
            decodeBase64(data!),
        );
        return JSON.parse(new TextDecoder().decode(clear)) as Batch;
    } catch {
        return null;
    }
}
const sign = async (c: C, id: string, staff: Staff) =>
    id + "." + (await recoveryHash(c, "bulk-preview|" + id + "|" + staff.id));
const resumeCookie = "__Host-lavbe-bulk-resume";
const tokenShape = (token: string) =>
    token.length === 101 &&
    safeId(token.slice(0, 36)) &&
    /^\.[a-f0-9]{64}$/.test(token.slice(36));
export async function rememberPreview(c: C) {
    const token = field(
        await c.req.formData().catch(() => new FormData()),
        "preview",
    );
    setCookie(c, resumeCookie, tokenShape(token) ? token : "invalid", {
        secure: true,
        httpOnly: true,
        sameSite: "Strict",
        path: "/",
        maxAge: policy.preview_minutes * 60,
    });
}
async function lookup(c: C, { l, staff }: Props, token: string) {
    if (!tokenShape(token)) return null;
    const id = token.slice(0, 36);
    if (
        !crypto.subtle.timingSafeEqual(
            bytes(token),
            bytes(await sign(c, id, staff)),
        )
    )
        return null;
    const p = await c.env.DB.prepare(
        "SELECT id,actor,language,expires,payload FROM staff_bulk_previews WHERE id=? AND actor=? AND session_hash=? AND language=? AND expires>unixepoch()",
    )
        .bind(id, staff.id, staff.session, l.code)
        .first<Preview>();
    return p ? open(c, p) : null;
}
// Recheck *every* row language even if the row would otherwise be skipped.
function gate(staff: Staff, rows: Item[], admin = false) {
    const locales = JSON.stringify([...new Set(rows.map((r) => r.locale))]);
    return {
        sql:
            "SELECT u.id FROM (" +
            (admin ? activeAdminSql : activeStaffSql) +
            ") u WHERE u.id=? AND NOT EXISTS(" +
            "SELECT 1 FROM json_each(?) langs WHERE NOT EXISTS(SELECT 1 FROM staff_grants g WHERE g.user_id=u.id AND g.active=1 AND g.revoked_at IS NULL AND ((g.role='admin' AND g.locale='*') OR (g.role='moderator' AND g.locale=langs.value))))",
        args: [staff.session, now(), staff.id, locales],
    };
}
const eligible =
    "CASE WHEN s.status='public' AND s.approved=1 AND s.published_at<=? AND s.deleted_at IS NULL AND s.public_revision=r.revision THEN 1 ELSE 0 END";
const history =
    " FROM staff_bulk_rows r LEFT JOIN stories s ON s.public_id=r.public_id";
async function fingerprints(c: C, rows: Item[]) {
    const keys = await Promise.all(
        rows.map((r) => recoveryHash(c, canonical(r.locale, r.body))),
    );
    const previous = await c.env.DB.prepare(
        "SELECT r.fingerprint,MIN(" +
            eligible +
            ") eligible" +
            history +
            " WHERE r.fingerprint IN (SELECT value FROM json_each(?)) GROUP BY r.fingerprint",
    )
        .bind(c.get("now"), JSON.stringify(keys))
        .all<{ fingerprint: string; eligible: number }>();
    const seen = new Map(
        previous.results.map((m) => [m.fingerprint, !!m.eligible]),
    );
    const duplicates = keys.map((key) => {
        const match = seen.get(key) ?? null;
        seen.set(key, false);
        return match;
    });
    return { duplicates, keys };
}
async function store(c: C, { staff, l }: Props, b: Batch) {
    const draft = {
        id: crypto.randomUUID(),
        actor: staff.id,
        language: l.code,
        expires: now() + policy.preview_minutes * 60,
    };
    const payload = await seal(c, draft, b);
    const auth = gate(staff, b.rows);
    const created = await c.env.DB.prepare(
        "INSERT INTO staff_bulk_previews(id,actor,session_hash,language,expires,payload) SELECT ?,?,?,?,?,? WHERE EXISTS(" +
            auth.sql +
            ") RETURNING id",
    )
        .bind(
            draft.id,
            staff.id,
            staff.session,
            l.code,
            draft.expires,
            payload,
            ...auth.args,
        )
        .first();
    return created ? sign(c, draft.id, staff) : null;
}
type Result = {
    nonce: string;
    ordinal: number | null;
    public_id: string | null;
    locale: string | null;
    title: string | null;
};
async function apply(
    c: C,
    { staff, l }: Props,
    id: string,
    b: Batch,
    reason: string | null,
) {
    const db = c.env.DB,
        nonce = crypto.randomUUID();
    const chunks = await Promise.all(
        b.rows.map(async (row, i) => {
            const duplicate = b.duplicates[i],
                key = b.keys[i]!;
            if (duplicate !== null && !(reason && duplicate)) return null;
            // The nonce belongs to exactly one successful first claim. A concurrent
            // replay cannot insert rows under an old receipt or resurrect a hidden text.
            const guard = {
                sql:
                    "SELECT 1 FROM staff_bulk_receipts x WHERE x.id=? AND x.nonce=? AND " +
                    (duplicate
                        ? "(SELECT MIN(" +
                          eligible +
                          ")" +
                          history +
                          " WHERE r.fingerprint=?)=1"
                        : "NOT EXISTS(SELECT 1 FROM staff_bulk_rows r WHERE r.fingerprint=?)"),
                args: [id, nonce, ...(duplicate ? [c.get("now")] : []), key],
            };
            const requestKey = await recoveryHash(
                c,
                "bulk-submission|" + id + "|" + i,
            );
            const { publicId, statements } = await publicationStatements(
                c,
                staff,
                row,
                requestKey,
                guard,
            );
            return {
                statements,
                entry: {
                    ordinal: i,
                    fingerprint: key,
                    original: duplicate ? null : 1,
                    publicId,
                    requestKey,
                },
            };
        }),
    );
    const candidates = chunks.filter((chunk) => chunk !== null);
    const auth = gate(staff, b.rows, !!reason);
    const present =
        " FROM staff_bulk_previews p WHERE p.id=? AND p.actor=? AND p.session_hash=? AND p.language=? AND p.expires>unixepoch() AND EXISTS(" +
        auth.sql +
        ")";
    const args = [id, staff.id, staff.session, l.code, ...auth.args];
    const output = await db.batch<Result>([
        db
            .prepare(
                "INSERT INTO staff_bulk_receipts(id,actor,nonce,total,reason) SELECT p.id,p.actor,?,?,?" +
                    present +
                    " ON CONFLICT(id) DO NOTHING",
            )
            .bind(nonce, b.rows.length, reason, ...args),
        audit(c, staff.id, "bulk_publish", id),
        ...candidates.flatMap((row) => row.statements),
        // One bounded history write for the batch. The winning receipt, new
        // public id and per-row publication key must all agree. No CSV fields
        // are duplicated here. Repeated fingerprints were marked at preview.
        db
            .prepare(
                "INSERT INTO staff_bulk_rows(batch,ordinal,fingerprint,original,public_id,revision) " +
                    "SELECT x.id,json_extract(p.value,'$.ordinal'),json_extract(p.value,'$.fingerprint'),json_extract(p.value,'$.original'),s.public_id,s.public_revision " +
                    "FROM staff_bulk_receipts x CROSS JOIN json_each(?) p JOIN stories s ON s.public_id=json_extract(p.value,'$.publicId') " +
                    "AND s.publication_key=json_extract(p.value,'$.requestKey') AND s.staff_actor=x.actor WHERE x.id=? AND x.nonce=?",
            )
            .bind(
                JSON.stringify(candidates.map((row) => row.entry)),
                id,
                nonce,
            ),
        db
            .prepare(
                "SELECT x.nonce,r.ordinal,s.public_id,s.locale,s.title FROM staff_bulk_receipts x LEFT JOIN staff_bulk_rows r ON r.batch=x.id " +
                    "LEFT JOIN stories s ON s.public_id=r.public_id AND s.status='public' AND s.approved=1 AND s.published_at<=? AND s.deleted_at IS NULL " +
                    "WHERE x.id IN (SELECT p.id" +
                    present +
                    ") ORDER BY r.ordinal",
            )
            .bind(c.get("now"), ...args),
    ]);
    const results = output.at(-1)!.results;
    if (!results.length) return null;
    return {
        replayed: results[0]!.nonce !== nonce,
        count: results.filter((r) => r.ordinal !== null).length,
        links: results.filter((r) => r.public_id),
    };
}

function plannerConfig(l: Language, options: Language[]) {
    const t = l.bulkPlan;
    const inEach = (map: (target: Language) => unknown) =>
        Object.fromEntries(options.map((o) => [o.segment, map(o)]));
    const subs = (o: Language, k: string) =>
        Object.fromEntries(
            Object.entries(o.categories[k]!.subtopics).map(([s, v]) => [
                s,
                v.label,
            ]),
        );
    return {
        template: format(l.bulkGuide.prompt, {
            count: "{total}",
            header: "{header}",
            title_limit: l.write.titleLimit,
            body_limit: l.write.bodyLimit,
        }),
        header: simple,
        subtopicHeader: detailed,
        limit: policy.max_rows,
        family: "family",
        languages: inEach((o) => ({
            name: o.native,
            title: o.bulkGuide.sample_title,
            body: o.bulkGuide.sample_body,
            sample: o.bulkPlan.sample_text,
        })),
        topics: Object.fromEntries(
            Object.entries(l.categories).map(([k, v]) => [
                k,
                {
                    name: v.label,
                    description: v.description,
                    children: subs(l, k),
                    labels: inEach((o) => o.categories[k]!.label),
                    localized: inEach((o) => subs(o, k)),
                },
            ]),
        ),
        messages: {
            empty: t.select_required,
            limit: format(t.count_limit, { limit: policy.max_rows }),
            min: format(t.count_min, { min: "{min}" }),
            sample: format(l.panel.example, { count: "{total}" }),
            automatic: l.topics.automatic,
            instruction: t.subtopic_prompt,
        },
        bands: Object.values(policy.length_bands),
        bandNames: Object.keys(policy.length_bands).map(
            (key) => t[key as keyof typeof policy.length_bands],
        ),
        distributionTitle: t.distribution,
        lengthTitle: t.lengths,
    };
}
function Matrix({
    l,
    plan,
    verified = false,
}: {
    l: Language;
    plan: Plan;
    verified?: boolean;
}) {
    const t = l.bulkPlan,
        withSub = !!Object.keys(plan.subtopics).length;
    return (
        <table class="workspace-bulk-table">
            <caption>{t.distribution}</caption>
            <thead>
                <tr>
                    <th scope="col">{l.moderation.target_language}</th>
                    <th scope="col">{l.moderation.topic}</th>
                    <th scope="col">
                        {verified ? t.plans_expected : t.row_count}
                    </th>
                    {verified && <th scope="col">{t.actual}</th>}
                </tr>
            </thead>
            <tbody data-bulk-pairs="">
                {slots(plan).map(({ topic, sub, count, language }) => (
                    <tr>
                        <td>
                            {lang(language)!.native} <small>{language}</small>
                        </td>
                        <td>
                            {l.categories[topic]!.label} <small>{topic}</small>
                            {withSub && (
                                <span class="workspace-bulk-child">
                                    {sub
                                        ? l.categories[topic]!.subtopics[sub]!
                                              .label
                                        : l.topics.automatic}{" "}
                                    <small>{sub}</small>
                                </span>
                            )}
                        </td>
                        <td>{count}</td>
                        {verified && <td>{count}</td>}
                    </tr>
                ))}
            </tbody>
        </table>
    );
}
function Planner({
    props,
    selection,
}: {
    props: Props;
    selection: Plan | null;
}) {
    const { l, staff } = props,
        t = l.bulkPlan,
        g = l.bulkGuide;
    const plan = selection ?? initial(props),
        options = allowed(staff),
        config = plannerConfig(l, options),
        pairs = slots(plan);
    const ok =
        pairs.length > 0 &&
        Number.isInteger(plan.total) &&
        plan.total >= pairs.length &&
        plan.total <= policy.max_rows;
    const output = ok ? guide(l, plan, pairs) : null;
    return (
        <>
            <fieldset
                class="workspace-bulk-modes"
                aria-label={l.moderation.bulk_title}
            >
                <label>
                    <input
                        type="radio"
                        name="import_mode"
                        value="planned"
                        checked={!!selection}
                    />{" "}
                    {t.planned}
                </label>
                <label>
                    <input
                        type="radio"
                        name="import_mode"
                        value="direct"
                        checked={!selection}
                    />{" "}
                    {t.direct}
                </label>
            </fieldset>
            <section
                class="workspace-csv-guide"
                data-bulk-guide=""
                aria-labelledby="bulk-plan-heading"
            >
                <div hidden data-bulk-config="">
                    {JSON.stringify(config)}
                </div>
                <h2 id="bulk-plan-heading">{t.plan}</h2>
                <p>{g.prompt_steps}</p>
                <div class="workspace-bulk-prompt-options">
                    {(["languages", "topics"] as const).map((k) => {
                        const choices =
                            k === "languages"
                                ? options.map(
                                      (o) => [o.segment, o.native] as const,
                                  )
                                : Object.entries(l.categories).map(
                                      ([key, cat]) => [key, cat.label] as const,
                                  );
                        return (
                            <details class="workspace-bulk-picker">
                                <summary>
                                    {t[k]}{" "}
                                    <span data-bulk-selected={k}>
                                        {plan[k]
                                            .map((s) =>
                                                k === "topics"
                                                    ? l.categories[s]!.label
                                                    : s,
                                            )
                                            .join(", ")}
                                    </span>
                                </summary>
                                <fieldset
                                    class="workspace-bulk-choices"
                                    aria-label={t[k]}
                                >
                                    {choices.map(([key, name]) => (
                                        <label>
                                            <input
                                                type="checkbox"
                                                name={k + "[]"}
                                                value={key}
                                                checked={plan[k].includes(key)}
                                            />{" "}
                                            <span>
                                                {name} <small>{key}</small>
                                            </span>
                                        </label>
                                    ))}
                                </fieldset>
                            </details>
                        );
                    })}
                </div>
                <section
                    class="workspace-subtopic-plan"
                    aria-labelledby="bulk-subtopic-heading"
                >
                    <h3 id="bulk-subtopic-heading">{t.subtopics}</h3>
                    <p class="field-description">{t.subtopic_help}</p>
                    <p data-bulk-no-parent="" hidden={!!plan.topics.length}>
                        {t.select_required}
                    </p>
                    {Object.entries(l.categories).map(([key, cat]) => (
                        <fieldset
                            class="workspace-bulk-choices"
                            data-bulk-parent={key}
                            hidden={!plan.topics.includes(key)}
                            disabled={!plan.topics.includes(key)}
                        >
                            <legend>{cat.label}</legend>
                            {Object.entries(cat.subtopics).map(([sub, v]) => (
                                <label>
                                    <input
                                        type="checkbox"
                                        name={"subtopics[" + key + "][]"}
                                        value={sub}
                                        checked={plan.subtopics[key]?.includes(
                                            sub,
                                        )}
                                    />{" "}
                                    <span>{v.label}</span>
                                </label>
                            ))}
                        </fieldset>
                    ))}
                </section>
                <div class="workspace-bulk-count">
                    <label class="form-field">
                        {t.count}
                        <input
                            type="number"
                            name="total"
                            id="bulk-total"
                            min="1"
                            max={policy.max_rows}
                            step="1"
                            value={
                                Number.isFinite(plan.total) ? plan.total : ""
                            }
                            aria-describedby="bulk-limit"
                        />
                    </label>
                    <div class="moderation-actions" data-bulk-quick="" hidden>
                        {policy.quick_counts
                            .filter((k) => k <= policy.max_rows)
                            .map((k) => (
                                <button
                                    type="button"
                                    class="button button-secondary"
                                    data-bulk-count={k}
                                >
                                    {k}
                                </button>
                            ))}
                    </div>
                </div>
                <p class="field-description" id="bulk-limit">
                    {config.messages.limit}
                </p>
                <p data-bulk-error="" role="status"></p>
                <button
                    class="button button-secondary"
                    type="submit"
                    name="intent"
                    value="plan"
                    formnovalidate
                    data-bulk-refresh=""
                >
                    {t.refresh}
                </button>
                <div
                    class="workspace-bulk-output"
                    data-bulk-output=""
                    hidden={!ok}
                >
                    <div class="workspace-bulk-matrices">
                        <Matrix l={l} plan={ok ? plan : initial(props)} />
                        <table class="workspace-bulk-table">
                            <caption>{t.lengths}</caption>
                            <tbody data-bulk-lengths="">
                                {output?.bands.map((b) => (
                                    <tr>
                                        <th scope="row">{b.name}</th>
                                        <td>{b.count}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <details class="workspace-inline-details">
                        <summary>{g.prompt_title}</summary>
                        <textarea
                            class="workspace-bulk-prompt"
                            aria-label={g.prompt_title}
                            data-bulk-prompt=""
                            readonly
                            rows={10}
                        >
                            {output?.prompt}
                        </textarea>
                    </details>
                    <div
                        class="moderation-actions"
                        data-bulk-copy-tools=""
                        hidden
                    >
                        <button
                            class="button button-secondary"
                            type="button"
                            data-bulk-copy="prompt"
                        >
                            {g.copy}
                        </button>
                        <button
                            class="button button-secondary"
                            type="button"
                            data-bulk-copy="example"
                        >
                            {t.copy_csv}
                        </button>
                        <span
                            class="field-description"
                            role="status"
                            data-bulk-copy-status=""
                            data-copied={g.copied}
                            data-manual={g.copy_manually}
                        ></span>
                    </div>
                    <details class="workspace-inline-details">
                        <summary>{g.example}</summary>
                        <p data-bulk-sample-note="">
                            {format(l.panel.example, { count: plan.total })}
                        </p>
                        <pre
                            class="workspace-csv-example"
                            tabindex={0}
                            data-csv-example=""
                        >
                            <code>{output?.example}</code>
                        </pre>
                    </details>
                </div>
            </section>
            <details class="workspace-inline-details">
                <summary>{g.guide}</summary>
                <div class="workspace-csv-guide">
                    <p>{g.format}</p>
                    <dl class="workspace-csv-fields">
                        {Object.entries(g.fields).map(([k, help]) => (
                            <>
                                <dt>
                                    <code>{k}</code>
                                </dt>
                                <dd>
                                    {format(help, {
                                        title_limit: l.write.titleLimit,
                                        body_limit: l.write.bodyLimit,
                                        author_limit: l.write.authorLimit,
                                        author_header: simple + ",author",
                                    })}
                                </dd>
                            </>
                        ))}
                    </dl>
                    <p>
                        {t.languages} ·{" "}
                        <code>{options.map((o) => o.segment).join(", ")}</code>
                    </p>
                    <p>
                        <code>{simple}</code>
                        <br />
                        <code>{detailed}</code>
                    </p>
                    {Object.entries(l.categories).map(([k, v]) => (
                        <details class="workspace-bulk-picker">
                            <summary>
                                {v.label} <span>{k}</span>
                            </summary>
                            <dl class="workspace-topic-codes">
                                {Object.entries(v.subtopics).map(([s, sub]) => (
                                    <>
                                        <dt>{sub.label}</dt>
                                        <dd>
                                            <code>{s}</code>
                                        </dd>
                                    </>
                                ))}
                            </dl>
                        </details>
                    ))}
                </div>
            </details>
            <script type="module" src={assets.bulk}></script>
        </>
    );
}
function page(
    c: C,
    props: Props,
    content: Child,
    status: 200 | 201 | 422 | 503 = 200,
) {
    return c.html(
        <StaffPage {...props} title={props.l.moderation.bulk_title}>
            {content}
        </StaffPage>,
        status,
    );
}
function Confirm({ l }: { l: Language }) {
    return (
        <>
            <label class="age-confirmation">
                <input
                    type="checkbox"
                    name="age_confirmed"
                    value="1"
                    required
                />{" "}
                <span>
                    {l.moderation.bulk_attest}{" "}
                    <a
                        class="write-rules-link"
                        href={"/" + l.segment + "/legal/community"}
                    >
                        {l.write.write_rules}
                    </a>
                </span>
            </label>
            <button
                class="button button-primary"
                type="submit"
                data-bulk-preview=""
            >
                {l.moderation.bulk_preview}
            </button>
        </>
    );
}
function Hidden({ name, value }: { name: string; value: string | number }) {
    return <input type="hidden" autocomplete="off" name={name} value={value} />;
}
type Edit = { columns: string; records: string[] };
function form(
    c: C,
    props: Props,
    plan: Plan | null = initial(props),
    errors: string[] = [],
    csv = "",
    edit?: Edit,
) {
    const { l, csrf } = props,
        t = l.moderation;
    const action = base(l) + "/preview";
    return page(
        c,
        props,
        <>
            {!!errors.length && (
                <ul class="status status-error" role="alert">
                    {errors.map((issue) => (
                        <li>{issue}</li>
                    ))}
                </ul>
            )}
            {!!edit?.records.length && (
                <details class="moderation-panel" open>
                    <summary>
                        {l.panel.edit} · {edit.records.length}
                    </summary>
                    <form
                        class="moderation-decision-form"
                        method="post"
                        action={action}
                    >
                        <Hidden name="_token" value={csrf} />
                        <Hidden name="header" value={edit.columns} />
                        <Hidden
                            name="import_mode"
                            value={plan ? "planned" : "direct"}
                        />
                        {plan && (
                            <>
                                {(["languages", "topics"] as const).map((k) =>
                                    plan[k].map((v) => (
                                        <Hidden name={k + "[]"} value={v} />
                                    )),
                                )}
                                {Object.entries(plan.subtopics).map(
                                    ([k, subs]) =>
                                        subs.map((v) => (
                                            <Hidden
                                                name={"subtopics[" + k + "][]"}
                                                value={v}
                                            />
                                        )),
                                )}
                                <Hidden name="total" value={plan.total} />
                                <p class="field-description">
                                    {l.panel.review}
                                </p>
                            </>
                        )}
                        <code>{edit.columns}</code>
                        {edit.records.map((text, i) => (
                            <div class="form-field">
                                <label for={"record-" + i}>
                                    {t.bulk_paste} #{i + 1}
                                </label>
                                <textarea
                                    name={"records[" + i + "]"}
                                    rows={3}
                                    id={"record-" + i}
                                >
                                    {text}
                                </textarea>
                                <label class="age-confirmation">
                                    <input
                                        type="checkbox"
                                        name="skip[]"
                                        value={i}
                                    />{" "}
                                    {l.panel.skip}
                                </label>
                            </div>
                        ))}
                        <Confirm l={l} />
                    </form>
                </details>
            )}
            <section class="moderation-panel workspace-bulk-entry">
                <p>{format(t.bulk_intro, { limit: policy.max_rows })}</p>
                <form
                    class="moderation-decision-form"
                    method="post"
                    enctype="multipart/form-data"
                    action={action}
                >
                    <Hidden name="_token" value={csrf} />
                    <Planner props={props} selection={plan} />
                    <label class="form-field">
                        {t.bulk_paste}
                        <textarea
                            id="csv"
                            name="csv"
                            rows={9}
                            spellcheck={false}
                        >
                            {csv}
                        </textarea>
                    </label>
                    <label class="form-field">
                        {t.bulk_file}
                        <input
                            type="file"
                            id="csv_file"
                            name="csv_file"
                            accept=".csv,text/csv,text/plain"
                        />
                    </label>
                    <Confirm l={l} />
                </form>
            </section>
        </>,
        errors.length ? 422 : 200,
    );
}

function preview(
    c: C,
    props: Props,
    b: Batch,
    token: string,
    status: 200 | 422 | 503 = 200,
) {
    const { l, staff, csrf } = props,
        t = l.moderation,
        s = l.staffflow;
    const examples = b.rows.filter(sample).length,
        dupes = b.duplicates.filter((d) => d !== null).length,
        reprints = b.duplicates.filter(Boolean).length;
    return page(
        c,
        props,
        <>
            {status !== 200 && (
                <p role="alert" class="status status-error">
                    {status === 503
                        ? t.bulk_unavailable
                        : examples
                          ? format(l.panel.example, { count: examples })
                          : s.reprint_reason}
                </p>
            )}
            {examples > 0 && status === 200 && (
                <p class="status" role="status">
                    {format(l.panel.example, { count: examples })}
                </p>
            )}
            {b.plan && <Matrix l={l} plan={b.plan} verified />}
            <div class="moderation-list">
                {b.rows.map((r, i) => {
                    const topic = l.categories[r.category_key]!;
                    return (
                        <article class="moderation-card">
                            <p>
                                {r.locale} · {topic.label} ·{" "}
                                {r.subtopic_key
                                    ? topic.subtopics[r.subtopic_key]!.label
                                    : l.topics.automatic}
                            </p>
                            {b.duplicates[i] !== null && (
                                <strong class="moderation-pill">
                                    {s.duplicate}
                                </strong>
                            )}
                            {sample(r) && (
                                <strong class="moderation-pill">
                                    {l.bulkGuide.example}
                                </strong>
                            )}
                            <h2>{r.title}</h2>
                            {r.author_display_name && (
                                <p>{r.author_display_name}</p>
                            )}
                            <div class="confession-body">
                                {r.body.split(/\r\n?|\n/).map((v, i) => (
                                    <>
                                        {i > 0 && <br />}
                                        {v}
                                    </>
                                ))}
                            </div>
                        </article>
                    );
                })}
            </div>
            <form
                class="moderation-decision-form"
                method="post"
                action={base(l) + "/publish"}
            >
                <Hidden name="_token" value={csrf} />
                <Hidden name="preview" value={token} />
                {dupes > 0 && !examples && (
                    <p>{format(s.skipped, { count: dupes })}</p>
                )}
                {staff.admin && reprints > 0 && !examples && (
                    <details class="workspace-inline-details">
                        <summary>{s.reprint}</summary>
                        <label class="form-field">
                            {s.reprint_reason}
                            <select name="reprint_reason" id="reprint_reason">
                                <option value="">—</option>
                                <option value="authorized_reissue">
                                    {s.authorized_reissue}
                                </option>
                                <option value="topic_edition">
                                    {s.topic_edition}
                                </option>
                            </select>
                        </label>
                        <label class="age-confirmation">
                            <input
                                type="checkbox"
                                name="confirm_reprint"
                                value="1"
                            />
                            <span>
                                {format(s.confirm_reprint, { count: reprints })}
                            </span>
                        </label>
                    </details>
                )}
                <div class="moderation-actions moderation-decision-actions">
                    {!examples && (
                        <button class="button button-primary" type="submit">
                            {dupes
                                ? s.apply
                                : format(t.bulk_publish, {
                                      count: b.rows.length,
                                  })}
                        </button>
                    )}
                    <button
                        class="button button-secondary"
                        type="submit"
                        name="intent"
                        value="edit"
                    >
                        {l.panel.edit}
                    </button>
                </div>
            </form>
        </>,
        status,
    );
}
async function context(c: C): Promise<Props | null> {
    const l = lang(c.req.param("locale") ?? ""),
        staff = await currentStaff(c);
    return staff && l ? { staff, l, csrf: csrfToken(c) } : null;
}
function invalid(c: C, props: Props) {
    return form(c, props, initial(props), [props.l.moderation.bulk_invalid]);
}
function stillScoped(staff: Staff, b: Batch) {
    return b.rows.every((r) => staff.locales.includes(r.locale));
}
staffBulk.get(path, async (c) => {
    const props = await context(c);
    if (!props) return c.notFound();
    const token = getCookie(c, resumeCookie);
    if (!token) return form(c, props);
    deleteCookie(c, resumeCookie, {
        path: "/",
        secure: true,
        sameSite: "Strict",
        httpOnly: true,
    });
    const b = await lookup(c, props, token);
    if (!b) return invalid(c, props);
    return stillScoped(props.staff, b)
        ? preview(c, props, b, token)
        : c.notFound();
});
staffBulk.post(path + "/preview", async (c) => {
    const props = await context(c);
    if (!props) return c.notFound();
    const { l } = props,
        f = await c.req.formData().catch(() => new FormData());
    if (
        ["import_mode", "intent", "total", "age_confirmed"].some(
            (k) => f.getAll(k).length > 1,
        )
    )
        return invalid(c, props);
    const refresh = field(f, "intent") === "plan",
        mode = field(f, "import_mode");
    const input = refresh
        ? { csv: field(f, "csv"), skip: false }
        : await extract(f);
    if (!input || !valid(input.csv)) return invalid(c, props);
    const { plan, errors } =
        refresh || (mode === "planned" && !input.skip)
            ? selection(props, f, refresh)
            : { plan: null, errors: [] as string[] };
    if (
        !refresh &&
        (!accepted(field(f, "age_confirmed")) ||
            !["direct", "planned", ""].includes(mode))
    )
        errors.push(l.moderation.bulk_invalid);
    if (refresh || errors.length)
        return form(c, props, plan, errors, input.csv);
    const data = parseCsv(props, input.csv, plan);
    if (data.errors.length)
        return form(c, props, plan, data.errors, input.csv, data);
    const b = {
        plan,
        rows: data.rows,
        columns: data.columns,
        ...(await fingerprints(c, data.rows)),
    };
    const token = await store(c, props, b);
    return token ? preview(c, props, b, token) : c.notFound();
});
staffBulk.post(path + "/publish", async (c) => {
    const props = await context(c);
    if (!props) return c.notFound();
    const { staff, l } = props,
        f = await c.req.formData().catch(() => new FormData()),
        token = field(f, "preview");
    const b = await lookup(c, props, token);
    if (
        !b ||
        ["intent", "confirm_reprint", "reprint_reason"].some(
            (k) => f.getAll(k).length > 1,
        )
    )
        return invalid(c, props);
    if (!stillScoped(staff, b)) return c.notFound();
    const id = token.slice(0, 36);
    if (field(f, "intent") === "edit") {
        const records = b.rows.map((r) => csvLine(r, b.columns));
        await c.env.DB.prepare(
            "DELETE FROM staff_bulk_previews WHERE id=? AND session_hash=? AND NOT EXISTS(SELECT 1 FROM staff_bulk_receipts WHERE id=?)",
        )
            .bind(id, staff.session, id)
            .run();
        return form(c, props, b.plan, [], [b.columns, ...records].join("\n"), {
            columns: b.columns,
            records,
        });
    }
    const reprint = accepted(field(f, "confirm_reprint")),
        reason = field(f, "reprint_reason");
    if (reprint && !staff.admin) return c.notFound();
    if (
        b.rows.some(sample) ||
        (reprint && !["authorized_reissue", "topic_edition"].includes(reason))
    )
        return preview(c, props, b, token, 422);
    let result;
    for (let attempt = 0; attempt < 5; attempt++) {
        try {
            result = await apply(c, props, id, b, reprint ? reason : null);
            break;
        } catch (error) {
            // D1 rolls back receipts and effects if an alias collision forces
            // regeneration. Never log SQL or private contents on failure.
            if (
                attempt < 4 &&
                error instanceof Error &&
                error.message.includes("stories.author_alias")
            )
                continue;
            return preview(c, props, b, token, 503);
        }
    }
    if (!result) return c.notFound();
    const { count, links, replayed } = result,
        skipped = b.rows.length - count;
    return page(
        c,
        props,
        <>
            <p class="status status-success" role="status">
                {format(l.moderation.bulk_published, { count })}
            </p>
            {skipped > 0 && (
                <p>{format(l.staffflow.skipped, { count: skipped })}</p>
            )}
            <ul class="workspace-published-links">
                {links.map((r) => (
                    <li>
                        <a
                            href={
                                "/" +
                                code(r.locale!).segment +
                                "/confession/" +
                                r.public_id
                            }
                        >
                            {r.title}
                        </a>
                    </li>
                ))}
            </ul>
            <a class="button button-secondary" href={base(l)}>
                {l.moderation.bulk_action}
            </a>
        </>,
        replayed || !count ? 200 : 201,
    );
});
