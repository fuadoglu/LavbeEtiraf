import { enabledRuntime } from "./data";
import { feedReviewSql } from "./ads-check";
import { Hono } from "hono";
import { getContext } from "hono/context-storage";
import { getCookie, deleteCookie, setCookie } from "hono/cookie";
import catalog from "../.generated/catalog.json";
import { lang, languages, type Language } from "./data";
import { safeId, type ReaderApp, type ReaderContext } from "./grants";
import { Icon } from "./feed";
import { Pagination } from "./search-page";
import { csrfToken, recoveryHash } from "./session";
import {
    activeAdminSql,
    activeStaffSql,
    currentStaff,
    type Staff,
} from "./staff-auth";
import { audit } from "./staff-effects";
import { StaffPage } from "./staff-shell";
import { requestKey, validKey } from "./support";

export const staffQueue = new Hono<ReaderApp>();
const root = "/:locale/moderation";
const home = (l: Language) => "/" + l.segment + "/moderation";
const policy = catalog.staff;
const epoch = () => Math.floor(Date.now() / 1000);
const numeric = (s: string) => /^[1-9]\d{0,18}$/.test(s);
const validPage = (s: string) =>
    numeric(s) && Number.isSafeInteger(Number(s) * policy.pageSize);
const stateNames = (l: Language) => ({
    review: l.moderation.state_review,
    public: l.moderation.state_public,
    hidden: l.moderation.state_hidden,
    withdrawn: l.moderation.state_withdrawn,
    closed: l.moderation.state_closed,
    ads: l.moderation.ads_review_required,
});
type State = keyof ReturnType<typeof stateNames>;
type Filters = Record<string, string>;
function clean(l: Language, input: Filters) {
    const result: Filters = {};
    for (const [key, value] of Object.entries(input)) {
        if (value === "") continue;
        const good =
            key === "state"
                ? Object.hasOwn(stateNames(l), value)
                : key === "language"
                  ? languages.some((item) => item.code === value)
                  : key === "topic"
                    ? Object.hasOwn(l.categories, value)
                    : key === "assignment"
                      ? ["all", "mine", "unassigned"].includes(value) ||
                        (value.startsWith("staff-") &&
                            (numeric(value.slice(6)) || safeId(value.slice(6))))
                      : key === "lookup"
                        ? validKey(value)
                        : key === "position" || key === "queue_page"
                          ? validPage(value)
                          : false;
        if (good) result[key] = value;
    }
    if (input.subtopic) {
        const parent = Object.entries(l.categories).find(([, topic]) =>
            Object.hasOwn(topic.subtopics, input.subtopic!),
        )?.[0];
        if (parent && (!input.topic || parent === input.topic)) {
            result.topic = parent;
            result.subtopic = input.subtopic;
        }
    }
    return result;
}
function backFields(l: Language, raw: string) {
    const params = new URL(raw).searchParams;
    const input: Filters = Object.create(null);
    for (const [k, v] of params)
        if (
            k.startsWith("back[") &&
            k.endsWith("]") &&
            params.getAll(k).length === 1
        )
            input[k.slice(5, -1)] = v;
    return clean(l, input);
}
export function queueBack(l: Language, raw: string) {
    const params = new URLSearchParams(backFields(l, raw)).toString();
    return home(l) + (params ? "?" + params : "");
}
function detailParams(
    fields: Filters,
    revision: string | null,
    position?: number,
) {
    const q = new URLSearchParams();
    if (revision) q.set("revision_id", revision);
    else if (revision === null) q.set("published", "1");
    for (const [k, v] of Object.entries(fields)) q.set("back[" + k + "]", v);
    if (position) q.set("back[position]", String(position));
    return q.size ? "?" + q.toString() : "";
}
// This guard is part of each read or mutation. Never trust a list of languages
// captured before a concurrent grant change or MFA session replacement.
export function guard(staff: Staff) {
    const sql = staff.admin
        ? activeAdminSql
        : activeStaffSql +
          " AND NOT EXISTS(SELECT 1 FROM json_each(?) language WHERE NOT EXISTS(" +
          "SELECT 1 FROM staff_grants x WHERE x.user_id=u.id AND x.active=1 AND x.revoked_at IS NULL AND x.role='moderator' AND x.locale=language.value))";
    return {
        sql,
        args: [
            staff.session,
            epoch(),
            ...(staff.admin ? [] : [JSON.stringify(staff.locales)]),
        ],
    };
}

