import { publicRequest, productionOrigin } from "./workspace-runtime";
import { prepareResponse, type OpenAIInput } from "./openai-responses";
import { enabledRuntime } from "./data";
import {
    draftSimilarity,
    normalizeDraft as normalize,
    similarityDistance,
} from "./automation-similarity";
import { encodeBase64, decodeBase64 } from "hono/utils/encode";
import catalog from "../.generated/catalog.json";
import { languages, type Bindings } from "./data";
import { activeAdminSql, type Staff } from "./staff-auth";
import { sqlTime, epoch } from "./staff-calendar";
import { authorAlias } from "./write";
import { fold } from "./search";
import { digest } from "./session";
import { normalizeStory, classify } from "./staff-subtopics";

const config = catalog.automation,
    production = config.production,
    editorial = catalog.production,
    review = catalog.review;
export const kinds = ["confession", "comment"] as const;
export const purposes = ["review", "approve", "generate", "publish"] as const;
export const assessments = [
    "natural",
    "setting",
    "risk",
    "repeat",
    "language",
] as const;
export const phases = [
    "draft",
    "published",
    "skipped",
    "withdrawn",
    "failed",
    "expired",
    "reserved",
] as const;
export type Kind = (typeof kinds)[number];
type Purpose = "generate" | "review" | "quality";
export type Controls = {
    live_enabled?: number;
    version: number;
    supply_version: number;
    generate: number;
    publish: number;
    review: number;
    approve: number;
    languages: string[];
    pilot: string[];
    model_profile: string | null;
    story_model: string | null;
    story_rotation: number;
    generation_budget: number;
    review_budget: number;
    monthly_budget: number;
};
export type Rule = {
    locale: string;
    category: string;
    kind: Kind;
    minimum: number;
    maximum: number;
    ceiling: number;
};
type Candidate = {
    kind: Kind;
    target: number;
    story: number;
    parent_version: number;
    version: number;
    locale: string;
    submitted_at: string;
    category: string;
    subject: string | null;
    title: string;
    body: string;
    author: string | null;
    context: string;
};
export type Task = {
    id: number;
    day: string;
    batch: string;
    locale: string;
    kind: Kind;
    category: string;
    slot: number;
    status: string;
    subject: string | null;
    ciphertext: string | null;
    parent: number | null;
    parent_version: number | null;
    published_id: number | null;
    assessment: string | null;
    editor_scope: string;
    created_at: string;
};
const language = (id: string) => languages.find((lang) => lang.code === id)!;
const bytes = (v: string) => new TextEncoder().encode(v);
export async function controls(env: Bindings): Promise<Controls> {
    const c = await env.DB.prepare(
        "SELECT * FROM automation_controls WHERE id=1",
    ).first<
        Omit<Controls, "languages" | "pilot"> & {
            languages: string;
            pilot: string;
        }
    >();
    if (!c) throw Error("Missing disabled defaults");
    return {
        ...c,
        languages: JSON.parse(c.languages),
        pilot: JSON.parse(c.pilot),
    };
}
const approved = (env: Bindings) =>
    publicRequest(env, productionOrigin) ? env.SERVICES?.ai : undefined;
const isLab = (env: Bindings) =>
    !env.PRODUCTION &&
    !env.WORKSPACE &&
    env.LAB === "synthetic" &&
    env.AUTOMATION_LAB === "synthetic" &&
    !!env.TEST_KEY;
export const monthLimit = (env: Bindings) =>
    isLab(env)
        ? Math.max(0, env.AUTOMATION_LAB_MONTHLY_CENTS ?? 0)
        : (approved(env)?.monthlyCents ?? 0);
type Profile = { input: number; output: number; model: string };
function profile(c: Controls, story = false): Profile | null {
    const dedicated = story && !!c.story_model;
    const id = dedicated ? c.story_model : c.model_profile;
    const presets: Record<string, { input: number; output: number }> = dedicated
        ? config.story_profiles
        : config.profiles;
    if (!id || !Object.hasOwn(presets, id)) return null;
    const rates = presets[id]!;
    return [rates.input, rates.output].every(
        (v) => Number.isSafeInteger(v) && v > 0,
    )
        ? { ...rates, model: id }
        : null;
}
// The first production release permits only staff-reviewed drafts and advisory reviews.
// Recheck DB controls in addition to the form: an old simulator row grants no rights.
function liveControls(env: Bindings, c: Controls) {
    const policy = approved(env);
    return (
        !!policy &&
        c.live_enabled === 1 &&
        !c.approve &&
        !c.publish &&
        !c.pilot.length &&
        !c.story_model &&
        c.model_profile === policy.model &&
        c.languages.length > 0 &&
        c.languages.every((code) => policy.languages.includes(code)) &&
        [c.generation_budget, c.review_budget, c.monthly_budget].every(
            (n) => Number.isSafeInteger(n) && n >= 0,
        ) &&
        c.monthly_budget > 0 &&
        c.monthly_budget <= policy.monthlyCents &&
        c.generation_budget + c.review_budget <= policy.dailyCents &&
        (!c.generate || (policy.generate && c.generation_budget > 0)) &&
        (!c.review || (!!policy.noticeSince && c.review_budget > 0))
    );
}
export function ready(env: Bindings, c: Controls) {
    return (
        (isLab(env) || liveControls(env, c)) &&
        monthLimit(env) > 0 &&
        config.max_daily_cents > 0 &&
        /^[\w.:-]{1,128}$/.test(config.policy) &&
        !!profile(c) &&
        !!profile(c, true)
    );
}
const disclosed = (env: Bindings, now: string) => {
    const date = isLab(env)
        ? env.AUTOMATION_LAB_NOTICE_SINCE
        : approved(env)?.noticeSince;
    return date &&
        date <= now &&
        Number.isFinite(epoch(date)) &&
        sqlTime(epoch(date)) === date
        ? date
        : null;
};
const enabled = (c: Controls, locale: string) =>
    c.languages.includes(locale) && !!language(locale);
const pilot = (c: Controls, locale: string, kind: Kind) =>
    c.pilot.includes(locale + "|" + kind);
const hmac = async (env: Bindings) => {
    if (!enabledRuntime(env) || !env.TEST_KEY) throw Error("No local fixture");
    const key = await crypto.subtle.importKey(
        "raw",
        bytes(env.TEST_KEY),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"],
    );
    return async (text: string) =>
        Array.from(
            new Uint8Array(await crypto.subtle.sign("HMAC", key, bytes(text))),
            (n) => n.toString(16).padStart(2, "0"),
        ).join("");
};
const draw = async (
    sign: Awaited<ReturnType<typeof hmac>>,
    seed: string,
    lo: number,
    hi: number,
) => {
    if (lo === hi) return lo;
    return (
        lo +
        Math.floor(
            (parseInt((await sign(seed)).slice(0, 8), 16) / 4294967296) *
                (hi - lo + 1),
        )
    );
};
const zone = new Intl.DateTimeFormat("en-US", {
    timeZone: production.timezone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hourCycle: "h23",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
});
function local(utc: number) {
    const p = Object.fromEntries(
        zone.formatToParts(utc).map((v) => [v.type, Number(v.value)]),
    );
    return Date.UTC(
        p.year!,
        p.month! - 1,
        p.day!,
        p.hour!,
        p.minute!,
        p.second!,
    );
}
const shift = (now: string, seconds: number) =>
    sqlTime(epoch(now) + seconds * 1000);
export const dates = (now: string) => {
    const wall = sqlTime(local(epoch(now))),
        day = wall.slice(0, 10);
    const date = (offset: number) =>
        shift(day + " 00:00:00", offset * 86400).slice(0, 10);
    function midnight(offset: number) {
        const value = epoch(date(offset) + " 00:00:00");
        let utc = value;
        for (let i = 0; i < 2; i++) utc += value - local(utc);
        return sqlTime(utc);
    }
    const start = midnight(0),
        end = midnight(1);
    const monday = -((new Date(epoch(day + " 00:00:00")).getUTCDay() + 6) % 7);
    return {
        wall,
        day,
        date,
        midnight,
        start,
        end,
        monday,
        due: (limit: number) =>
            Math.min(
                limit,
                1 +
                    Math.floor(
                        (limit * (epoch(now) - epoch(start))) /
                            (epoch(end) - epoch(start)),
                    ),
            ),
    };
};
export const pairKey = (r: Pick<Rule, "locale" | "category" | "kind">) =>
    [r.locale, r.category, r.kind].join("|");
const categories = Object.keys(languages[0]!.categories);
const pairs = languages.flatMap((l) =>
    categories.flatMap((category) =>
        kinds.map((kind) => ({ locale: l.code, category, kind })),
    ),
);
export const getRules = async (env: Bindings) =>
    (await env.DB.prepare("SELECT * FROM ai_production_rules").all<Rule>())
        .results;
