import { Hono } from "hono";
import { getCookie, deleteCookie, setCookie } from "hono/cookie";
import catalog from "../.generated/catalog.json";
import { lang, languages, type Language } from "./data";
import type { ReaderApp, ReaderContext } from "./grants";
import { Pagination } from "./search-page";
import { csrfToken, recoveryHash } from "./session";
import { reportIdentity, reportRemoval } from "./report-retention";
import { activeAdminSql, currentStaff, type Staff } from "./staff-auth";
import { audit } from "./staff-effects";
import { Assignment, format, guard, preserved } from "./staff-queue";
import { StaffPage } from "./staff-shell";
import { requestKey, validKey } from "./support";

export const staffCases = new Hono<ReaderApp>();
const settings = catalog.staff;
type Kind = "report_group" | "appeal";
type ReportPriority = keyof typeof settings.reviewHours;
type Channel = "community" | "legal";
type Context = {
    c: ReaderContext;
    l: Language;
    staff: Staff;
    kind: Kind;
    base: string;
    id: string;
    back: URLSearchParams;
};
type Summary = {
    id: string;
    locale: string;
    title: string;
    status: "pending" | "resolved";
    started: string;
    priority: ReportPriority | null;
    channel: Channel | null;
    urgent_reason: string | null;
    report_count: number | null;
    staff_assignee_id: string | null;
    assignee_name: string | null;
    total: number;
};
type Details = Summary & {
    target_type: "confession" | "comment";
    target_state: string;
    unavailable: number;
    content: string | null;
    byline: string | null;
    public_id: string;
    parent_version: number;
    target_version: number;
    revision: string;
    lock_version: number;
    visible: number;
    superseded: number;
    last_decision: string | null;
    last_reason: string | null;
    last_at: string | null;
};
type Submission = {
    reason_code: string | null;
    created_at: string;
    encrypted_details: number[] | string | null;
    identity?: string;
    payload_fingerprint: string;
    total: number;
};
const numberId = (id: string) => /^[1-9]\d{0,18}$/.test(id);
const validPage = (s: string) =>
    numberId(s) &&
    Number.isSafeInteger(
        Number(s) * Math.max(settings.historySize, settings.pageSize),
    );
const notice = "__Host-lavbe-case-notice";
const options = {
    httpOnly: true,
    secure: true,
    sameSite: "Strict",
    path: "/",
} as const;
const query = (params: URLSearchParams) =>
    params.size ? "?" + params.toString() : "";
function backQuery(params: URLSearchParams) {
    const next = new URLSearchParams();
    for (const [k, v] of params) next.set("back[" + k + "]", v);
    return next;
}
async function context(
    c: ReaderContext,
    kind: Kind,
): Promise<Context | undefined> {
    const staff = await currentStaff(c),
        l = lang(c.req.param("locale") ?? ""),
        id = c.req.param("id") ?? "";
    if (!staff || !l || (id && !numberId(id))) return;
    const base =
        "/" +
        l.segment +
        "/moderation/" +
        (kind === "appeal" ? "appeals" : "reports");
    const back = new URLSearchParams();
    for (const [key, value] of new URLSearchParams(
        preserved(l, kind, c.req.url),
    )) {
        if (key.startsWith("back[")) back.set(key.slice(5, -1), value);
    }
    return { c, l, staff, id, base, kind, back };
}

const reportSource =
    " reader_report_groups g JOIN staff_report_keys k USING(target_type,target_id,channel) ";
const head = (kind: Kind) => (kind === "report_group" ? "k.id" : "g.id");
const source = (kind: Kind) =>
    (kind === "report_group" ? reportSource : " reader_appeals g ") +
    " JOIN stories s ON s.id=g.story ";
const display = (kind: Kind) =>
    "CAST(" +
    head(kind) +
    " AS TEXT) id,s.locale,CASE WHEN s.deleted_at IS NULL AND s.status!='deleted' THEN s.title ELSE '' END title,g.status,g.staff_assignee_id,u.name assignee_name," +
    (kind === "report_group"
        ? "g.review_started_at started,g.priority,g.channel,g.urgent_reason,g.report_count"
        : "g.created_at started,NULL priority,NULL channel,NULL urgent_reason,NULL report_count");