const bytes = (s: string) => new TextEncoder().encode(s);
async function lookupCipher(c: ReaderContext, staff: Staff, lookup: string) {
    const root = c.env.TEST_KEY;
    if (!enabledRuntime(c.env) || !root?.startsWith("base64:"))
        throw Error("Missing synthetic binding");
    const material = await crypto.subtle.importKey(
        "raw",
        bytes(root),
        "HKDF",
        false,
        ["deriveKey"],
    );
    const key = await crypto.subtle.deriveKey(
        {
            name: "HKDF",
            hash: "SHA-256",
            salt: bytes("lavbe/lab/queue/v1"),
            info: bytes("lookup"),
        },
        material,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"],
    );
    const reference = await recoveryHash(c, "staff-search:" + lookup);
    return {
        key,
        reference,
        additionalData: bytes(JSON.stringify([staff.id, reference])),
    };
}
// The URL may carry an opaque, short-lived handle. Neither text nor staff
// session material leaves the private form. The FK follows MFA renewal only.
async function storeLookup(c: ReaderContext, staff: Staff, text: string) {
    const lookup = requestKey(),
        iv = crypto.getRandomValues(new Uint8Array(12));
    const { key, reference, additionalData } = await lookupCipher(
        c,
        staff,
        lookup,
    );
    const ciphertext = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData },
        key,
        bytes(text),
    );
    const { sql, args } = guard(staff);
    const row = await c.env.DB.prepare(
        "INSERT INTO staff_lookups(lookup_hash,session_hash,ciphertext,iv,expires) SELECT ?,?,?,?,unixepoch()+? WHERE EXISTS(" +
            sql +
            ") RETURNING 1",
    )
        .bind(
            reference,
            staff.session,
            ciphertext,
            iv,
            policy.lookupMinutes * 60,
            ...args,
        )
        .first();
    return row ? lookup : null;
}
async function resolveLookup(c: ReaderContext, staff: Staff, lookup: string) {
    const { key, reference, additionalData } = await lookupCipher(
        c,
        staff,
        lookup,
    );
    const { sql, args } = guard(staff);
    const found = await c.env.DB.prepare(
        "SELECT ciphertext,iv FROM staff_lookups WHERE lookup_hash=? AND session_hash=? AND expires>unixepoch() AND EXISTS(" +
            sql +
            ")",
    )
        .bind(reference, staff.session, ...args)
        .first<{ ciphertext: number[]; iv: number[] }>();
    if (!found) return null;
    try {
        const text = await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: new Uint8Array(found.iv), additionalData },
            key,
            new Uint8Array(found.ciphertext),
        );
        return new TextDecoder().decode(text);
    } catch {
        return null;
    }
}
const latest =
    " JOIN write_revisions r ON r.story=s.id AND r.revision=(SELECT MAX(x.revision) FROM write_revisions x WHERE x.story=s.id) ";
const review =
    "r.status='pending' AND (s.status IN ('unpublished','public') OR (s.status='withdrawn' AND s.republish_requested_at IS NOT NULL))";
const approved =
    "(s.public_revision IS NULL OR EXISTS(SELECT 1 FROM write_revisions a WHERE a.story=s.id AND a.revision=s.public_revision AND a.status='approved'))";
const published =
    "s.status='public' AND s.approved=1 AND s.published_at<=(SELECT stamp FROM filters) AND " +
    approved;
const ads =
    published +
    " AND (s.reviews_open=0 OR (s.origin!='ai' AND " +
    feedReviewSql +
    ")) AND s.ad_decision='pending' AND s.locale NOT IN (SELECT value FROM json_each((SELECT excluded FROM filters)))";
const selected = (column: string) =>
    "((SELECT assignee FROM filters) IS NULL OR coalesce(" +
    column +
    ".staff_assignee_id,'')=(SELECT assignee FROM filters))";
const allowedLocale = "s.locale IN (SELECT locale FROM allowed)";
const visible = "s.deleted_at IS NULL AND " + allowedLocale;
const contextSql = (sql: string) =>
    "WITH filters(assignee,stamp,excluded) AS (VALUES(?,?,?)), allowed(locale) AS (SELECT value FROM json_each(?) WHERE EXISTS(" +
    sql +
    ")) ";