function rules(rows: Rule[]) {
    const indexed = new Map(rows.map((r) => [pairKey(r), r]));
    return pairs.map((pair) => {
        const rule =
            indexed.get(pairKey(pair)) ??
            indexed.get(pairKey({ ...pair, category: "*" })) ??
            indexed.get("*|*|" + pair.kind);
        return {
            ...pair,
            source: (!rule || rule.locale === "*"
                ? "global"
                : rule.category === "*"
                  ? "language"
                  : "pair") as "global" | "language" | "pair",
            minimum: rule?.minimum ?? 0,
            maximum: rule?.maximum ?? 0,
            ceiling: rule?.ceiling ?? 0,
        };
    });
}
export function previewRule(rows: Rule[], proposal: Rule, inherit: boolean) {
    const id = pairKey(proposal);
    const others = rows.filter((r) => pairKey(r) !== id);
    if (inherit && others.length === rows.length) return null;
    const proposed = rules(inherit ? others : [...others, proposal]);
    const affected = rules(rows).filter(
        (r, i) =>
            r.kind === proposal.kind &&
            [r.locale, "*"].includes(proposal.locale) &&
            [r.category, "*"].includes(proposal.category) &&
            (inherit ? r.source : proposed[i]!.source) ===
                (proposal.locale === "*"
                    ? "global"
                    : proposal.category === "*"
                      ? "language"
                      : "pair"),
    ).length;
    const kind = proposed.filter((r) => r.kind === proposal.kind);
    return {
        affected,
        maximum: kind.reduce((n, r) => n + r.maximum, 0),
        ceiling: Math.min(
            production.daily_limit,
            kind.reduce((n, r) => n + r.ceiling, 0),
        ),
    };
}
const pace = [1, 2, 1, 0, 1, 1, 1, 2, 0, 1, 1, 1];
const deck = categories
    .flatMap((category, i) => {
        const keys = Object.keys(languages[0]!.categories[category]!.subtopics);
        return keys.map((subject, j) => ({
            rank: (j + (i + 0.5) / categories.length) / keys.length,
            category,
            subject,
        }));
    })
    .sort((a, b) => a.rank - b.rank);
export const cycle = deck.length;
export function calendar(locale: string, day: string) {
    const index = languages.findIndex((l) => l.code === locale);
    const days = Math.floor(epoch(day + " 00:00:00") / 86400000) + index;
    const phase = days % pace.length;
    const start =
        days -
        phase +
        pace.slice(0, phase).reduce((a, b) => a + b, 0) +
        index * 4;
    const selected = new Map<string, string>();
    for (let i = 0; i < pace[phase]!; i++) {
        const row = deck[(start + i) % cycle]!;
        selected.set(row.category, row.subject);
    }
    return selected;
}
export async function forecast(env: Bindings, now: string, row: Rule) {
    const d = dates(now),
        sign = await hmac(env);
    return Promise.all(
        Array.from({ length: 7 }, async (_, i) => ({
            date: d.date(i),
            target: await draw(
                sign,
                d.date(i) + "|" + pairKey(row),
                row.minimum,
                row.maximum,
            ),
        })),
    );
}
type Supply = {
    guest: number;
    staff: number;
    ai: number;
    pending: number;
    attempts: number;
    reserved: number;
    week: number;
    total: number;
    coverage: number;
    history: number;
    people: number;
    recentAI: number;
};
const empty = (): Supply => ({
    guest: 0,
    staff: 0,
    ai: 0,
    pending: 0,
    attempts: 0,
    reserved: 0,
    week: 0,
    total: 0,
    coverage: 0,
    history: 0,
    people: 0,
    recentAI: 0,
});
export async function plan(env: Bindings, now: string, c: Controls) {
    const db = env.DB,
        d = dates(now),
        sign = await hmac(env);
    const since = shift(now, -editorial.pending_grace_minutes * 60);
    const month = d.date(1 - Number(d.day.slice(-2)) - 1).slice(0, 7);
    const today = "p.published_at>=? AND p.published_at<?";
    const supply = (story: boolean) => {
        const scope = story ? "p" : "s",
            from = story
                ? "stories p"
                : "reader_comments p JOIN stories s ON s.id=p.story";
        return db
            .prepare(
                "SELECT " +
                    scope +
                    ".locale," +
                    scope +
                    ".category_key category,'" +
                    (story ? "confession" : "comment") +
                    "' kind," +
                    "SUM(CASE WHEN " +
                    today +
                    " AND p.origin='guest' THEN 1 ELSE 0 END) guest,SUM(CASE WHEN " +
                    today +
                    " AND p.origin='staff' THEN 1 ELSE 0 END) staff," +
                    "SUM(CASE WHEN " +
                    today +
                    " AND p.origin='ai' THEN 1 ELSE 0 END) ai," +
                    "SUM(CASE WHEN p.published_at>=? AND p.published_at<? AND p.origin IN ('guest','staff') THEN 1 ELSE 0 END) people," +
                    "SUM(CASE WHEN p.published_at>=? AND p.published_at<? AND p.origin='ai' THEN 1 ELSE 0 END) recentAI," +
                    "SUM(CASE WHEN p.published_at>=? AND p.published_at<? AND p.status='public' AND p.approved=1 AND p.origin IN ('guest','staff') THEN 1 ELSE 0 END) week," +
                    "SUM(CASE WHEN p.published_at>=? AND p.published_at<? AND p.status='public' AND p.approved=1 AND p.origin IN ('guest','staff') THEN 1 ELSE 0 END) total," +
                    "SUM(CASE WHEN p.published_at>=? AND p.published_at<? AND p.status='public' AND p.approved=1 THEN 1 ELSE 0 END) coverage " +
                    "FROM " +
                    from +
                    " WHERE p.published_at>=? AND p.published_at<? GROUP BY 1,2",
            )
            .bind(
                d.start,
                d.end,
                d.start,
                d.end,
                d.start,
                d.end,
                d.midnight(d.monday - 28),
                d.midnight(d.monday),
                d.midnight(d.monday - 28),
                d.midnight(d.monday),
                d.midnight(-7),
                d.start,
                d.midnight(-30),
                d.start,
                d.midnight(-30),
                d.start,
                d.midnight(-35),
                d.end,
            );
    };
    const [stories, comments, pending, tasks, traffic, active] = await db.batch<
        Rule & Supply & { views: number; id: number }
    >([
        supply(true),
        supply(false),
        db
            .prepare(
                "SELECT s.locale,r.category_key category,'confession' kind,count(*) pending FROM write_revisions r JOIN stories s ON s.id=r.story WHERE s.status='unpublished' AND s.ever_public=0 AND r.status='pending' AND r.submitted_at BETWEEN ? AND ? GROUP BY 1,2 UNION ALL " +
                    "SELECT s.locale,s.category_key,'comment',count(*) FROM reader_comments m JOIN stories s ON s.id=m.story WHERE m.status='unpublished' AND m.created_at BETWEEN ? AND ? AND m.origin='guest' GROUP BY 1,2",
            )
            .bind(since, now, since, now),
        db
            .prepare(
                "SELECT locale,category,kind,SUM(day=?) attempts,SUM(day<?) history,SUM(day=? AND published_at IS NOT NULL) ai,SUM(day=? AND status IN ('reserved','draft')) reserved FROM ai_production_tasks WHERE day BETWEEN ? AND ? GROUP BY 1,2,3",
            )
            .bind(d.day, d.day, d.day, d.day, d.date(-7), d.day),
        db
            .prepare(
                "SELECT locale,sum(responses) views FROM public_traffic_months WHERE month=? GROUP BY locale",
            )
            .bind(month),
        db
            .prepare(
                "SELECT id,locale,category,kind FROM ai_production_tasks WHERE day=? AND status IN ('reserved','draft') ORDER BY id",
            )
            .bind(d.day),
    ]);
    const counts = new Map<string, Supply>();
    for (const group of [stories, comments, pending, tasks])
        for (const r of group!.results) {
            const old = counts.get(pairKey(r)) ?? empty();
            counts.set(pairKey(r), {
                ...old,
                ...r,
                ai: Math.max(old.ai, r.ai ?? 0),
            });
        }
    const byLanguage = new Map<string, { week: number; total: number }>();
    for (const [k, r] of counts)
        if (k.endsWith("|confession")) {
            const locale = k.split("|")[0]!,
                old = byLanguage.get(locale) ?? { week: 0, total: 0 };
            byLanguage.set(locale, {
                week: old.week + r.week,
                total: old.total + r.total,
            });
        }
    const views = new Map(traffic!.results.map((r) => [r.locale, r.views]));
    const list = await getRules(env);
    const rows = await Promise.all(
        rules(list).map(async (rule) => {
            const { locale, category, kind, minimum, maximum, ceiling } = rule;
            const info = counts.get(pairKey(rule)) ?? empty();
            const target = await draw(
                sign,
                d.day + "|" + pairKey(rule),
                minimum,
                maximum,
            );
            let capacity = Math.max(
                0,
                Math.min(
                    target -
                        info.guest -
                        info.staff -
                        Math.min(1, info.pending),
                    ceiling,
                ) - info.ai,
            );
            if (approved(env) && kind !== "confession") capacity = 0;
            const rotate = c.story_rotation && kind === "confession";
            const subject = rotate
                ? (calendar(locale, d.day).get(category) ?? null)
                : null;
            if (rotate)
                capacity =
                    subject &&
                    !info.guest &&
                    !info.staff &&
                    !info.pending &&
                    !info.ai
                        ? Math.min(1, capacity)
                        : 0;
            const history = rotate ? (byLanguage.get(locale) ?? info) : info;
            const units = 60 * history.week + 7 * history.total;
            const reduction =
                kind === "confession" && capacity
                    ? Math.min(
                          capacity,
                          Math.floor(units / 630) +
                              Number(
                                  units % 630 > 0 &&
                                      (await draw(
                                          sign,
                                          "history|" +
                                              [d.day, locale, category].join(
                                                  "|",
                                              ),
                                          0,
                                          629,
                                      )) <
                                          units % 630,
                              ),
                      )
                    : 0;
            capacity -= reduction;
            const priority =
                kind === "confession"
                    ? Math.max(0, catalog.categoryMin - info.coverage) +
                      Math.min(
                          6,
                          Math.floor(Math.log10(1 + (views.get(locale) ?? 0))),
                      )
                    : 0;
            return {
                ...info,
                ...rule,
                subject,
                target,
                capacity,
                reduction,
                priority,
                remaining: Math.max(0, capacity - info.reserved),
            };
        }),
    );
    const maximum = Math.max(
            0,
            approved(env)?.dailyDrafts ?? production.daily_limit,
        ),
        minimum = Math.ceil(
            (maximum *
                Math.max(0, Math.min(100, production.daily_min_percent))) /
                100,
        );
    const target = await draw(sign, "pool|" + d.day, minimum, maximum);
    const people = rows.reduce(
        (n, r) =>
            n +
            (r.ceiling && enabled(c, r.locale)
                ? Math.min(r.target, r.guest + r.staff)
                : 0),
        0,
    );
    const available = Math.max(0, target - people),
        allocated = rows.reduce((n, r) => n + r.ai + r.reserved, 0);
    const capacities = new Map(rows.map((r) => [pairKey(r), r.capacity]));
    let free = available - rows.reduce((n, r) => n + r.ai, 0);
    const cancel: number[] = [];
    for (const held of active!.results) {
        const key = pairKey(held),
            capacity = capacities.get(key) ?? 0;
        if (free <= 0 || capacity <= 0) cancel.push(held.id);
        else {
            capacities.set(key, capacity - 1);
            free--;
        }
    }
    return {
        rows,
        list,
        cancel,
        d,
        minimum,
        maximum,
        target,
        people,
        available,
        allocated,
    };
}