function access(staff: Staff, language?: string) {
    const { sql, args } = guard(staff);
    return {
        sql:
            "s.locale IN (SELECT value FROM json_each(?)) AND EXISTS(" +
            sql +
            ")",
        args: [JSON.stringify(language ? [language] : staff.locales), ...args],
    };
}
const priorityOrder =
    "CASE g.priority WHEN 'urgent' THEN 0 WHEN 'legal' THEN 1 ELSE 2 END,g.review_started_at,k.id";
function deadline(l: Language, item: Summary, now: string) {
    if (!item.priority || !item.channel) return format(l, item.started);
    const due = new Date(
        new Date(item.started.replace(" ", "T") + "Z").getTime() +
            settings.reviewHours[item.priority] * 3600000,
    );
    const stamp = due.toISOString().slice(0, 19).replace("T", " ");
    const t: Record<string, string> = l.moderation;
    return (
        <>
            <span class={"moderation-pill moderation-pill--" + item.priority}>
                {t["priority_" + item.priority]}
            </span>
            <span>{t["report_channel_" + item.channel]}</span>
            {item.urgent_reason && (
                <strong>
                    {
                        (l.report.reasons.community as Record<string, string>)[
                            item.urgent_reason
                        ]
                    }
                </strong>
            )}
            {format(l, item.started)}
            {item.status === "pending" && (
                <span class={stamp < now ? "panel-urgent" : undefined}>
                    {l.panel.due} · {format(l, stamp)}
                </span>
            )}
        </>
    );
}
async function list({ c, l, staff, kind, base }: Context) {
    const reports = kind === "report_group",
        pageKey = reports ? "reports_page" : "appeals_page";
    const params = new URL(c.req.url).searchParams,
        t = l.moderation,
        db = c.env.DB;
    for (const [k] of params)
        if (
            params.getAll(k).length !== 1 ||
            ![
                "state",
                "language",
                "assignment",
                pageKey,
                ...(reports ? ["priority"] : []),
            ].includes(k)
        )
            return c.notFound();
    const page = params.get(pageKey) ?? "1",
        state = params.get("state") ?? "pending",
        priority = params.get("priority") ?? "",
        language = params.get("language") ?? "";
    if (
        !validPage(page) ||
        !["pending", "resolved"].includes(state) ||
        (priority && !Object.hasOwn(settings.reviewHours, priority)) ||
        (language && !staff.locales.includes(language))
    )
        return c.notFound();
    const assignment = params.get("assignment") ?? "all";
    const assignments: Record<string, string> = {
        all: t.assignment_all,
        mine: t.assignment_mine,
        unassigned: t.assignment_unassigned,
    };
    if (staff.admin) {
        const { results } = await db
            .prepare(
                "SELECT u.id,u.name FROM staff_users u WHERE u.id<>? AND EXISTS(SELECT 1 FROM staff_grants g WHERE g.user_id=u.id) AND EXISTS(" +
                    activeAdminSql +
                    ") ORDER BY u.name,u.id",
            )
            .bind(staff.id, staff.session, Math.floor(Date.now() / 1000))
            .all<{ id: string; name: string }>();
        for (const item of results)
            assignments["staff-" + item.id] = item.name + " #" + item.id;
    }
    if (!Object.hasOwn(assignments, assignment)) return c.notFound();
    const scope = access(staff, language),
        where = [scope.sql, "g.status=?"],
        args = [...scope.args, state];
    if (priority) {
        where.push("g.priority=?");
        args.push(priority);
    }
    if (assignment === "unassigned") where.push("g.staff_assignee_id IS NULL");
    else if (assignment !== "all") {
        where.push("g.staff_assignee_id=?");
        args.push(assignment === "mine" ? staff.id : assignment.slice(6));
    }
    const from =
        " FROM " +
        source(kind) +
        " LEFT JOIN staff_users u ON u.id=g.staff_assignee_id WHERE " +
        where.join(" AND ");
    const permission = guard(staff);
    const [allowed, rows] = await db
        .batch([
            db.prepare(permission.sql).bind(...permission.args),
            db
                .prepare(
                    "SELECT " +
                        display(kind) +
                        from +
                        " ORDER BY " +
                        (reports ? priorityOrder : "g.created_at,g.id") +
                        " LIMIT ? OFFSET ?",
                )
                .bind(
                    ...args,
                    settings.pageSize,
                    (Number(page) - 1) * settings.pageSize,
                ),
            db.prepare("SELECT count(*) total " + from).bind(...args),
        ])
        .then(
            ([allowed, rows, count]) =>
                [
                    allowed,
                    {
                        entries: rows?.results as Summary[],
                        total: (count?.results[0] as { total: number }).total,
                    },
                ] as const,
        );
    if (!allowed?.results.length) return c.notFound();
    const last = Math.max(1, Math.ceil(rows.total / settings.pageSize));
    const href = (n: number) => {
        const copy = new URLSearchParams(params);
        copy.set(pageKey, String(n));
        return base + query(copy);
    };
    const saved = getCookie(c, notice) === kind;
    if (Number(page) > last)
        return saved ? c.redirect(href(last), 302) : c.notFound();
    if (saved) deleteCookie(c, notice, options);
    const title = reports ? t.reports_queue : t.appeals_queue;
    const states = { pending: t.state_review, resolved: t.state_closed };
    const select = (
        name: string,
        label: string,
        options: Record<string, string>,
        selected: string,
    ) => (
        <div class="form-field">
            <label for={name}>{label}</label>
            <select id={name} name={name}>
                {Object.entries(options).map(([id, value]) => (
                    <option value={id} selected={selected === id}>
                        {value}
                    </option>
                ))}
            </select>
        </div>
    );
    const localeOptions = Object.fromEntries(
        languages
            .filter((i) => staff.locales.includes(i.code))
            .map((i) => [i.code, i.native]),
    );
    return c.html(
        <StaffPage l={l} title={title} csrf={csrfToken(c)} staff={staff}>
            {saved && <p role="status">{t.decision_saved}</p>}
            <form class="workspace-toolbar" action={base} method="get">
                {select("state", t.state, states, state)}
                {reports &&
                    select(
                        "priority",
                        t.workspace_priority,
                        {
                            "": t.assignment_all,
                            urgent: t.priority_urgent,
                            legal: t.priority_legal,
                            normal: t.priority_normal,
                        },
                        priority,
                    )}
                {select(
                    "language",
                    t.target_language,
                    { "": t.all_languages, ...localeOptions },
                    language,
                )}
                {select("assignment", t.assignment, assignments, assignment)}
                <button class="button button-secondary" type="submit">
                    {t.workspace_filter}
                </button>
            </form>
            <div class="workspace-results">
                <h2>{state === "pending" ? t.state_review : t.state_closed}</h2>
                <span>
                    {t.workspace_results.replace(":count", String(rows.total))}
                </span>
            </div>
            <div class="moderation-list">
                {rows.entries.map((item) => (
                    <article class="moderation-card moderation-case">
                        <div class="moderation-case-content">
                            <div class="moderation-card-meta">
                                {deadline(l, item, c.get("now"))}
                                <span class="moderation-pill">
                                    {item.locale.toUpperCase()}
                                </span>
                                {state === "pending" && (
                                    <span class="workspace-owner">
                                        {item.assignee_name ??
                                            t.assignment_unassigned}
                                    </span>
                                )}
                            </div>
                            <h2>
                                <bdi lang={item.locale}>
                                    {item.title || t.untitled}
                                </bdi>
                            </h2>
                            {reports && (
                                <p>
                                    {t.report_count} · {item.report_count}
                                </p>
                            )}
                        </div>
                        <div class="moderation-case-action">
                            <a
                                class="button button-secondary moderation-open"
                                href={
                                    base +
                                    "/" +
                                    item.id +
                                    query(backQuery(params))
                                }
                            >
                                {reports ? t.open_report_action : t.open_appeal}
                            </a>
                        </div>
                    </article>
                ))}
                {!rows.total && (
                    <p class="moderation-empty">
                        {reports ? t.reports_empty : t.appeals_empty}
                    </p>
                )}
            </div>
            <Pagination l={l} page={Number(page)} last={last} href={href} />
        </StaffPage>,
    );
}