function listQuery(state: State, filter: Filters, q: string) {
    const publicState = state === "public",
        live = publicState || state === "ads" || state === "hidden";
    const title = live ? "s.title" : "r.title",
        topic = live ? "s.category_key" : "r.category_key",
        child = live ? "s.subtopic" : "r.subtopic_key";
    const where = {
        public: published,
        review,
        ads,
        withdrawn: "s.status='withdrawn'",
        hidden: "s.status='hidden' AND s.ever_public=1 AND " + approved,
        closed: "s.status IN ('unpublished','public','withdrawn') AND r.status IN ('changes_requested','rejected')",
    }[state];
    const stamp = live ? "s.published_at" : "r.submitted_at";
    const order = " ASC";
    const terms = [visible, where, selected("s")],
        args: string[] = [];
    if (filter.topic) {
        terms.push(topic + "=?");
        args.push(filter.topic);
    }
    if (filter.subtopic) {
        terms.push(child + "=?");
        args.push(filter.subtopic);
    }
    if (q) {
        terms.push(
            "(instr(lower(" +
                title +
                "),lower(?))>0 OR s.public_id=? OR s.id=?)",
        );
        args.push(q, q, /^\d{1,18}$/.test(q) ? q : "");
    }
    if (publicState) {
        // Count only matching keys. Read titles and join staff for the
        // requested page, not the entire multilingual archive.
        // Inlining lets SQLite stop within each locale when its next row
        // cannot beat the page boundary. Keep the aggregate in the same statement.
        const index =
            filter.subtopic && filter.topic
                ? "by_topic"
                : filter.topic
                  ? "category_feed"
                  : "by_language";
        const sql =
            ", matches AS NOT MATERIALIZED (SELECT s.id,s.published_at FROM stories s INDEXED BY " +
            index +
            " WHERE " +
            terms.join(" AND ") +
            "), window_ids AS (SELECT id FROM matches ORDER BY published_at DESC,id DESC LIMIT ? OFFSET ?) " +
            "SELECT CAST(s.id AS TEXT) id,s.public_id,s.locale,s.title,s.category_key topic,s.subtopic subtopic," +
            "CAST(s.public_revision AS TEXT) revision,s.published_at stamp,staff.name assignee,(SELECT count(*) FROM matches) total " +
            "FROM window_ids w CROSS JOIN stories s ON s.id=w.id LEFT JOIN staff_users staff ON staff.id=s.staff_assignee_id " +
            "ORDER BY s.published_at DESC,s.id DESC";
        return { sql, args };
    }
    const sql =
        "SELECT CAST(s.id AS TEXT) id,s.public_id,s.locale," +
        title +
        " title," +
        topic +
        " topic," +
        child +
        " subtopic,CAST(" +
        (live ? "s.public_revision" : "r.revision") +
        " AS TEXT) revision," +
        stamp +
        " stamp,staff.name assignee,COUNT(*) OVER() total " +
        "FROM stories s " +
        (live ? "" : latest) +
        " LEFT JOIN staff_users staff ON staff.id=s.staff_assignee_id WHERE " +
        terms.join(" AND ") +
        " ORDER BY " +
        stamp +
        order +
        ",s.id" +
        order +
        " LIMIT ? OFFSET ?";
    return { sql, args };
}

type Card = {
    id: string;
    public_id: string;
    locale: string;
    title: string;
    topic: string;
    subtopic: string | null;
    revision: string | null;
    stamp: string | null;
    assignee: string | null;
    total: number;
};
type Metric = {
    kind: string;
    total: number;
    oldest: string | null;
    overdue: number;
    due: string | null;
};
function overviewSql(admin: boolean) {
    const fields = (
        key: string,
        source: string,
        stamp: string,
        where: string,
        deadline?: string,
    ) => {
        const due = deadline
            ? "datetime(" + stamp + ", '+' || (" + deadline + ") || ' hours')"
            : "NULL";
        return (
            "SELECT '" +
            key +
            "' kind,COUNT(*) total,MIN(" +
            stamp +
            ") oldest,MIN(" +
            due +
            ") due,COUNT(CASE WHEN " +
            due +
            "<=(SELECT stamp FROM filters) THEN 1 END) overdue FROM stories s " +
            source +
            " WHERE " +
            (["reports", "urgent", "appeals"].includes(key)
                ? allowedLocale
                : visible) +
            " AND " +
            where
        );
    };
    const report = " JOIN reader_report_groups g ON g.story=s.id ",
        pending = "g.status='pending' AND " + selected("g");
    const hours = policy.reviewHours;
    const deadline =
        "CASE g.priority WHEN 'urgent' THEN " +
        hours.urgent +
        " WHEN 'legal' THEN " +
        hours.legal +
        " ELSE " +
        hours.normal +
        " END";
    const metrics = [
        fields(
            "review",
            latest,
            "r.submitted_at",
            review + " AND " + selected("s"),
        ),
        fields(
            "urgent",
            report,
            "g.review_started_at",
            pending + " AND g.priority='urgent'",
            deadline,
        ),
        fields("reports", report, "g.review_started_at", pending, deadline),
        fields(
            "appeals",
            " JOIN reader_appeals a ON a.story=s.id ",
            "a.created_at",
            "a.status='pending' AND " + selected("a"),
        ),
        fields(
            "comments",
            " JOIN reader_comments c ON c.story=s.id ",
            "c.created_at",
            "c.status IN ('unpublished','pending') AND " + published,
        ),
        fields(
            "continuations",
            " JOIN reader_continuations n ON n.story=s.id ",
            "n.submitted_at",
            "n.status IN ('unpublished','pending') AND " + published,
        ),
        fields(
            "author_responses",
            " JOIN reader_comments c ON c.story=s.id JOIN reader_response_revisions a ON a.comment=c.id ",
            "a.submitted_at",
            "a.status='pending' AND c.status='public' AND c.approved=1 AND " +
                published,
        ),
        ...(admin ? [fields("ads", "", "s.published_at", ads)] : []),
    ];
    // D1 rejects compounds with more than five SELECT terms. Keep the two
    // groups in the same guarded transaction for a consistent snapshot.
    return [metrics.slice(0, 4), metrics.slice(4)].map((group) =>
        group.join(" UNION ALL "),
    );
}