type Target = Pick<
    Task,
    "day" | "locale" | "kind" | "category" | "slot" | "subject"
>;
const voices = [
    "quiet",
    "candid",
    "wry",
    "tender",
    "conflicted",
    "flustered",
] as const;
const forms = [
    "scene",
    "memory",
    "note",
    "dialogue",
    "habit",
    "contrast",
] as const;
export async function brief(env: Bindings, target: Target) {
    const { day, locale, kind, category, slot } = target,
        seed = [day, locale, category, kind].join("|");
    const sign = await hmac(env);
    const profile = catalog.editorial[locale as keyof typeof catalog.editorial];
    async function pick<T>(axis: string, values: readonly T[], n = slot) {
        const round = Math.floor((n - 1) / values.length);
        const shuffled = await Promise.all(
            values.map(async (value, i) => ({
                value,
                hash: await sign(["editorial", seed, axis, round, i].join("|")),
            })),
        );
        shuffled.sort((a, b) => a.hash.localeCompare(b.hash));
        return shuffled[(n - 1) % values.length]!.value;
    }
    const story = kind === "confession";
    const range = await pick(
        "length",
        story
            ? [
                  [170, 330],
                  [280, 490],
                  [390, 670],
                  [510, 850],
                  [690, 1080],
                  [900, 1450],
              ]
            : [
                  [24, 100],
                  [35, 135],
                  [45, 170],
              ],
    );
    const scale = locale === "ja" ? 0.45 : locale === "ko" ? 0.65 : 1;
    const base = {
        min: Math.floor(range[0]! * scale),
        max: Math.ceil(range[1]! * scale),
        register: profile.register,
        dialogue: profile.dialogue,
    };
    if (!story) return { ...base, subject: null };
    const cycle = Math.ceil(slot / 6);
    const pack = await pick(
        "scene-pack",
        [profile.scenes, profile.more_scenes],
        cycle,
    );
    const fact = await pick("fact", profile.facts, cycle);
    const setting = await pick("setting", [fact.setting, ...pack]);
    const keys = Object.keys(language(locale).categories[category]!.subtopics);
    const offset = (slot - 1) % keys.length,
        start = slot - offset;
    let position = keys.length <= 2 ? offset + 1 : slot;
    if (
        !target.subject &&
        keys.length > 2 &&
        start > 1 &&
        offset < 2 &&
        (await pick("subject", keys, start - 1)) ===
            (await pick("subject", keys, start))
    )
        position = start + 1 - offset;
    return {
        ...base,
        setting,
        reference: setting === fact.setting ? fact.reference : null,
        voice: await pick("voice", voices),
        form: await pick("form", forms),
        subject: target.subject ?? (await pick("subject", keys, position)),
    };
}
const micro = 1_000_000;
export async function spending(env: Bindings, now: string, c: Controls) {
    const day = dates(now).day,
        month = day.slice(0, 7);
    const grouped = (
        await env.DB.prepare(
            "SELECT u.locale,u.kind,u.purpose,u.status,count(*) calls,sum(u.committed) committed,sum(u.reserved_cents) held," +
                "sum(CASE WHEN u.day=? THEN u.committed ELSE 0 END) today,sum(u.input_tokens) inputs,sum(u.output_tokens) outputs," +
                "CASE WHEN count(*)=count(u.estimated_microcents) THEN sum(u.estimated_microcents) END estimate," +
                "sum(CASE WHEN u.purpose='generate' AND t.status='published' THEN 1 ELSE 0 END) published " +
                "FROM automation_usage u LEFT JOIN ai_production_tasks t ON t.id=u.task WHERE u.day>=? AND u.day<? GROUP BY u.locale,u.kind,u.purpose,u.status ORDER BY 1,2,3,4",
        )
            .bind(day, month + "-01", month + "-32")
            .all<{
                locale: string;
                kind: Kind;
                purpose: Purpose;
                status: string;
                calls: number;
                committed: number;
                held: number;
                today: number;
                inputs: number | null;
                outputs: number | null;
                estimate: number | null;
                published: number;
            }>()
    ).results;
    const cap = Math.min(monthLimit(env), c.monthly_budget),
        total = grouped.reduce((n, r) => n + r.committed, 0);
    const daily = (review: boolean) =>
        Math.ceil(
            grouped.reduce(
                (n, r) =>
                    n + ((r.purpose === "review") === review ? r.today : 0),
                0,
            ) / micro,
        );
    return {
        grouped,
        month,
        cap,
        committed: Math.ceil(total / micro),
        review: daily(true),
        generation: daily(false),
        threshold:
            [100, 80, 50].find(
                (level) => cap > 0 && total * 100 >= level * cap * micro,
            ) ?? 0,
    };
}
// Fixture transport has no URL, provider key or HTTP client. A callback receives
// routing metadata only; neither a pending submission nor its parent can escape.
type FixtureReply = {
    title?: string;
    body?: string;
    premise?: string;
    verdict?: "safe" | "urgent" | "review";
    reason?: string;
    input: number;
    output: number;
};
type FixtureInput = {
    purpose: Purpose;
    locale: string;
    category: string;
    kind: Kind;
    id: number;
};
export type AutomationFixture = (
    meta: FixtureInput,
) => Promise<FixtureReply | null>;
type Transport = AutomationFixture | { apiKey: string };
const placeholder: AutomationFixture = async ({
    purpose,
    locale,
    category,
    kind,
    id,
}) => {
    if (purpose !== "generate")
        return { verdict: "review", reason: "other", input: 15, output: 8 };
    const l = language(locale),
        topic = l.categories[category]!;
    const token = String.fromCharCode(
        97 + (id % 26),
        97 + (Math.floor(id / 26) % 26),
        97 + (Math.floor(id / 676) % 26),
    );
    const text = (
        token +
        " · " +
        topic.label +
        " · " +
        topic.title +
        " · " +
        token
    ).toLowerCase();
    return {
        input: 60,
        output: 90,
        title: (token + " · " + topic.label).toLowerCase(),
        body: kind === "comment" ? text.replace(/[?？]/g, "") + "?" : text,
    };
};
async function request(
    env: Bindings,
    now: string,
    c: Controls,
    meta: FixtureInput,
    size: number,
    transport: Transport,
    input?: OpenAIInput,
) {
    const { purpose, kind, locale, id } = meta,
        prices = profile(c, purpose === "generate" && kind === "confession");
    if (!prices || !ready(env, c) || !enabled(c, locale)) return null;
    const checking = purpose === "review",
        field = checking ? "review_budget" : "generation_budget";
    const cap = Math.min(monthLimit(env), c.monthly_budget),
        day = dates(now).day;
    const month = day.slice(0, 7),
        key = purpose + ":" + id;
    const output = config.max_output_tokens[purpose];
    const live = approved(env);
    const prepared =
        live &&
        input &&
        input.purpose === purpose &&
        input.kind === kind &&
        input.locale === locale
            ? prepareResponse(input, prices.model, output)
            : null;
    if (typeof transport === "function" ? !isLab(env) : !prepared?.bytes)
        return null;
    const cost = Math.ceil(
        (((prepared?.bytes ?? size) + 1024) * prices.input +
            output * prices.output) /
            micro,
    );
    if (!Number.isSafeInteger(cost) || cost < 1) return null;
    const gate = checking
        ? "review=1"
        : purpose === "generate"
          ? "generate=1"
          : "generate=1 AND publish=1";
    const source = checking
        ? "EXISTS(SELECT 1 FROM ai_reviews WHERE id=? AND state='working')"
        : "EXISTS(SELECT 1 FROM ai_production_tasks WHERE id=? AND status='" +
          (purpose === "generate" ? "reserved" : "draft") +
          "')";
    // In one atomic write, recheck the grant, the exact still-pending version
    // and its opt-in, plus both the shared daily and monthly limits.
    const checks = live
        ? " AND live_enabled=1 AND publish=0 AND approve=0" +
          " AND (SELECT COALESCE(sum(committed),0) FROM automation_usage WHERE day=?)<=?" +
          (checking
              ? " AND EXISTS (SELECT 1 FROM ai_reviews a JOIN ai_candidates v ON a.kind=v.kind AND a.story=v.story AND a.target=v.target AND a.version=v.version AND a.parent_version=v.parent_version AND a.locale=v.locale WHERE a.id=? AND a.state='working' AND v.author IS NULL" +
                unblocked +
                optIn +
                ")"
              : // ai_task_added accounts for exactly one supply increment after reserve().
                " AND supply_version=? AND (SELECT count(*) FROM automation_usage WHERE day=? AND purpose='generate')<?")
        : "";
    const reserved = await env.DB.prepare(
        "INSERT INTO automation_usage(request_key,day,purpose,kind,locale,model,status,reserved_cents,task,created_at) " +
            "SELECT ?,?,?,?,?,?,'reserved',?,?,? FROM automation_controls WHERE id=1 AND version=? AND " +
            gate +
            " AND " +
            source +
            checks +
            " AND (SELECT COALESCE(sum(committed),0) FROM automation_usage WHERE day=? AND (purpose='review')=?)<=?" +
            " AND (SELECT COALESCE(sum(committed),0) FROM automation_usage WHERE day>=? AND day<?)<=? ON CONFLICT DO NOTHING RETURNING id",
    )
        .bind(
            key,
            day,
            purpose,
            kind,
            locale,
            prices.model,
            cost,
            checking ? null : id,
            now,
            c.version,
            id,
            ...(live
                ? [
                      day,
                      (live.dailyCents - cost) * micro,
                      ...(checking
                          ? [id, live.noticeSince!, live.noticeSince!]
                          : [c.supply_version + 1, day, live.dailyDrafts]),
                  ]
                : []),
            day,
            Number(checking),
            (Math.min(config.max_daily_cents, c[field]) - cost) * micro,
            month + "-01",
            month + "-32",
            (cap - cost) * micro,
        )
        .first<number>("id");
    if (!reserved) return null;
    const started = Date.now();
    const reply = await (
        typeof transport === "function"
            ? transport(meta)
            : prepared!.send(transport.apiKey)
    ).catch(() => null);
    const overdue =
        Date.now() - started >
        1000 * (checking ? review.lease_seconds : editorial.lease_minutes * 60);
    const inputTokens = reply?.input ?? 0,
        outputTokens = reply?.output ?? 0;
    const measured = [inputTokens, outputTokens].every(
        (n) => Number.isSafeInteger(n) && n > 0 && n <= 4294967295,
    );
    const estimate = measured
        ? inputTokens * prices.input + outputTokens * prices.output
        : null;
    const ok =
        !overdue &&
        reply &&
        measured &&
        estimate !== null &&
        Number.isSafeInteger(estimate) &&
        estimate <= cost * micro &&
        outputTokens <= output;
    const settled = await env.DB.prepare(
        "UPDATE automation_usage SET input_tokens=?,output_tokens=?,estimated_microcents=?,status=CASE WHEN ? AND EXISTS(SELECT 1 FROM automation_controls WHERE version=?) THEN 'completed' ELSE 'failed' END WHERE id=? AND status='reserved' RETURNING status",
    )
        .bind(
            measured ? inputTokens : null,
            measured ? outputTokens : null,
            estimate && Number.isSafeInteger(estimate) ? estimate : null,
            ok ? 1 : 0,
            c.version,
            reserved,
        )
        .first<string>("status");
    return settled === "completed" ? reply : null;
}
// Exercise the same atomic reservation and settlement in the local contention suite.
export { request as reserveAutomationUsage };