// Both the page and the final command resolve the same target through its
// parent. Current private revisions, reporter identities and ownership proofs
// are never part of the projection.
const comment = "g.target_type='comment'";
// A pending case, including one created before deletion, keeps its own
// identity. An unavailable target permits only an audited close.
const unavailable =
    "(s.deleted_at IS NOT NULL OR s.status='deleted' OR (g.target_type='comment' AND (m.id IS NULL OR m.status IN ('deleted','withdrawn'))))";
const version =
    "CASE WHEN " +
    unavailable +
    " THEN 0 WHEN " +
    comment +
    " THEN m.version ELSE s.version END";
const revision =
    "CASE WHEN " +
    unavailable +
    " THEN 0 WHEN " +
    comment +
    " THEN m.id WHEN s.ever_public=1 AND s.approved=1 THEN coalesce(s.public_revision," +
    "(SELECT max(r.revision) FROM write_revisions r WHERE r.story=s.id AND r.status='approved')," +
    "(SELECT coalesce(max(r.revision),0)+1 FROM write_revisions r WHERE r.story=s.id)) ELSE 0 END";
const parentVisible =
    "s.status='public' AND s.approved=1 AND s.published_at<=clock.stamp";
const targetVisible =
    "(" +
    parentVisible +
    " AND (g.target_type='confession' OR (m.status='public' AND m.approved=1 AND m.published_at<=clock.stamp)))";