export const format = (l: Language, stamp: string, full = true) => {
    const date = new Date(stamp.replace(" ", "T") + "Z");
    if (!Number.isFinite(date.getTime())) return null;
    return (
        <time dateTime={date.toISOString()}>
            {date.toLocaleString(l.code, {
                // A numeric month also works on Workers with partial ICU data.
                year: "numeric",
                month: "2-digit",
                day: "2-digit",
                hour: full ? "2-digit" : undefined,
                minute: full ? "2-digit" : undefined,
                timeZone: "UTC",
            })}
        </time>
    );
};
function overview(l: Language, metrics: Metric[], filter: Filters) {
    const t = l.moderation,
        labels: Record<string, string> = {
            review: t.state_review,
            urgent: t.workspace_urgent,
            reports: t.reports_queue,
            appeals: t.appeals_queue,
            comments: t.pending_comments,
            author_responses: t.pending_author_responses,
            continuations: t.pending_continuations,
            ads: t.ads_review_required,
        };
    const primary = ["review", "urgent", "reports", "appeals"];
    const link = (kind: string) => {
        const qs = new URLSearchParams();
        if (filter.language) qs.set("language", filter.language);
        if (filter.assignment && primary.includes(kind))
            qs.set("assignment", filter.assignment);
        if (kind === "urgent") qs.set("priority", "urgent");
        if (kind === "ads") qs.set("state", "ads");
        if (kind === "author_responses") qs.set("type", "response");
        if (kind === "continuations") qs.set("type", "continuation");
        const route = ["review", "ads"].includes(kind)
            ? ""
            : kind === "appeals"
              ? "/appeals"
              : ["reports", "urgent"].includes(kind)
                ? "/reports"
                : "/participation";
        return (
            home(l) +
            route +
            (qs.size ? "?" + qs : "") +
            (route === "/participation" ? "#pending_" + kind : "")
        );
    };
    // The assignment selector applies to these four queues. Participation
    // and ad review have language scope only, and remain in the breakdown.
    const render = (item: Metric) => (
        <a
            class={
                "workspace-metric" +
                ((item.kind === "urgent" && item.total) || item.overdue
                    ? " workspace-metric--urgent"
                    : "")
            }
            href={link(item.kind)}
            data-kind={item.kind}
            data-overdue={item.overdue}
        >
            <strong>{item.total}</strong>
            <span class="workspace-metric-label">{labels[item.kind]}</span>
            {item.oldest && (
                <span class="queue-metric-time">
                    {l.staffflow.oldest} · {format(l, item.oldest)}
                </span>
            )}
            {item.due && (
                <span class="queue-metric-time">
                    {l.panel.due} · {format(l, item.due)}
                    {!!item.overdue && (
                        <b>
                            {" "}
                            · {l.panel.urgent} {item.overdue}
                        </b>
                    )}
                </span>
            )}
        </a>
    );
    // Urgent reports are a subset of reports, not additional work.
    const total = metrics.reduce(
        (sum, item) => sum + (item.kind === "urgent" ? 0 : item.total),
        0,
    );
    return {
        snapshot: (
            <nav
                class="workspace-metrics queue-snapshot"
                aria-label={t.workspace_review}
            >
                {metrics
                    .filter((item) => primary.includes(item.kind))
                    .map(render)}
            </nav>
        ),
        breakdown: (
            <details class="panel-summary">
                <summary>
                    <Icon name="layers" cls="icon-small" />
                    <span>
                        {l.panel.all} · {total}
                    </span>
                    <Icon name="chevron-down" cls="icon-small" />
                </summary>
                <div class="workspace-metrics queue-breakdown">
                    {metrics
                        .filter((item) => !primary.includes(item.kind))
                        .map(render)}
                </div>
            </details>
        ),
    };
}
function toolbar(
    l: Language,
    staff: Staff,
    filter: Filters,
    q: string,
    csrf: string,
    assignments: Filters,
) {
    const t = l.moderation,
        topics = Object.entries(l.categories);
    const select = (
        key: string,
        label: string,
        values: Filters,
        selected?: string,
    ) => (
        <div class="form-field">
            <label for={key}>{label}</label>
            <select name={key} id={key}>
                {Object.entries(values).map(([id, name]) => (
                    <option value={id} selected={id === selected}>
                        {name}
                    </option>
                ))}
            </select>
        </div>
    );
    const states: Filters = stateNames(l);
    if (!staff.admin) delete states.ads;
    const allowed = languages.filter((item) =>
        staff.locales.includes(item.code),
    );
    return (
        <details class="workspace-queue-filters panel-summary" open={!!q}>
            <summary>
                <Icon name="list-filter" cls="icon-small" />
                <span>{t.workspace_filters}</span>
                <Icon name="chevron-down" cls="icon-small" />
            </summary>
            <form
                class="workspace-toolbar workspace-toolbar--queue workspace-toolbar--wide"
                action={home(l) + "/search"}
                method="post"
                data-topic-picker=""
            >
                <input
                    type="hidden"
                    name="_token"
                    value={csrf}
                    autocomplete="off"
                />
                <div class="form-field">
                    <label for="q">{t.search_moderation}</label>
                    <input
                        id="q"
                        name="q"
                        type="search"
                        autocomplete="off"
                        maxlength={policy.queueTitle}
                        value={q}
                    />
                </div>
                {select(
                    "language",
                    t.target_language,
                    {
                        "": t.all_languages,
                        ...Object.fromEntries(
                            allowed.map((item) => [item.code, item.native]),
                        ),
                    },
                    filter.language,
                )}
                <div class="form-field">
                    <label for="topic">{t.topic}</label>
                    <select name="topic" id="topic" data-topic-parent="">
                        <option value="">{l.ui.all_categories}</option>
                        {topics.map(([key, item]) => (
                            <option value={key} selected={filter.topic === key}>
                                {item.label}
                            </option>
                        ))}
                    </select>
                </div>
                <div class="form-field">
                    <label for="subtopic">{l.searchPage.label}</label>
                    <select
                        name="subtopic"
                        id="subtopic"
                        data-topic-child=""
                        data-choose-parent={l.searchPage.choose_parent}
                    >
                        <option value="">{l.ui.all}</option>
                        {topics.map(([key, item]) => (
                            <optgroup label={item.label} data-parent={key}>
                                {Object.entries(item.subtopics).map(
                                    ([id, child]) => (
                                        <option
                                            value={id}
                                            selected={filter.subtopic === id}
                                        >
                                            {child.label}
                                        </option>
                                    ),
                                )}
                            </optgroup>
                        ))}
                    </select>
                </div>
                {select("state", t.state, states, filter.state)}
                {select(
                    "assignment",
                    t.assignment,
                    assignments,
                    filter.assignment,
                )}
                <button type="submit" class="button button-secondary">
                    {t.workspace_filter}
                </button>
            </form>
        </details>
    );
}
function cards(
    l: Language,
    filter: Filters,
    q: string,
    assignments: Filters,
    rows: Card[],
    state: State,
) {
    const t = l.moderation,
        live = state === "public",
        title = stateNames(l)[state],
        topic = l.categories[filter.topic ?? ""];
    const activeFilters = [
        languages.find((item) => item.code === filter.language)?.native,
        topic?.label,
        topic?.subtopics[filter.subtopic ?? ""]?.label,
        filter.assignment !== "all"
            ? assignments[filter.assignment ?? ""]
            : null,
        q,
    ].filter(Boolean);
    const reset = home(l) + (live ? "?state=public" : "");
    const focus = Math.min(rows.length, Number(filter.position ?? 0));
    return (
        <>
            <div class="workspace-results queue-results">
                <h2>{title}</h2>
                <span>
                    {t.workspace_results.replace(
                        ":count",
                        String(rows[0]?.total ?? 0),
                    )}
                </span>
                {(activeFilters.length > 0 ||
                    (!live && state !== "review")) && (
                    <div class="queue-filter-list">
                        {activeFilters.map((value) => (
                            <bdi>{value}</bdi>
                        ))}
                        <a class="queue-reset" href={reset}>
                            <Icon name="x" cls="icon-small" />
                            {l.evidence.reset}
                        </a>
                    </div>
                )}
            </div>
            <div class="moderation-list">
                {rows.map((row, i) => {
                    const language = languages.find(
                        (item) => item.code === row.locale,
                    )!;
                    const topic = l.categories[row.topic],
                        child = topic?.subtopics[row.subtopic ?? ""];
                    const story = (
                        <bdi lang={row.locale}>{row.title || t.untitled}</bdi>
                    );
                    return (
                        <article class="moderation-card moderation-case workspace-queue-row">
                            <div class="moderation-case-content">
                                <h2>
                                    {live ? (
                                        <a
                                            aria-label={
                                                l.guest.read_published +
                                                " · " +
                                                row.title
                                            }
                                            href={
                                                "/" +
                                                language.segment +
                                                "/confession/" +
                                                encodeURIComponent(
                                                    row.public_id,
                                                )
                                            }
                                        >
                                            {story}
                                        </a>
                                    ) : (
                                        story
                                    )}
                                </h2>
                                <div class="moderation-card-meta">
                                    <span class="moderation-pill">
                                        {language.native}
                                    </span>
                                    <span>
                                        {topic?.label ?? "—"}
                                        {child && " · " + child.label}
                                    </span>
                                    {row.stamp && format(l, row.stamp, live)}
                                    {state === "review" && (
                                        <span class="workspace-owner">
                                            <Icon
                                                name="user-round"
                                                cls="icon-small"
                                            />
                                            {row.assignee ??
                                                t.assignment_unassigned}
                                        </span>
                                    )}
                                </div>
                            </div>
                            <div class="moderation-case-action">
                                <a
                                    class="button button-secondary moderation-open"
                                    id={"row-" + (i + 1)}
                                    data-queue-focus={
                                        focus === i + 1 ? "" : undefined
                                    }
                                    autofocus={focus === i + 1}
                                    href={
                                        home(l) +
                                        "/confessions/" +
                                        row.id +
                                        detailParams(
                                            filter,
                                            row.revision,
                                            i + 1,
                                        )
                                    }
                                >
                                    {t.open_review}
                                    <Icon name="arrow-left" cls="icon-small" />
                                </a>
                            </div>
                        </article>
                    );
                })}
                {!rows.length && (
                    <p class="moderation-empty">
                        {live ? l.searchPage.search_empty : t.workspace_empty}
                    </p>
                )}
            </div>
        </>
    );
}