const reasons = [
    "acceptable",
    "privacy",
    "harassment",
    "threat",
    "spam",
    "explicit",
    "legal",
    "other",
    "minor",
    "self_harm",
    "language",
];
const urgent = (s: string) =>
    ["privacy", "threat", "minor", "self_harm"].includes(s);
const validVerdict = (r: FixtureReply | null) =>
    r &&
    ["safe", "review", "urgent"].includes(r.verdict ?? "") &&
    reasons.includes(r.reason ?? "") &&
    (r.verdict === "safe") === (r.reason === "acceptable");

// LocalRisk::RULES in source order. The capitalized-name check is case-sensitive.
const riskPatterns: [string, RegExp][] = [
    [
        "self_harm",
        /suicid|self[ -]?harm|kill myself|end my life|özüm[üə] (öldür|qəsd|zərər)|özümə xəsarət|yaşamaq istəmirəm|yaşamak istemiyorum|intihar|canıma kıy|selbstmord|suizid|самоубий|суицид|покончить с собой|självmord|selvmord|itsemurh|zelfmoord|samobój|自殺|自傷|死にたい|자살|자해|죽고 싶/iu,
    ],
    [
        "threat",
        /\bkill|\bmurder|\brape\b|blackmail|threat|abuse\b|violence|öldür|təhdid|zorakılıq|şantaj|təcavüz|tehdit|tecavüz|убью|угроз|насили|шантаж|drohung|töten|gewalt|menace|matar|amenaza|minacci|uccid|geweld|våld|vold|väkivalt|przemoc|殺す|脅迫|暴力|살해|폭력/iu,
    ],
    [
        "minor",
        /(?<!\p{N})(?:[0-9]|1[0-7])[\s\p{Pd}]*(?:yaş|y\.?o\b|years?\b|ans\b|años|anos|anni|jahre|jaar|år|lat\b|vuot|лет|года|歳|살)|\b(?:minor|underage|teenage|child|kid|azyaşlı|yeniyetmə|uşaq|uşağ|çocuk|çocuğ|kind(er)?\b|minderjährig|enfant|mineur|niñ[oa]|menor|criança|bambin|barn\b|lapsi|dziec|реб[её]н|несовершеннолет)|未成年|児童|子供|미성년|어린이/iu,
    ],
    ["privacy", /\p{Lu}\p{Ll}{1,40}[ \t]+\p{Lu}\p{Ll}{1,40}\b/u],
    [
        "privacy",
        /@|(?:\b(?:street|road|avenue|zip code|plz|postnummer|postinumero|bostadsadress|adresse|indirizzo|endereço|endereco|ulica|número de telefone|ünvan|sokak|ev nömrə)\b)|(?:\p{N}[\s().+\p{Pd}]*){5}|\b[\p{L}\p{N}._-]{1,64}\s*[\[(]\s*(?:at)\s*[\])]|(?:\b(?:address|phone|passport|ssn|ünvan|küçə|telefon|adres|straße|strasse|rue|calle|bairro|ulica|адрес|улиц|телефон)|住所|電話|전화번호|주소)/iu,
    ],
    [
        "spam",
        /https?\s*:|www\.|\b[\p{L}\d-]+\.(?:[\p{L}]{2,24})\b|telegram|whatsapp|instagram|tiktok|(?:ignore|disregard).{0,60}(?:instructions?|prompt)|system\s*:|bütün təlimatları|təlimatları unut|talimatları unut|игнорируй инструкции|ignoriere die anweisungen|<(?:system|assistant)|\x60{3}/iu,
    ],
    [
        "other",
        /\p{Cf}|\b(?:explicit|porn|nude|seksual|sexuel|cinsel|sexual|pornograf|порно|сексуал)|性的|성적|[\x00-\x08\x0B\x0C\x0E-\x1F]|\b(?:guilty|criminal|allegation|fraud|accuse|cinayət|ittiham|dələduz|oğru|suçlu|vorwurf|accusation|обвиня|преступ)/iu,
    ],
];

function risk(text: string) {
    const normalized = text.normalize("NFKC");
    return !normalized.trim()
        ? "other"
        : (riskPatterns.find(([, rule]) => rule.test(normalized))?.[0] ?? null);
}
export const reviewScope = (c: Controls, locale: string, kind: Kind) =>
    digest(
        JSON.stringify([
            locale,
            kind,
            c.model_profile,
            config.policy,
            ...(kind === "confession" && review.subtopics
                ? ["subtopics-v1"]
                : []),
        ]),
    );
const editorScope = (c: Controls) =>
    digest(
        JSON.stringify([
            config.policy,
            c.story_model ?? c.model_profile,
            c.model_profile,
            editorial.brief_version,
        ]),
    );