const currentHide =
    "(d.id=g.hide_audit_id AND ((g.target_type='confession' AND s.status='hidden' AND d.decision='hide') OR (" +
    comment +
    " AND m.status='hidden' AND d.decision='hide_comment' AND " +
    parentVisible +
    ")))";
const canRestore =
    "((g.target_type='confession' AND s.approved=1 AND s.ever_public=1 AND s.published_at IS NOT NULL AND (s.public_revision IS NULL OR EXISTS(" +
    "SELECT 1 FROM write_revisions r WHERE r.story=s.id AND r.revision=s.public_revision AND r.status='approved'))) OR (" +
    comment +
    " AND m.published_at IS NOT NULL AND (nullif(m.approved_body,'') IS NOT NULL OR (m.approved=1 AND m.body<>'')) AND " +
    "(m.parent IS NULL OR EXISTS(SELECT 1 FROM reader_comments p WHERE p.id=m.parent AND p.story=m.story AND p.status='public' AND p.approved=1 AND p.published_at<=clock.stamp))))";
const originalActor =
    "(SELECT coalesce(original.actor_id,story_command.actor,comment_command.actor) FROM moderation_decisions original " +
    "LEFT JOIN staff_story_commands story_command ON original.target_type='confession' AND story_command.story=original.story AND story_command.expected=original.resulting_lock_version-1 AND story_command.decision='hide' " +
    "LEFT JOIN staff_participation_commands comment_command ON original.target_type='comment' AND comment_command.kind='comment' AND comment_command.story=original.story AND comment_command.target_id=original.target_id AND comment_command.expected=original.resulting_lock_version-1 AND comment_command.decision='hide' " +
    "WHERE original.id=g.hide_audit_id)";
const independent =
    "(" +
    originalActor +
    " IS NOT ? OR NOT EXISTS(SELECT 1 FROM staff_grants replacement " +
    "JOIN staff_users other ON other.id=replacement.user_id JOIN staff_mfa auth ON auth.user_id=other.id " +
    "WHERE replacement.user_id<>? AND replacement.active=1 AND replacement.revoked_at IS NULL AND auth.confirmed_at IS NOT NULL " +
    "AND other.disabled_at IS NULL AND other.verified_at IS NOT NULL AND other.activated_at IS NOT NULL AND other.password_hash IS NOT NULL " +
    "AND ((replacement.role='moderator' AND replacement.locale=s.locale) OR (replacement.role='admin' AND replacement.locale='*'))))";