async function queue(c: ReaderContext) {
    const l = lang(c.req.param("locale") ?? ""),
        staff = await currentStaff(c);
    if (!l || !staff?.locales.length) return c.notFound();
    const input: Filters = Object.create(null),
        post = c.req.method === "POST";
    for (const [k, v] of new URL(c.req.url).searchParams) {
        if (k === "q" || Object.hasOwn(input, k)) return c.notFound();
        input[k] = v;
    }
    let q = "";
    if (post) {
        const seen = new Set<string>();
        for (const [k, v] of await c.req.formData()) {
            if (
                typeof v !== "string" ||
                seen.has(k) ||
                Object.hasOwn(input, k) ||
                v.includes("\0")
            )
                return c.body(null, 422);
            seen.add(k);
            if (k === "_token") continue;
            if (k === "q") {
                if (Array.from(v).length > policy.queueTitle)
                    return c.body(null, 422);
                q = v.trim();
            } else if (k === "page" && !Object.hasOwn(input, "queue_page"))
                input.queue_page = v;
            else input[k] = v;
        }
    }
    const advance =
        !post && input.next === "1" && (input.state ?? "review") === "review";
    if (advance) delete input.next;
    const filter = clean(l, input);
    if (
        Object.entries(input).some(([k, v]) => v !== "" && filter[k] !== v) ||
        input.queue_page === "" ||
        input.state === ""
    )
        return c.notFound();
    const state = (filter.state ?? "review") as State;
    if (
        (state === "ads" && !staff.admin) ||
        (filter.language && !staff.locales.includes(filter.language))
    )
        return c.notFound();
    const t = l.moderation,
        assignments: Filters = {
            all: t.assignment_all,
            mine: t.assignment_mine,
            unassigned: t.assignment_unassigned,
        };
    const db = c.env.DB;
    if (staff.admin) {
        const { results } = await db
            .prepare(
                "SELECT u.id,u.name FROM staff_users u WHERE u.id<>? AND EXISTS(SELECT 1 FROM staff_grants g WHERE g.user_id=u.id) AND EXISTS(" +
                    activeAdminSql +
                    ") ORDER BY u.name,u.id",
            )
            .bind(staff.id, staff.session, epoch())
            .all<{ id: string; name: string }>();
        for (const row of results)
            assignments["staff-" + row.id] = row.name + " #" + row.id;
    }
    const assign = filter.assignment ?? "all";
    if (!Object.hasOwn(assignments, assign)) return c.notFound();
    if (post) {
        delete filter.lookup;
        if (q) {
            const token = await storeLookup(c, staff, q);
            if (!token) return c.notFound();
            filter.lookup = token;
        }
    } else if (filter.lookup) {
        const text = await resolveLookup(c, staff, filter.lookup);
        if (!text) return c.body(null, 410);
        q = text;
    }
    const page = Number(filter.queue_page ?? 1),
        staffId =
            assign === "all"
                ? null
                : assign === "unassigned"
                  ? ""
                  : assign === "mine"
                    ? staff.id
                    : assign.slice(6);
    const { sql, args } = guard(staff);
    const params = [
        staffId,
        c.get("now"),
        JSON.stringify(policy.excludedAds),
        JSON.stringify(filter.language ? [filter.language] : staff.locales),
        ...args,
    ];
    const list = listQuery(state, filter, q),
        live = state === "public";
    const [allowed, results, ...summary] = await db.batch([
        db.prepare(sql).bind(...args),
        db
            .prepare(contextSql(sql) + list.sql)
            .bind(
                ...params,
                ...list.args,
                policy.pageSize,
                (page - 1) * policy.pageSize,
            ),
        ...(live
            ? []
            : overviewSql(staff.admin).map((query) =>
                  db.prepare(contextSql(sql) + query).bind(...params),
              )),
    ]);
    const rows = (results?.results ?? []) as Card[],
        metrics = summary.flatMap((entry) => entry.results) as Metric[];
    if (!allowed?.results.length) return c.notFound();
    if (page > 1 && !rows.length) {
        // Returning from the final row after a decision can empty this page.
        // Recalculate the last page without reintroducing the private search text.
        if (post || (!advance && !filter.position)) return c.notFound();
        const total = await db
            .prepare(contextSql(sql) + list.sql)
            .bind(...params, ...list.args, 1, 0)
            .first<number>("total");
        const last = Math.max(1, Math.ceil((total ?? 0) / policy.pageSize));
        const back = new URLSearchParams(filter);
        back.set("queue_page", String(last));
        if (advance) back.set("next", "1");
        return c.redirect(home(l) + "?" + back, 302);
    }
    if (advance && rows.length) {
        const position = Math.min(rows.length, Number(filter.position ?? 1));
        const next = rows[position - 1]!;
        return c.redirect(
            home(l) +
                "/confessions/" +
                next.id +
                detailParams(filter, next.revision, position),
            302,
        );
    }
    const csrf = csrfToken(c),
        title = live ? t.published_title : t.queue_title;
    const last = Math.ceil((rows[0]?.total ?? 0) / policy.pageSize);
    const { lookup, position, queue_page, ...rest } = filter;
    const queues = live ? null : overview(l, metrics, filter);
    return c.html(
        <StaffPage
            l={l}
            staff={staff}
            title={title}
            csrf={csrf}
            current={live ? "?state=public" : ""}
        >
            <div class="queue-tools">
                {queues?.snapshot}
                <div class="panel-overview">
                    {queues?.breakdown}
                    {toolbar(l, staff, filter, q, csrf, assignments)}
                </div>
            </div>
            {cards(l, filter, q, assignments, rows, state)}
            {post ? (
                <Pagination
                    l={l}
                    page={page}
                    last={last}
                    action={home(l) + "/search"}
                    fields={{ _token: csrf, ...rest, q }}
                />
            ) : (
                <Pagination
                    l={l}
                    page={page}
                    last={last}
                    href={(n) =>
                        home(l) +
                        "?" +
                        new URLSearchParams({
                            ...rest,
                            ...(lookup ? { lookup } : {}),
                            queue_page: String(n),
                        })
                    }
                />
            )}
        </StaffPage>,
    );
}
staffQueue.get(root, queue);
staffQueue.post(root + "/search", queue);