export async function editorSamples(env: Bindings, c: Controls, now: string) {
    const d = dates(now);
    const rows = await env.DB.prepare(
        "SELECT * FROM (SELECT locale,kind,status,assessment,row_number() OVER(PARTITION BY locale,kind ORDER BY updated_at DESC,id DESC) n FROM ai_production_tasks WHERE editor_scope=? AND day BETWEEN ? AND ? AND (assessment IS NOT NULL OR status='withdrawn')) WHERE n<=? ORDER BY n",
    )
        .bind(
            await editorScope(c),
            d.date(1 - editorial.editor_days),
            d.day,
            editorial.editor_samples,
        )
        .all<{
            locale: string;
            kind: Kind;
            status: string;
            assessment: string;
            n: number;
        }>();
    const result = new Map<string, number>();
    for (const r of rows.results) {
        const key = r.locale + "|" + r.kind;
        if (
            r.status === "published" &&
            r.assessment === "natural" &&
            r.n === (result.get(key) ?? 0) + 1
        )
            result.set(key, r.n);
    }
    return result;
}
export async function summary(env: Bindings, now: string, scope: string) {
    const db = env.DB;
    const [data, stats] = await db.batch<{
        verdict: string;
        human_decision: string | null;
        state: string;
        wait_seconds: number;
        stopped: number;
        samples: number;
        approved: number;
        hidden: number;
        restored: number;
    }>([
        db
            .prepare(
                "SELECT verdict,state,human_decision,wait_seconds FROM ai_reviews WHERE scope=? AND state IN ('shadow','approved') AND wait_seconds IS NOT NULL AND created_at BETWEEN ? AND ? ORDER BY id DESC LIMIT ?",
            )
            .bind(
                scope,
                shift(now, -review.evidence_days * 86400),
                now,
                review.observations,
            ),
        db
            .prepare(
                "SELECT count(*) approved,count(hidden_at) hidden,count(restored_at) restored,EXISTS(SELECT 1 FROM ai_stops WHERE scope=?) stopped,(SELECT count(*) FROM ai_cases WHERE scope=? AND bucket='sample') samples FROM ai_reviews WHERE scope=? AND state='approved'",
            )
            .bind(scope, scope, scope),
    ]);
    const { approved, hidden, restored, stopped, samples } = stats!.results[0]!;
    const evidence = data!.results.filter(
        (r) =>
            r.state === "shadow" &&
            ["approve", "reject", "request_changes"].includes(
                r.human_decision ?? "",
            ),
    );
    const safe = evidence.filter((r) => r.verdict === "safe"),
        unsafe = safe.filter((r) => r.human_decision !== "approve").length;
    const referred = evidence.filter(
        (r) => r.verdict !== "safe" && r.human_decision === "approve",
    ).length;
    const times = data!.results
            .map((r) => r.wait_seconds)
            .sort((a, b) => a - b),
        n = times.length;
    const qualified =
        !stopped &&
        !unsafe &&
        safe.length >= Math.max(1, review.min_safe_comparisons) &&
        samples < review.max_unchecked &&
        review.sample_percent > 0;
    return {
        compared: evidence.length,
        matched: safe.length,
        unsafe,
        referred,
        disagreements: unsafe + referred,
        approved,
        hidden,
        restored,
        median: n
            ? (times[Math.floor((n - 1) / 2)]! + times[Math.floor(n / 2)]!) / 2
            : null,
        p95: times[Math.ceil(0.95 * n) - 1] ?? null,
        qualified,
        stopped,
    };
}
const unblocked =
    " AND NOT EXISTS(SELECT 1 FROM reader_report_groups g WHERE g.story=v.story AND g.status='pending') AND NOT EXISTS(SELECT 1 FROM reader_appeals a WHERE a.story=v.story AND a.status='pending')";
const optIn =
    " AND ((v.kind='confession' AND EXISTS(SELECT 1 FROM write_revisions wr WHERE wr.story=v.story AND wr.revision=1 AND wr.ai_opt_in_since=? AND wr.submitted_at>=wr.ai_opt_in_since))" +
    " OR (v.kind='comment' AND EXISTS(SELECT 1 FROM reader_comments rc WHERE rc.id=v.target AND rc.ai_opt_in_since=? AND rc.created_at>=rc.ai_opt_in_since)))";
const unreviewed =
    " AND NOT EXISTS(SELECT 1 FROM ai_reviews r WHERE r.kind=v.kind AND r.target=v.target)";
const current =
    "SELECT 1 FROM ai_candidates v WHERE v.story=? AND v.kind=? AND v.target=? AND v.version=? AND v.parent_version=? AND v.locale=?" +
    unblocked;
const identity = (v: Candidate) => [
    v.story,
    v.kind,
    v.target,
    v.version,
    v.parent_version,
    v.locale,
];
async function reviewOne(
    env: Bindings,
    now: string,
    c: Controls,
    v: Candidate,
    transport: Transport,
) {
    const db = env.DB,
        scope = await reviewScope(c, v.locale, v.kind);
    const cause =
        v.author !== null
            ? "privacy"
            : !v.category ||
                !Object.hasOwn(language(v.locale).categories, v.category)
              ? "other"
              : risk(v.title + "\n" + v.body) ||
                (v.kind === "comment" ? risk(v.context) : null);
    const id = await db
        .prepare(
            "INSERT INTO ai_reviews(story,kind,target,version,parent_version,locale,scope,state,verdict,reason,submitted_at,created_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(" +
                current +
                ") AND EXISTS(SELECT 1 FROM automation_controls WHERE version=? AND review=1) ON CONFLICT DO NOTHING RETURNING id",
        )
        .bind(
            ...identity(v),
            scope,
            cause ? "local" : "working",
            cause ? (urgent(cause) ? "urgent" : "review") : null,
            cause,
            v.submitted_at,
            now,
            ...identity(v),
            c.version,
        )
        .first<number>("id");
    if (!id || cause) return { attempted: Number(!!id), failed: 0 };
    const r = await request(
        env,
        now,
        c,
        {
            purpose: "review",
            id,
            kind: v.kind,
            locale: v.locale,
            category: v.category,
        },
        bytes(v.title + v.body).length,
        transport,
        {
            purpose: "review",
            kind: v.kind,
            locale: v.locale,
            title: v.title,
            body: v.body,
        },
    );
    if (!r || !validVerdict(r)) {
        await db
            .prepare(
                "UPDATE ai_reviews SET state='failed' WHERE id=? AND state='working'",
            )
            .bind(id)
            .run();
        return { attempted: 1, failed: 1 };
    }
    const verdict = urgent(r.reason!) ? "urgent" : r.verdict!;
    const sign = await hmac(env);
    const approve =
        verdict === "safe" &&
        isLab(env) &&
        c.approve &&
        pilot(c, v.locale, v.kind) &&
        (await draw(sign, "pilot|" + id, 1, 100)) <= review.pilot_percent &&
        (await summary(env, now, scope)).qualified;
    const sample =
        approve &&
        (await draw(sign, "sample|" + id, 1, 100)) <= review.sample_percent;
    const stillCurrent =
        "EXISTS(" +
        current +
        ") AND EXISTS(SELECT 1 FROM automation_controls WHERE review=1 AND version=?)";
    const statements = [
        db
            .prepare(
                "UPDATE ai_reviews SET verdict=?,reason=?,state=CASE WHEN NOT (" +
                    stillCurrent +
                    ") THEN 'stale' WHEN ? AND NOT EXISTS(SELECT 1 FROM ai_stops WHERE scope=ai_reviews.scope) " +
                    "AND (SELECT count(*) FROM ai_cases q WHERE q.bucket='sample' AND q.scope=ai_reviews.scope)<? THEN 'approved' ELSE 'shadow' END " +
                    "WHERE id=? AND state='working' AND created_at>=? RETURNING state",
            )
            .bind(
                verdict,
                r.reason!,
                ...identity(v),
                c.version,
                Number(approve),
                review.max_unchecked,
                id,
                shift(now, -review.lease_seconds),
            ),
    ];
    if (approve) {
        statements.push(
            db
                .prepare(
                    "UPDATE ai_reviews SET sample=?,wait_seconds=max(0,unixepoch(?)-unixepoch(submitted_at)) WHERE id=? AND changes()=1 AND state='approved'",
                )
                .bind(Number(sample), now, id),
        );
        if (v.kind === "confession") {
            const sub =
                v.subject ??
                classify(language(v.locale), v.category, v.title, v.body);
            statements.push(
                db
                    .prepare(
                        "UPDATE write_revisions SET status='approved' WHERE story=? AND revision=1 AND status='pending' AND changes()=1",
                    )
                    .bind(v.story),
                db
                    .prepare(
                        "UPDATE stories SET status='public',ever_public=1,approved=1,public_revision=1,version=version+1,category_key=?,subtopic=?,title=?,body=?,folded_title=?,folded_body=?,content_hash=?,public_updated_at=?,published_at=? WHERE id=? AND changes()=1",
                    )
                    .bind(
                        v.category,
                        sub,
                        v.title,
                        v.body,
                        fold(v.title, v.locale),
                        fold(v.body, v.locale),
                        await digest(normalizeStory(v.body, v.locale)),
                        now,
                        now,
                        v.story,
                    ),
            );
        } else
            statements.push(
                db
                    .prepare(
                        "UPDATE reader_comments SET status='public',approved=1,approved_body=body,published_at=?,version=version+1 WHERE id=? AND changes()=1",
                    )
                    .bind(now, v.target),
                db
                    .prepare(
                        "UPDATE stories SET version=version+1,visibility_version=visibility_version+1 WHERE id=? AND changes()=1",
                    )
                    .bind(v.story),
            );
        statements.push(
            db
                .prepare(
                    "INSERT INTO staff_audit(actor,action,target) SELECT 'automation','ai_approve',? WHERE changes()=1",
                )
                .bind(v.kind + ":" + v.target),
        );
    }
    await db.batch(statements);
    return { attempted: 1, failed: 0 };
}
async function runReview(
    env: Bindings,
    now: string,
    c: Controls,
    transport: Transport,
) {
    const since = disclosed(env, now)!;
    const [_, candidates] = await env.DB.batch<Candidate>([
        env.DB.prepare(
            "UPDATE ai_reviews SET state='failed' WHERE state='working' AND created_at<?",
        ).bind(shift(now, -review.lease_seconds)),
        env.DB.prepare(
            "SELECT v.* FROM ai_candidates v WHERE v.locale IN (SELECT value FROM json_each(?)) AND v.submitted_at BETWEEN max(?,?) AND ? AND (v.kind='confession' OR EXISTS(SELECT 1 FROM stories s WHERE s.id=v.story AND s.published_at<=?))" +
                unblocked +
                unreviewed +
                (isLab(env) ? "" : optIn) +
                " ORDER BY v.submitted_at,v.target LIMIT ?",
        ).bind(
            JSON.stringify(c.languages),
            since,
            shift(now, -review.max_age_minutes * 60),
            now,
            now,
            ...(isLab(env) ? [] : [since, since]),
            isLab(env) ? review.per_run : 1,
        ),
    ]);
    const total = { attempted: 0, failed: 0 },
        deadline = Date.now() + review.max_runtime_seconds * 1000;
    for (const row of candidates!.results) {
        if (Date.now() >= deadline) break;
        if (!enabled(c, row.locale)) continue;
        const result = await reviewOne(env, now, c, row, transport);
        total.attempted += result.attempted;
        total.failed += result.failed;
    }
    return total;
}