function caseSql({ kind, id, staff, c }: Context) {
    const scope = access(staff);
    const sql =
        " FROM " +
        source(kind) +
        " JOIN (SELECT ? stamp) clock " +
        "LEFT JOIN reader_comments m ON " +
        comment +
        " AND m.id=g.target_id " +
        "LEFT JOIN staff_users u ON u.id=g.staff_assignee_id " +
        "LEFT JOIN moderation_decisions d ON d.id=(SELECT z.id FROM moderation_decisions z WHERE z.target_type=g.target_type AND z.target_id=g.target_id AND z.story=s.id ORDER BY z.id DESC LIMIT 1) " +
        "LEFT JOIN staff_story_commands sc ON g.target_type='confession' AND sc.story=s.id AND sc.expected=d.resulting_lock_version-1 AND sc.decision=d.decision " +
        "LEFT JOIN staff_participation_commands pc ON " +
        comment +
        " AND pc.story=s.id AND pc.kind='comment' AND pc.target_id=m.id AND pc.expected=d.resulting_lock_version-1 AND pc.decision||'_comment'=d.decision " +
        "WHERE " +
        head(kind) +
        "=? AND ((g.target_type='confession' AND g.target_id=s.id) OR (g.target_type='comment' AND (m.id IS NULL OR m.story=g.story))) AND " +
        scope.sql;
    return { sql, args: [c.get("now"), id, ...scope.args] };
}
function projection(kind: Kind) {
    return (
        "SELECT " +
        display(kind) +
        ",g.target_type,g.lock_version,s.version parent_version," +
        version +
        " target_version,CAST(" +
        revision +
        " AS TEXT) revision," +
        unavailable +
        " unavailable," +
        "CASE WHEN " +
        unavailable +
        " THEN 'deleted' WHEN " +
        comment +
        " THEN m.status ELSE s.status END target_state," +
        "CASE WHEN " +
        comment +
        " THEN m.public_id ELSE s.public_id END public_id," +
        "CASE WHEN " +
        unavailable +
        " THEN NULL WHEN " +
        comment +
        " THEN CASE WHEN m.status='public' AND m.approved=1 THEN m.body WHEN m.status='hidden' THEN coalesce(m.approved_body,CASE WHEN m.approved=1 AND m.published_at IS NOT NULL THEN m.body END) END WHEN s.ever_public=1 AND s.approved=1 THEN s.body END content," +
        "CASE WHEN NOT " +
        unavailable +
        " AND g.target_type='confession' AND s.ever_public=1 AND s.approved=1 THEN coalesce(s.author_display_name,s.author_alias) END byline," +
        targetVisible +
        " visible," +
        (kind === "appeal" ? "NOT coalesce(" + currentHide + ",0)" : "0") +
        " superseded," +
        "d.decision last_decision,coalesce(d.reason_code,sc.reason,pc.reason) last_reason,d.created_at last_at"
    );
}