const cases = {
    confession: {
        table: "stories",
        path: "confessions",
        source: "stories s",
        record: "s",
        key: "s.id",
        open:
            "EXISTS(SELECT 1 FROM write_revisions r WHERE r.story=s.id AND r.revision=(SELECT max(v.revision) FROM write_revisions v WHERE v.story=s.id) AND " +
            review +
            ")",
    },
    appeal: {
        table: "reader_appeals",
        path: "appeals",
        source: "reader_appeals a JOIN stories s ON s.id=a.story",
        record: "a",
        key: "a.id",
        open: "a.status='pending'",
    },
    report_group: {
        table: "reader_report_groups",
        path: "reports",
        source: "reader_report_groups g JOIN staff_report_keys k USING(target_type,target_id,channel) JOIN stories s ON s.id=g.story",
        record: "g",
        key: "k.id",
        open: "g.status='pending'",
    },
};
type Kind = keyof typeof cases;
const assignmentNotice = "__Host-lavbe-assignment";
const cookie = {
    httpOnly: true,
    secure: true,
    sameSite: "Strict",
    path: "/",
} as const;
export function preserved(l: Language, kind: Kind, url: string) {
    const query = new URL(url).searchParams;
    if (kind === "confession") {
        const requested = query.get("revision_id") ?? "";
        return detailParams(
            backFields(l, url),
            numeric(requested)
                ? requested
                : query.get("published") === "1"
                  ? null
                  : "",
        );
    }
    const safe = new URLSearchParams(),
        fields = backFields(l, url);
    for (const field of ["language", "assignment"])
        if (fields[field]) safe.set("back[" + field + "]", fields[field]!);
    const state = query.get("back[state]"),
        priority = query.get("back[priority]");
    if (state && ["pending", "resolved"].includes(state))
        safe.set("back[state]", state);
    if (
        kind === "report_group" &&
        priority &&
        ["normal", "legal", "urgent"].includes(priority)
    )
        safe.set("back[priority]", priority);
    for (const field of kind === "appeal"
        ? ["back[appeals_page]"]
        : ["back[reports_page]", "submissions_page"]) {
        const value = query.get(field);
        if (value && validPage(value)) safe.set(field, value);
    }
    return safe.size ? "?" + safe.toString() : "";
}
export function Assignment({
    l,
    staff,
    csrf,
    kind,
    id,
    assignee,
    name,
}: {
    l: Language;
    staff: Staff;
    csrf: string;
    kind: Kind;
    id: string | number;
    assignee?: string | null;
    name?: string | null;
}) {
    const c = getContext<ReaderApp>(),
        t = l.moderation;
    const assigned = !!assignee,
        canRelease = assignee === staff.id || staff.admin;
    const notice = getCookie(c, assignmentNotice);
    const prefix = kind + "-" + id + "-";
    const saved = notice === prefix + "saved",
        conflict = notice === prefix + "conflict";
    if (saved || conflict) deleteCookie(c, assignmentNotice, cookie);
    return (
        <div class="workspace-assignment">
            <div>
                <span>{t.assignment}</span>
                <strong>{assigned ? name : t.assignment_unassigned}</strong>
            </div>
            {saved && <p role="status">{t.assignment_saved}</p>}
            {conflict && <p role="alert">{t.assignment_conflict}</p>}
            {(!assigned || canRelease) && (
                <form
                    method="post"
                    action={
                        home(l) +
                        "/assignment/" +
                        kind +
                        "/" +
                        id +
                        preserved(l, kind, c.req.url)
                    }
                >
                    <input
                        type="hidden"
                        name="_token"
                        value={csrf}
                        autocomplete="off"
                    />
                    <button
                        type="submit"
                        class="button button-secondary"
                        name="assignment"
                        value={assigned ? "release" : "claim"}
                    >
                        {assigned ? t.assignment_release : t.assignment_claim}
                    </button>
                </form>
            )}
        </div>
    );
}