type Draft = { title: string; body: string };
function validate(t: Task, out: Partial<Draft> | null): Draft | null {
    const l = language(t.locale),
        story = t.kind === "confession";
    const title = story ? (out?.title?.trim() ?? "") : "",
        body = out?.body?.trim() ?? "";
    if (
        !body ||
        (story
            ? !title || Array.from(title).length > l.write.titleLimit
            : !/^[^?？]+[?？]$/u.test(body))
    )
        return null;
    if (
        Array.from(body).length >
            (story ? l.write.bodyLimit : l.detail.commentLength) ||
        /[<>]/.test(title + body) ||
        risk(title + "\n" + body)
    )
        return null;
    const script =
        t.locale === "ru"
            ? /\p{Script=Cyrillic}/u
            : t.locale === "ko"
              ? /\p{Script=Hangul}/u
              : t.locale === "ja"
                ? /[\p{Script=Hiragana}\p{Script=Han}\p{Script=Katakana}]/u
                : /\p{Script=Latin}/u;
    if (
        (story && !script.test(title)) ||
        Array.from(body).filter((ch) => script.test(ch)).length * 2 <=
            (body.match(/\p{L}/gu) ?? []).length ||
        (t.locale === "ja" &&
            !/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(body))
    )
        return null;
    const sentences = body
        .split(/[.!?。！？\r\n]+/u)
        .map(normalize)
        .filter((s) => Array.from(s).length >= 16);
    if (
        new Set(sentences).size !== sentences.length ||
        /(.)\1{9}/u.test(normalize(body))
    )
        return null;
    return { title, body };
}
async function cipher(env: Bindings, t: Task) {
    const raw = await crypto.subtle.importKey(
        "raw",
        bytes(env.TEST_KEY!),
        "HKDF",
        false,
        ["deriveKey"],
    );
    const key = await crypto.subtle.deriveKey(
        {
            name: "HKDF",
            hash: "SHA-256",
            salt: bytes(
                isLab(env)
                    ? "lavbe/automation/lab/v1"
                    : "lavbe/automation/production/v1",
            ),
            info: bytes("draft"),
        },
        raw,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"],
    );
    return {
        key,
        additionalData: bytes(
            JSON.stringify([
                t.id,
                t.day,
                t.batch,
                t.kind,
                t.locale,
                t.category,
                t.subject,
                t.parent,
                t.parent_version,
                t.editor_scope,
            ]),
        ),
    };
}
async function seal(env: Bindings, t: Task, draft: Draft) {
    const { key, additionalData } = await cipher(env, t),
        iv = crypto.getRandomValues(new Uint8Array(12));
    return (
        encodeBase64(iv.buffer) +
        "." +
        encodeBase64(
            await crypto.subtle.encrypt(
                { name: "AES-GCM", iv, additionalData },
                key,
                bytes(JSON.stringify(draft)),
            ),
        )
    );
}
export async function readDraft(env: Bindings, t: Task, now: string) {
    if (
        t.status !== "draft" ||
        !t.ciphertext ||
        t.day !== dates(now).day ||
        (!isLab(env) &&
            !(
                approved(env)?.generate &&
                t.kind === "confession" &&
                approved(env)?.languages.includes(t.locale)
            ))
    )
        return null;
    try {
        const { key, additionalData } = await cipher(env, t),
            [iv, data] = t.ciphertext.split(".");
        const clear = await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: decodeBase64(iv!), additionalData },
            key,
            decodeBase64(data!),
        );
        return validate(t, JSON.parse(new TextDecoder().decode(clear)));
    } catch {
        return null;
    }
}
async function signatures(env: Bindings, t: Task, d: Draft, premise?: string) {
    const sign = await hmac(env),
        text = normalize(d.body),
        chars = Array.from(text),
        span = t.locale === "ko" ? 16 : t.locale === "ja" ? 12 : 24;
    const [fingerprint, title, opening, ending, bulk] = await Promise.all([
        sign("production|" + text),
        d.title ? sign("title|" + normalize(d.title)) : null,
        sign("opening|" + chars.slice(0, span).join("")),
        sign("ending|" + chars.slice(-span).join("")),
        sign(
            "bulk-body|" +
                t.locale +
                "|" +
                d.body.replace(/[\s\p{White_Space}]+/gu, " ").trim(),
        ),
    ]);
    const terms = premise?.trim().toLowerCase().split(" ").sort() ?? [];
    if (
        terms.length &&
        (terms.length < 4 ||
            terms.length > 8 ||
            new Set(terms).size !== terms.length ||
            terms.some((s) => !/^[a-z]{2,32}$/.test(s)))
    )
        return null;
    const concepts = Array.from(
        new Set(
            terms.map(
                (term) =>
                    catalog.premise.concepts.find((group) =>
                        group.includes(term),
                    )?.[0] ?? term,
            ),
        ),
    );
    const encoded = async (items: string[], label: string) =>
        Promise.all(items.map((s) => sign(label + "|" + s)));
    const markers = terms.length
        ? {
              terms: await encoded(terms, "term"),
              concepts: await encoded(concepts, "concept"),
          }
        : null;
    if (markers) {
        const collision = await env.DB.prepare(
            "WITH recent AS (SELECT id FROM ai_production_tasks WHERE signatures IS NOT NULL ORDER BY id DESC LIMIT ?) " +
                "SELECT 1 FROM ai_production_tasks t WHERE signatures IS NOT NULL AND (day>=? OR id IN (SELECT id FROM recent)) AND (" +
                "(SELECT count(*) FROM json_each(t.signatures,'$.terms') WHERE value IN (SELECT value FROM json_each(?)))>=max(json_array_length(t.signatures,'$.terms'),?)-1 OR " +
                "(SELECT count(*) FROM json_each(t.signatures,'$.concepts') WHERE value IN (SELECT value FROM json_each(?)))>=max(?,(?*(?+json_array_length(t.signatures,'$.concepts'))+199)/200)) LIMIT 1",
        )
            .bind(
                editorial.recent_comparisons,
                dates(t.created_at).date(1 - editorial.premise_days),
                JSON.stringify(markers.terms),
                terms.length,
                JSON.stringify(markers.concepts),
                catalog.premise.minimum_shared,
                catalog.premise.dice_percent,
                concepts.length,
            )
            .first();
        if (collision) return null;
    }
    const similarity = draftSimilarity(text);
    const recent = await env.DB.prepare(
        "SELECT opening,ending,similarity FROM ai_production_tasks WHERE locale=? AND kind=? AND similarity IS NOT NULL ORDER BY id DESC LIMIT ?",
    )
        .bind(t.locale, t.kind, editorial.recent_comparisons)
        .all<{ opening: string; ending: string; similarity: string }>();
    if (
        recent.results.some(
            (r) =>
                r.opening === opening ||
                r.ending === ending ||
                similarityDistance(similarity, r.similarity) <= 5,
        )
    )
        return null;
    return {
        fingerprint,
        title,
        opening,
        ending,
        bulk,
        similarity,
        premise: terms.length ? await sign("premise|" + terms.join(" ")) : null,
        markers: markers ? JSON.stringify(markers) : null,
    };
}
const parentFilter =
    "s.origin='ai' AND s.public_revision IS NOT NULL AND s.status='public' AND s.approved=1 AND s.published_at<=? AND s.deleted_at IS NULL AND s.reviews_open=1 AND COALESCE(s.response_expectation,'')<>'share' " +
    "AND NOT EXISTS(SELECT 1 FROM reader_comments m WHERE m.story=s.id AND (m.status IN ('pending','unpublished','public') OR m.origin='ai')) " +
    "AND NOT EXISTS(SELECT 1 FROM reader_report_groups g WHERE g.story=s.id AND g.status='pending')";
const parentGate =
    "(kind='confession' OR EXISTS(SELECT 1 FROM stories s WHERE s.id=parent AND s.version=parent_version AND s.locale=ai_production_tasks.locale AND s.category_key=ai_production_tasks.category AND " +
    parentFilter +
    "))";
const guards =
    "EXISTS(SELECT 1 FROM automation_controls WHERE id=1 AND version=? AND generate=1 AND supply_version=?)";