async function messages(ctx: Context, item: Details, rows: Submission[]) {
    const { c, kind } = ctx,
        appeal = kind === "appeal";
    const digest = await recoveryHash(
        c,
        "reader-" + (appeal ? "appeal" : "report") + "-details:v1",
    );
    const key = await crypto.subtle.importKey(
        "raw",
        Uint8Array.from(digest.match(/../g)!, (v) => parseInt(v, 16)),
        "AES-GCM",
        false,
        ["decrypt"],
    );
    // Mirror the authenticated envelope used by reader forms. Bind its
    // fingerprint back to the parent, target and channel before rendering.
    return Promise.all(
        rows.map(async (row) => {
            if (typeof row.encrypted_details === "string") {
                if (
                    appeal ||
                    !row.identity ||
                    row.encrypted_details !==
                        (await reportRemoval(c.env, row.identity))
                )
                    throw Error("Case evidence unavailable");
                return {
                    text: null,
                    reason: row.reason_code,
                    created: row.created_at,
                };
            }
            let text = "";
            if (row.encrypted_details !== null) {
                const bytes = new Uint8Array(row.encrypted_details);
                const data = await crypto.subtle.decrypt(
                    {
                        name: "AES-GCM",
                        iv: bytes.slice(0, 12),
                        additionalData: new TextEncoder().encode(
                            row.payload_fingerprint,
                        ),
                    },
                    key,
                    bytes.slice(12),
                );
                text = new TextDecoder("utf-8", { fatal: true }).decode(data);
            }
            const parts = appeal
                ? ["appeal", item.target_type, item.public_id, text]
                : [
                      "report",
                      item.target_type,
                      item.public_id,
                      item.channel,
                      row.reason_code,
                      text,
                  ];
            if (
                (await recoveryHash(c, JSON.stringify(parts))) !==
                row.payload_fingerprint
            )
                throw Error("Case evidence unavailable");
            return { text, reason: row.reason_code, created: row.created_at };
        }),
    );
}
async function detail(ctx: Context) {
    const { c, l, staff, kind, id, base, back } = ctx;
    const db = c.env.DB,
        t = l.moderation,
        reports = kind === "report_group",
        params = new URL(c.req.url).searchParams;
    const page = params.get("submissions_page") ?? "1";
    if (
        !validPage(page) ||
        params.getAll("submissions_page").length > 1 ||
        (!reports && page !== "1")
    )
        return c.notFound();
    const scope = caseSql(ctx),
        limit = settings.historySize;
    const submissions = reports
        ? db
              .prepare(
                  "SELECT h.reason_code,h.encrypted_details,h.payload_fingerprint,h.created_at," +
                      reportIdentity +
                      " AS identity,count(*) OVER() total FROM reader_report_submissions h " +
                      "WHERE EXISTS(SELECT 1" +
                      scope.sql +
                      " AND NOT " +
                      unavailable +
                      " AND h.story=g.story AND h.target_id=g.target_id AND h.target_type=g.target_type AND h.channel=g.channel) ORDER BY h.created_at,h.id LIMIT ? OFFSET ?",
              )
              .bind(...scope.args, limit, (Number(page) - 1) * limit)
        : db
              .prepare(
                  "SELECT g.encrypted_details,g.payload_fingerprint,g.created_at,NULL reason_code,1 total" +
                      scope.sql +
                      " AND NOT " +
                      unavailable,
              )
              .bind(...scope.args);
    const [target, evidence] = await db.batch([
        db.prepare(projection(kind) + scope.sql).bind(...scope.args),
        submissions,
    ]);
    const item = target?.results[0] as Details | undefined,
        rows = (evidence?.results ?? []) as Submission[];
    if (!item || (Number(page) > 1 && !rows.length)) return c.notFound();
    const entries = item.unavailable
        ? []
        : await messages(ctx, item, rows).catch(() => null);
    if (!entries) return c.text(l.write.validation_refresh, 409);
    const title = reports ? t.open_report : t.open_appeal;
    const labels: Record<string, string> = t;
    const csrf = csrfToken(c),
        link = base + "/" + id,
        fields = backQuery(back);
    const hidden: Record<string, string> = {
        _token: csrf,
        idempotency_key: requestKey(),
        revision_id: item.revision,
        expected_parent_lock_version: String(item.parent_version),
        expected_target_lock_version: String(item.target_version),
        [reports
            ? "expected_group_lock_version"
            : "expected_appeal_lock_version"]: String(item.lock_version),
    };
    const href = (n: number) => {
        const p = new URLSearchParams(fields);
        p.set("submissions_page", String(n));
        return link + query(p) + "#report-submissions";
    };
    const reasons = [
        ...(reports && !item.unavailable ? ["no_violation"] : []),
        ...settings.reasons.hide,
    ];
    const choices = item.unavailable
        ? [["close", l.staffflow.close]]
        : reports
          ? [
                ["dismiss", t.dismiss_report],
                item.visible
                    ? ["hide", t.hide_reported_content]
                    : ["close", l.staffflow.close],
            ]
          : item.superseded
            ? [["close", l.staffflow.close]]
            : [
                  ["uphold", t.uphold_appeal],
                  ["restore", t.restore_appealed_content],
              ];
    const state =
        (
            {
                public: t.state_public,
                hidden: t.state_hidden,
                withdrawn: t.state_withdrawn,
            } as Record<string, string>
        )[item.target_state] ?? t.state_closed;
    return c.html(
        <StaffPage l={l} title={title} csrf={csrf} staff={staff}>
            <a href={base + query(back)}>
                {reports ? t.reports_queue : t.appeals_queue}
            </a>
            {item.status === "pending" && !item.unavailable && (
                <Assignment
                    l={l}
                    staff={staff}
                    kind={kind}
                    id={id}
                    assignee={item.staff_assignee_id}
                    name={item.assignee_name}
                    csrf={csrf}
                />
            )}
            <div class="moderation-detail-grid">
                <div class="moderation-content-column">
                    <div class="moderation-card-meta">
                        {deadline(l, item, c.get("now"))}
                        {reports && (
                            <span>
                                {t.report_count} · {item.report_count}
                            </span>
                        )}
                    </div>
                    <article class="moderation-story">
                        <div class="moderation-story-label">
                            {t.state} · {state}
                        </div>
                        {item.last_decision && (
                            <p class="moderation-card-meta">
                                <strong>{l.staffflow.last}</strong>
                                <span>
                                    {
                                        labels[
                                            item.last_decision.replace(
                                                "_comment",
                                                "",
                                            )
                                        ]
                                    }
                                </span>
                                {item.last_reason && (
                                    <span>
                                        {labels["reason_" + item.last_reason]}
                                    </span>
                                )}
                                {item.last_at && format(l, item.last_at)}
                            </p>
                        )}
                        <h2>
                            <bdi lang={item.locale}>
                                {item.target_type === "comment"
                                    ? l.report.target_comment
                                    : item.title || t.untitled}
                            </bdi>
                        </h2>
                        {item.byline && (
                            <p class="moderation-card-meta">
                                {l.staffflow.byline} · <bdi>{item.byline}</bdi>
                            </p>
                        )}
                        <div class="confession-body" lang={item.locale}>
                            {item.content?.split("\n").map((line, i) => (
                                <>
                                    {i > 0 && <br />}
                                    {line}
                                </>
                            ))}
                        </div>
                    </article>
                    <section
                        aria-labelledby="report-submissions"
                        class="moderation-submissions"
                    >
                        <h2 id="report-submissions">
                            {reports
                                ? t.report_submissions
                                : l.report.appeal_details}
                        </h2>
                        {entries.map((entry) => (
                            <article class="moderation-submission">
                                {entry.reason && item.channel && (
                                    <strong>
                                        {
                                            (
                                                l.report.reasons[
                                                    item.channel
                                                ] as Record<string, string>
                                            )[entry.reason]
                                        }
                                    </strong>
                                )}
                                {format(l, entry.created)}
                                {entry.text === null && (
                                    <p class="muted">
                                        {t.report_details_expired}
                                    </p>
                                )}
                                {entry.text && (
                                    <p>
                                        <bdi>{entry.text}</bdi>
                                    </p>
                                )}
                            </article>
                        ))}
                        {!entries.length && <p class="muted">—</p>}
                        <Pagination
                            l={l}
                            page={Number(page)}
                            last={Math.ceil((rows[0]?.total ?? 0) / limit)}
                            href={href}
                        />
                    </section>
                </div>
                <section
                    class="moderation-decision-panel"
                    aria-labelledby="decision-heading"
                >
                    <h2 id="decision-heading">{t.decision}</h2>
                    {item.status === "pending" ? (
                        <form
                            class="moderation-decision-form"
                            method="post"
                            action={link + "/decision" + query(fields)}
                        >
                            {Object.entries(hidden).map(([name, value]) => (
                                <input
                                    type="hidden"
                                    name={name}
                                    value={value}
                                    autocomplete="off"
                                />
                            ))}
                            <div class="form-field">
                                <label for="reason_code">{t.reason_code}</label>
                                <select
                                    id="reason_code"
                                    name="reason_code"
                                    required
                                >
                                    <option value="">—</option>
                                    {reasons.map((key) => (
                                        <option value={key}>
                                            {labels["reason_" + key]}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div class="moderation-actions moderation-decision-actions">
                                {choices.map(([key, label], i) => (
                                    <button
                                        class={
                                            "button " +
                                            (i === 0 && choices.length > 1
                                                ? "button-secondary"
                                                : "button-primary")
                                        }
                                        type="submit"
                                        name="decision"
                                        value={key}
                                    >
                                        {label}
                                    </button>
                                ))}
                            </div>
                        </form>
                    ) : (
                        <p role="status">{t.state_closed}</p>
                    )}
                </section>
            </div>
        </StaffPage>,
    );
}

async function decision(ctx: Context) {
    const { c, l, staff, kind, id, base, back } = ctx,
        reports = kind === "report_group";
    const db = c.env.DB,
        scope = caseSql(ctx);
    const values: Record<string, string> = Object.create(null);
    for (const [k, v] of await c.req.formData()) {
        if (
            typeof v !== "string" ||
            !/^[_a-z]+$/.test(k) ||
            Object.hasOwn(values, k)
        )
            return c.body(null, 422);
        values[k] = v;
    }
    const action = values.decision ?? "",
        reason = values.reason_code ?? "",
        token = values.idempotency_key;
    const expected =
        values[
            reports
                ? "expected_group_lock_version"
                : "expected_appeal_lock_version"
        ] ?? "";
    const parent = values.expected_parent_lock_version ?? "",
        target = values.expected_target_lock_version ?? "",
        edition = values.revision_id ?? "";
    if (
        !validKey(token) ||
        ![expected, parent].every(numberId) ||
        !(target === "0" || numberId(target)) ||
        !(edition === "0" || numberId(edition)) ||
        !(
            reports
                ? ["dismiss", "hide", "close"]
                : ["uphold", "restore", "close"]
        ).includes(action) ||
        (action === "dismiss"
            ? reason !== "no_violation"
            : !settings.reasons.hide.includes(reason))
    )
        return c.text(l.staffflow.reason, 422);
    const command = await recoveryHash(
        c,
        JSON.stringify(["staff-case", kind, staff.id, token]),
    );
    const fingerprint = await recoveryHash(
        c,
        JSON.stringify([id, expected, parent, target, edition, action, reason]),
    );
    const changesVisibility = action === "hide" || action === "restore";
    const conditions = [
        "g.status='pending'",
        "g.lock_version=?",
        "s.version=?",
        "(" + version + ")=CAST(? AS INTEGER)",
        "CAST(" + revision + " AS TEXT)=?",
    ];
    const args = [...scope.args, expected, parent, target, edition];
    if (action !== "close") conditions.push("NOT " + unavailable);
    if (reports) {
        if (action === "close")
            conditions.push(
                "(" +
                    unavailable +
                    " OR NOT coalesce(" +
                    targetVisible +
                    ",0))",
            );
        if (action === "hide") conditions.push(targetVisible, canRestore);
    } else {
        conditions.push(
            independent,
            action === "close"
                ? "(" + unavailable + " OR NOT coalesce(" + currentHide + ",0))"
                : currentHide,
        );
        args.push(staff.id, staff.id);
        if (action === "restore") conditions.push(canRestore);
    }
    if (changesVisibility)
        conditions.push(
            "NOT EXISTS(SELECT 1 FROM moderation_decisions prior WHERE prior.target_type=g.target_type AND prior.target_id=g.target_id AND prior.resulting_lock_version>=(" +
                version +
                ")+1)",
        );
    // A fresh command is the sole cause of all case, target and audit writes.
    // Trigger effects roll back with the reservation on a failed version fence.
    const accept = db
        .prepare(
            "INSERT INTO staff_case_commands(command,fingerprint,actor,kind,case_id,case_version,target_type,target_id,target_version,story,parent_version,revision,decision,reason,created_at) " +
                "SELECT ?,?,?,?," +
                head(kind) +
                ",g.lock_version,g.target_type,g.target_id," +
                version +
                ",g.story,s.version," +
                revision +
                ",?,?,clock.stamp" +
                scope.sql +
                " AND " +
                conditions.join(" AND ") +
                " ON CONFLICT DO NOTHING",
        )
        .bind(command, fingerprint, staff.id, kind, action, reason, ...args);
    const recorded = db
        .prepare(
            "SELECT (SELECT fingerprint FROM staff_case_commands WHERE command=? AND actor=?) receipt" +
                scope.sql,
        )
        .bind(command, staff.id, ...scope.args);
    const [, , state] = await db.batch<{ receipt: string | null }>([
        accept,
        audit(
            c,
            staff.id,
            action + (reports ? "_report" : "_appeal"),
            kind + ":" + id,
        ),
        recorded,
    ]);
    const row = state?.results[0];
    if (!row) return c.notFound();
    if (row.receipt !== fingerprint)
        return c.text(l.write.validation_refresh, 409);
    setCookie(c, notice, kind, { ...options, maxAge: 60 });
    return c.redirect(base + query(back), 303);
}

for (const kind of ["report_group", "appeal"] as const) {
    const path =
        "/:locale/moderation/" +
        (kind === "report_group" ? "reports" : "appeals");
    staffCases.get(path, async (c) => {
        const ctx = await context(c, kind);
        return ctx ? list(ctx) : c.notFound();
    });
    staffCases.get(path + "/:id", async (c) => {
        const ctx = await context(c, kind);
        return ctx ? detail(ctx) : c.notFound();
    });
    staffCases.post(path + "/:id/decision", async (c) => {
        const ctx = await context(c, kind);
        return ctx ? decision(ctx) : c.notFound();
    });
}