staffQueue.post(root + "/assignment/:kind/:caseId", async (c) => {
    const l = lang(c.req.param("locale") ?? ""),
        staff = await currentStaff(c),
        id = c.req.param("caseId") ?? "";
    const kind = c.req.param("kind") as Kind;
    if (!l || !staff || !numeric(id) || !Object.hasOwn(cases, kind))
        return c.notFound();
    const [action, ...extra] = (await c.req.formData()).getAll("assignment");
    if (extra.length || !(action === "claim" || action === "release"))
        return c.body(null, 422);
    const { table, path, record, key, open, source } = cases[kind];
    const { sql, args } = guard(staff),
        column = record + ".staff_assignee_id",
        claim = action === "claim";
    // Resolve the current case, parent visibility and grant at the write itself.
    // A repeated claim or release is successful without duplicate audit. Only
    // admins may release an assignment held by another staff member.
    const scope =
        " FROM " +
        source +
        " WHERE " +
        key +
        "=? AND s.deleted_at IS NULL AND s.status!='deleted' AND s.locale IN (SELECT value FROM json_each(?)) AND EXISTS(" +
        sql +
        ")";
    const bind = [id, JSON.stringify(staff.locales), ...args];
    const eligible = claim
        ? column + " IS NULL"
        : column +
          " IS NOT NULL" +
          (staff.admin ? "" : " AND " + column + "=?");
    const write =
        "UPDATE " +
        table +
        " SET staff_assignee_id=? WHERE rowid IN (SELECT " +
        record +
        ".rowid" +
        scope +
        " AND " +
        open +
        " AND " +
        eligible +
        ")";
    const check =
        "SELECT " + column + " current,(" + open + ") available" + scope;
    const db = c.env.DB;
    const [, , result] = await db.batch<{
        current: string | null;
        available: number;
    }>([
        db
            .prepare(write)
            .bind(
                claim ? staff.id : null,
                ...bind,
                ...(!claim && !staff.admin ? [staff.id] : []),
            ),
        audit(c, staff.id, "assignment_" + action, kind + ":" + id),
        db.prepare(check).bind(...bind),
    ]);
    const row = result?.results[0];
    if (!row) return c.notFound();
    const success = row.available && row.current === (claim ? staff.id : null);
    setCookie(
        c,
        assignmentNotice,
        kind + "-" + id + "-" + (success ? "saved" : "conflict"),
        { ...cookie, maxAge: 60 },
    );
    return c.redirect(
        home(l) + "/" + path + "/" + id + preserved(l, kind, c.req.url),
        302,
    );
});