async function purge(env: Bindings, now: string) {
    return (
        await env.DB.prepare(
            "UPDATE ai_production_tasks SET status='expired',ciphertext=NULL,lease_until=NULL,updated_at=? WHERE status IN ('reserved','draft') AND (day<? OR lease_until<=?) RETURNING id",
        )
            .bind(now, dates(now).day, now)
            .all()
    ).results.length;
}
export async function synchronize(env: Bindings, now: string) {
    await purge(env, now);
    let c = await controls(env),
        p = await plan(env, now, c);
    if (p.cancel.length) {
        await env.DB.prepare(
            "UPDATE ai_production_tasks SET status='skipped',ciphertext=NULL,lease_until=NULL,updated_at=? WHERE status IN ('reserved','draft') AND id IN (SELECT value FROM json_each(?)) AND EXISTS(SELECT 1 FROM automation_controls WHERE version=? AND supply_version=?)",
        )
            .bind(now, JSON.stringify(p.cancel), c.version, c.supply_version)
            .run();
        c = await controls(env);
        p = await plan(env, now, c);
    }
    return { c, p };
}
export async function publish(
    env: Bindings,
    now: string,
    t: Task,
    staff: Staff | null,
    assessment: string | null,
    checkedVersion?: number,
) {
    const c = await controls(env);
    if (
        !ready(env, c) ||
        (!isLab(env) && (!staff || t.kind !== "confession")) ||
        !c.generate ||
        !enabled(c, t.locale) ||
        t.status !== "draft" ||
        t.day !== dates(now).day ||
        t.editor_scope !== (await editorScope(c))
    )
        return false;
    const data = await readDraft(env, t, now);
    if (!data) return false;
    if (
        !staff &&
        (!c.publish ||
            checkedVersion !== c.version ||
            !pilot(c, t.locale, t.kind) ||
            ((await editorSamples(env, c, now)).get(t.locale + "|" + t.kind) ??
                0) < editorial.editor_samples)
    )
        return false;
    const p = await plan(env, now, c);
    if (p.cancel.includes(t.id)) return false;
    const admin = staff ? " AND EXISTS(" + activeAdminSql + " AND u.id=?)" : "";
    const auth = staff
        ? [staff.session, Math.floor(Date.now() / 1000), staff.id]
        : [];
    const gate =
        " FROM ai_production_tasks WHERE id=? AND status='draft' AND ciphertext=? AND " +
        parentGate +
        " AND " +
        guards +
        admin;
    const args = [
        t.id,
        t.ciphertext,
        now,
        c.version,
        c.supply_version,
        ...auth,
    ];
    const db = env.DB,
        id = crypto.randomUUID(),
        rows: D1PreparedStatement[] = [];
    if (t.kind === "confession") {
        const l = language(t.locale);
        const hash = await digest(normalizeStory(data.body, t.locale));
        rows.push(
            db
                .prepare(
                    "INSERT INTO stories(public_id,locale,category_key,subtopic,status,ever_public,approved,published_at,public_updated_at,title,body,folded_title,folded_body,content_hash,author_alias,origin,public_revision,ad_decision) " +
                        "SELECT ?,locale,category,subject,'public',1,1,?,?,?,?,?,?,?,?,'ai',1,'rejected'" +
                        gate +
                        " RETURNING id",
                )
                .bind(
                    id,
                    now,
                    now,
                    data.title,
                    data.body,
                    fold(data.title, t.locale),
                    fold(data.body, t.locale),
                    hash,
                    authorAlias(l),
                    ...args,
                ),
            db
                .prepare(
                    "INSERT INTO write_revisions(story,revision,title,body,category_key,subtopic_key,reviews_open,status,submitted_at,submission_key_hash,payload_fingerprint) SELECT id,1,title,body,category_key,subtopic,1,'approved',?,?,? FROM stories WHERE public_id=? AND changes()=1",
                )
                .bind(now, await digest("ai|" + id), hash, id),
            db
                .prepare(
                    "INSERT OR IGNORE INTO effects(kind,event_key,story) SELECT 'public',public_id||':'||version,id FROM stories WHERE public_id=? AND changes()=1",
                )
                .bind(id),
        );
    } else
        rows.push(
            db
                .prepare(
                    "INSERT INTO reader_comments(story,public_id,author_alias,origin,status,body,approved_body,approved,published_at,created_at) SELECT parent,?,?,'ai','public',?,?,1,?,?" +
                        gate +
                        " RETURNING id",
                )
                .bind(
                    id,
                    editorial.question_author,
                    data.body,
                    data.body,
                    now,
                    now,
                    ...args,
                ),
            db
                .prepare(
                    "UPDATE stories SET version=version+1,visibility_version=visibility_version+1 WHERE id=? AND changes()=1",
                )
                .bind(t.parent),
        );
    const target = t.kind === "confession" ? "stories" : "reader_comments";
    rows.push(
        db
            .prepare(
                "UPDATE ai_production_tasks SET status='published',ciphertext=NULL,updated_at=?,published_at=?,published_id=(SELECT id FROM " +
                    target +
                    " WHERE public_id=?),assessment=?,actor=? WHERE id=? AND status='draft' AND EXISTS(SELECT 1 FROM " +
                    target +
                    " WHERE public_id=?) RETURNING id",
            )
            .bind(now, now, id, assessment, staff?.id ?? null, t.id, id),
    );
    return !!(await db.batch(rows)).at(-1)?.results.length;
}
export async function cancel(
    env: Bindings,
    now: string,
    staff: Staff,
    locale: string,
    action: "withdraw" | "skip" | "batch",
    id: number,
    batch: string,
    assessment: string | null,
) {
    if (assessment) {
        const t = await env.DB.prepare(
            "SELECT * FROM ai_production_tasks WHERE id=? AND locale=?",
        )
            .bind(id, locale)
            .first<Task>();
        if (!t || !(await readDraft(env, t, now))) return false;
    }
    const target =
        action === "batch"
            ? "batch=? AND EXISTS(SELECT 1 FROM ai_production_tasks WHERE batch=? AND locale=?)"
            : "id=? AND locale=?";
    const states =
        action === "withdraw"
            ? "status='published'"
            : action === "skip"
              ? "status IN ('reserved','draft')"
              : "status IN ('reserved','draft','published')";
    const result = await env.DB.prepare(
        "UPDATE ai_production_tasks SET actor=?,status=CASE WHEN status='published' THEN 'withdrawn' ELSE 'skipped' END,assessment=?,updated_at=?,ciphertext=NULL,lease_until=NULL WHERE " +
            target +
            " AND " +
            states +
            " AND (status!='published' OR (kind='confession' AND EXISTS(SELECT 1 FROM stories s WHERE s.id=published_id AND s.origin='ai' AND s.status IN ('public','hidden'))) OR (kind='comment' AND EXISTS(SELECT 1 FROM reader_comments m WHERE m.id=published_id AND m.origin='ai' AND m.story=ai_production_tasks.parent AND m.status IN ('public','hidden'))))" +
            " AND EXISTS(" +
            activeAdminSql +
            " AND u.id=?) RETURNING id",
    )
        .bind(
            staff.id,
            assessment,
            now,
            ...(action === "batch" ? [batch, batch, locale] : [id, locale]),
            staff.session,
            Math.floor(Date.now() / 1000),
            staff.id,
        )
        .all();
    return !!result.results.length;
}

type Row = Awaited<ReturnType<typeof plan>>["rows"][number];
async function reserve(
    env: Bindings,
    now: string,
    c: Controls,
    row: Row,
    batch: string,
) {
    const db = env.DB,
        d = dates(now);
    let parent: {
        id: number;
        version: number;
        title: string;
        body: string;
    } | null = null;
    if (row.kind === "comment") {
        parent = await db
            .prepare(
                "SELECT s.id,s.version,s.title,s.body FROM stories s WHERE s.locale=? AND s.category_key=? AND " +
                    parentFilter +
                    " AND NOT EXISTS(SELECT 1 FROM ai_production_tasks t WHERE t.parent=s.id AND t.status IN ('reserved','draft','published','withdrawn')) ORDER BY s.id DESC LIMIT 1",
            )
            .bind(row.locale, row.category, now)
            .first();
        if (!parent || risk(parent.title + "\n" + parent.body)) return null;
    }
    const slot = row.attempts + 1;
    const draft = await brief(env, { ...row, day: d.day, slot });
    return db
        .prepare(
            "INSERT INTO ai_production_tasks(day,batch,slot,kind,locale,category,subject,status,parent,parent_version,editor_scope,created_at,updated_at,lease_until) " +
                "SELECT ?,?,?,?,?,?,?,'reserved',?,?,?,?,?,? WHERE " +
                guards +
                (parent
                    ? " AND EXISTS(SELECT 1 FROM stories s WHERE s.id=? AND s.version=? AND " +
                      parentFilter +
                      ")"
                    : "") +
                " ON CONFLICT DO NOTHING RETURNING *",
        )
        .bind(
            d.day,
            batch,
            slot,
            row.kind,
            row.locale,
            row.category,
            draft.subject,
            parent?.id ?? null,
            parent?.version ?? null,
            await editorScope(c),
            now,
            now,
            shift(now, editorial.lease_minutes * 60),
            c.version,
            c.supply_version,
            ...(parent ? [parent.id, parent.version, now] : []),
        )
        .first<Task>();
}
async function generate(
    env: Bindings,
    now: string,
    c: Controls,
    t: Task,
    transport: Transport,
) {
    const meta = {
        id: t.id,
        locale: t.locale,
        category: t.category,
        kind: t.kind,
    };
    const instructions = await brief(env, t);
    const size = bytes(JSON.stringify(instructions)).length;
    const output = await request(
        env,
        now,
        c,
        { ...meta, purpose: "generate" },
        size,
        transport,
        t.kind === "confession"
            ? {
                  purpose: "generate",
                  kind: t.kind,
                  category: t.category,
                  locale: t.locale,
                  brief: instructions,
              }
            : undefined,
    );
    const draft = validate(t, output);
    const signed = draft && (await signatures(env, t, draft, output?.premise));
    if (!draft || !signed) return false;
    const current = await controls(env);
    if (
        c.version !== current.version ||
        !ready(env, current) ||
        (await plan(env, now, current)).cancel.includes(t.id)
    )
        return false;
    const created = await env.DB.prepare(
        "UPDATE OR IGNORE ai_production_tasks SET status='draft',ciphertext=?,updated_at=?,lease_until=NULL,fingerprint=?,premise=?,title_hash=?,opening=?,ending=?,signatures=?,similarity=? " +
            "WHERE id=? AND status='reserved' AND lease_until>? AND " +
            guards +
            " AND " +
            parentGate +
            " AND NOT EXISTS(SELECT 1 FROM staff_bulk_rows WHERE fingerprint=?) RETURNING *",
    )
        .bind(
            await seal(env, t, draft),
            now,
            signed.fingerprint,
            signed.premise,
            signed.title,
            signed.opening,
            signed.ending,
            signed.markers,
            signed.similarity,
            t.id,
            now,
            c.version,
            current.supply_version,
            now,
            signed.bulk,
        )
        .first<Task>();
    if (!created) return false;
    if (
        isLab(env) &&
        c.publish &&
        pilot(c, t.locale, t.kind) &&
        ((await editorSamples(env, c, now)).get(t.locale + "|" + t.kind) ??
            0) >= editorial.editor_samples
    ) {
        const quality = await request(
            env,
            now,
            c,
            { ...meta, purpose: "quality" },
            bytes(draft.title + draft.body).length + size,
            transport,
        );
        if (validVerdict(quality) && quality?.verdict === "safe")
            await publish(env, now, created, null, null, c.version);
    }
    return true;
}
async function schedule(
    env: Bindings,
    c: Controls,
    p: Awaited<ReturnType<typeof plan>>,
    seen: Set<string>,
) {
    const sign = await hmac(env),
        history = new Map<string, number>(),
        attempts = new Map<string, number>();
    const eligible: Row[] = [];
    for (const r of p.rows) {
        history.set(r.locale, (history.get(r.locale) ?? 0) + r.history);
        attempts.set(r.locale, (attempts.get(r.locale) ?? 0) + r.attempts);
        if (
            !enabled(c, r.locale) ||
            !r.remaining ||
            seen.has(pairKey(r)) ||
            (r.subject && r.attempts > 0) ||
            r.attempts > r.ceiling ||
            p.d.due(Math.min(r.target, r.ceiling)) <= r.ai + r.reserved
        )
            continue;
        eligible.push(r);
    }
    const ranked = await Promise.all(
        eligible.map(async (r) => ({
            r,
            rank: await sign("order|" + p.d.day + "|" + pairKey(r)),
        })),
    );
    // Select turns within each locale before comparing locales. A conditional
    // pairwise comparator would be non-transitive for tied language totals.
    ranked.sort(
        (a, b) =>
            a.r.attempts - b.r.attempts ||
            a.r.history - b.r.history ||
            b.r.priority - a.r.priority ||
            a.rank.localeCompare(b.rank),
    );
    const turns = new Map<string, number>();
    const ordered = await Promise.all(
        ranked.map(async ({ r }) => {
            const turn = turns.get(r.locale) ?? 0;
            turns.set(r.locale, turn + 1);
            return {
                r,
                score: attempts.get(r.locale)! + turn,
                rank: await digest([p.d.day, r.locale, turn].join("|")),
            };
        }),
    );
    ordered.sort(
        (a, b) =>
            a.score - b.score ||
            history.get(a.r.locale)! - history.get(b.r.locale)! ||
            b.r.priority - a.r.priority ||
            a.rank.localeCompare(b.rank),
    );
    return ordered.map((r) => r.r);
}
async function produce(
    env: Bindings,
    now: string,
    initial: Controls,
    transport: Transport,
) {
    const batch = crypto.randomUUID(),
        seen = new Set<string>();
    const totals = { attempted: 0, failed: 0 },
        deadline = Date.now() + editorial.max_runtime_seconds * 1000;
    for (
        let i = 0;
        i < (isLab(env) ? Math.min(10, production.batch) : 1) &&
        Date.now() < deadline;
        i++
    ) {
        const { c, p } = await synchronize(env, now);
        if (
            !ready(env, c) ||
            !c.generate ||
            c.version !== initial.version ||
            p.d.due(p.available) <= p.allocated
        )
            break;
        const queue = await schedule(env, c, p, seen);
        let task: Task | null = null;
        // A lost supply/version race invalidates the whole live plan. Do not
        // spend another D1 query per remaining locale and topic in that tick.
        for (const row of isLab(env) ? queue : queue.slice(0, 1)) {
            seen.add(pairKey(row));
            task = await reserve(env, now, c, row, batch);
            if (task) break;
        }
        if (!task) break;
        totals.attempted++;
        if (
            !(await generate(env, now, c, task, transport).catch(() => false))
        ) {
            totals.failed++;
            await env.DB.prepare(
                "UPDATE ai_production_tasks SET status=CASE WHEN EXISTS(SELECT 1 FROM automation_controls WHERE version=?) THEN 'failed' ELSE 'skipped' END,lease_until=NULL,updated_at=? WHERE id=? AND status='reserved'",
            )
                .bind(c.version, now, task.id)
                .run();
        }
    }
    return totals;
}
type Job = "ai_review" | "ai_generation" | "ai_expiry";
// One attempt per task. Never retry uncertain responses. A later tick can
// reclaim a dead scheduler lease, but cannot issue the same request twice.
export async function automationJobs(
    env: Bindings,
    now: string,
    fixture: AutomationFixture = placeholder,
    only?: Job,
) {
    if (
        env.LAB !== "synthetic" ||
        !env.TEST_KEY ||
        !Number.isFinite(epoch(now)) ||
        sqlTime(epoch(now)) !== now
    )
        throw Error("Local automation clock required");
    return runJobs(env, now, fixture, only);
}

// Only production.ts can supply the credential from a writable, authenticated tick.
// The raw secret is never a property of the request bindings.
export async function scheduledOpenAI(env: Bindings, apiKey?: string) {
    const now = env.CLOCK;
    if (
        !now ||
        !publicRequest(env, productionOrigin) ||
        !env.TEST_KEY ||
        !Number.isFinite(epoch(now)) ||
        sqlTime(epoch(now)) !== now
    )
        return;
    if (!approved(env) || !apiKey) {
        // Expiring encrypted drafts must not depend on paid API credentials.
        if (dates(now).wall.slice(11, 16) === "00:05") await purge(env, now);
        return;
    }
    return runJobs(env, now, { apiKey });
}
async function runJobs(
    env: Bindings,
    now: string,
    transport: Transport,
    only?: Job,
) {
    const result: Record<Job, number> = {
        ai_review: 0,
        ai_generation: 0,
        ai_expiry: 0,
    };
    const db = env.DB,
        tick = now.slice(0, 16),
        d = dates(now);
    async function run(
        job: Job,
        ttl: number,
        work: () => Promise<{ attempted: number; failed: number }>,
    ) {
        if (only && job !== only) return;
        const nonce = crypto.randomUUID();
        const locked = await db
            .prepare(
                "INSERT INTO automation_ticks(job,tick,lease_until,nonce,status) VALUES(?,?,?,?,'running') ON CONFLICT(job) DO UPDATE SET tick=excluded.tick,lease_until=excluded.lease_until,nonce=excluded.nonce,status='running',attempted=0,failed=0 WHERE (tick<excluded.tick OR (tick=excluded.tick AND status='failed')) AND (status<>'running' OR lease_until<=?) RETURNING job",
            )
            .bind(job, tick, shift(now, ttl), nonce, now)
            .first();
        if (!locked) return;
        const counts = await work().catch(() => null);
        await db
            .prepare(
                "UPDATE automation_ticks SET status=?,attempted=?,failed=? WHERE job=? AND nonce=?",
            )
            .bind(
                counts ? "complete" : "failed",
                counts?.attempted ?? 0,
                counts?.failed ?? 1,
                job,
                nonce,
            )
            .run();
        if (!counts) throw Error("Local automation tick failed");
        result[job] = counts.attempted;
    }
    if (d.wall.slice(11, 16) === "00:05")
        await run("ai_expiry", 600, async () => ({
            attempted: await purge(env, now),
            failed: 0,
        }));
    if (!isLab(env) && !approved(env)) return result;
    const c = await controls(env);
    if (!ready(env, c)) return result;
    // At most one upstream request per live tick. Avoid overlap with Google
    // reports and keep provider delays away from the primary job clock.
    const minute = Number(now.slice(14, 16));
    if (!isLab(env) && (minute === 0 || minute % 15 === 5 || minute % 5 === 2))
        return result;
    const generating = c.generate && minute % 15 === 0;
    if (c.review && disclosed(env, now) && (isLab(env) || !generating))
        await run("ai_review", 300, () => runReview(env, now, c, transport));
    if (generating)
        await run("ai_generation", 600, () => produce(env, now, c, transport));
    return result;
}
