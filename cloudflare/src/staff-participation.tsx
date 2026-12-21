import { Hono } from "hono";
import catalog from "../.generated/catalog.json";
import { lang, languages, type Language } from "./data";
import type { ReaderApp, ReaderContext as Context } from "./grants";
import { csrfToken, recoveryHash } from "./session";
import { requestKey, validKey } from "./support";
import { Pagination } from "./search-page";
import {
    activeAdminSql,
    activeStaffSql,
    currentStaff,
    type Staff,
} from "./staff-auth";
import { audit } from "./staff-effects";
import { StaffPage } from "./staff-shell";

export const staffParticipation = new Hono<ReaderApp>();
const base = "/:locale/moderation/participation";
const types = ["comment", "response", "continuation"] as const;
const states = ["pending", "public", "hidden"] as const;
const actions = ["approve", "reject", "hide", "restore"] as const;
type Kind = (typeof types)[number];
type State = (typeof states)[number];
type Action = (typeof actions)[number];
const path = (l: Language) => "/" + l.segment + "/moderation/participation";
const epoch = () => Math.floor(Date.now() / 1000);
const limit = catalog.staff.historySize;
const number = (n?: string) =>
    n && /^[1-9]\d*$/.test(n) && Number.isSafeInteger(+n) ? +n : 0;
const filters = {
    comment: "comments",
    response: "author_responses",
    continuation: "continuations",
} as const;
type Query = {
    type: Kind;
    state: State;
    language?: string;
    target?: string;
    page: number;
};
type Item = {
    id: number;
    revision: number;
    version: number;
    story: number;
    parent: number | null;
    byline: string | null;
    submitted: string;
    published: string | null;
    body: string;
    locale: string;
    title: string;
    public_id: string;
    storyVersion: number;
    source: string | null;
    sourceStatus: string | null;
    total: number;
};

function query(c: Context, staff: Staff, back = false): Query | undefined {
    const params = new URL(c.req.url).searchParams;
    const fields: Record<string, string> = Object.create(null);
    for (const item of ["type", "state", "language", "target", "page"]) {
        const key = back ? "back[" + item + "]" : item;
        const values = params.getAll(key);
        if (values.length > 1) return;
        if (values.length) fields[item] = values[0]!;
    }
    const type = (fields.type ?? "comment") as Kind;
    const state = (fields.state ?? "pending") as State;
    const page = number(fields.page ?? "1");
    if (
        !types.includes(type) ||
        !states.includes(state) ||
        !page ||
        page > 1_000_000 ||
        (fields.target !== undefined && !number(fields.target)) ||
        (fields.language && !staff.locales.includes(fields.language))
    )
        return;
    return {
        type,
        state,
        language: fields.language || undefined,
        target: back ? undefined : fields.target,
        page,
    };
}
function parameters(q: Query, back = false) {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) {
        if (!v || (k === "page" && v === 1) || (back && k === "target"))
            continue;
        p.set(back ? "back[" + k + "]" : k, String(v));
    }
    return p.toString();
}

// Both listing and mutation need a currently visible story and a live grant
// for its content language. A hidden child is readable only as a staff case.
function permission(staff: Staff, language?: string) {
    const locales = language ? [language] : staff.locales;
    const check = staff.admin ? activeAdminSql : activeStaffSql;
    return {
        sql:
            "s.locale IN (" +
            locales.map(() => "?").join(",") +
            ") AND ? IN (" +
            check +
            ")" +
            (staff.admin
                ? ""
                : " AND EXISTS(SELECT 1 FROM staff_grants g WHERE g.user_id=? AND g.active=1 AND g.revoked_at IS NULL AND g.role='moderator' AND g.locale=s.locale)"),
        args: [
            ...locales,
            staff.id,
            staff.session,
            epoch(),
            ...(staff.admin ? [] : [staff.id]),
        ],
    };
}
const source =
    " FROM staff_participation_items p CROSS JOIN stories s ON s.id=p.story LEFT JOIN reader_comments m ON m.id=p.parent AND m.story=s.id ";
const visibleParent =
    "m.status='public' AND m.approved=1 AND m.published_at<=?";
function eligible(c: Context, staff: Staff, q: Query, write = false) {
    const grant = permission(staff, q.language);
    const hidden = !write && q.state === "hidden" && q.type === "comment";
    const now = c.get("now");
    return {
        sql:
            source +
            "WHERE s.status='public' AND s.approved=1 AND s.deleted_at IS NULL AND s.published_at<=? " +
            "AND p.kind=? AND p.status=? AND (p.status='pending' OR p.published<=?) " +
            "AND (p.parent IS NULL OR (" +
            visibleParent +
            ")" +
            (hidden ? " OR m.status='hidden'" : "") +
            ") " +
            "AND (p.kind!='comment' OR p.parent IS NULL OR m.parent IS NULL) " +
            "AND " +
            grant.sql +
            (q.target ? " AND p.id=?" : ""),
        args: [
            now,
            q.type,
            q.state,
            now,
            now,
            ...grant.args,
            ...(q.target ? [number(q.target)] : []),
        ],
    };
}
async function page(c: Context, staff: Staff, l: Language, q: Query) {
    const filter = eligible(c, staff, q);
    const order =
        q.state === "pending"
            ? "p.submitted,p.id"
            : "p.published DESC,p.id DESC";
    const { results } = await c.env.DB.prepare(
        "SELECT p.id,p.revision,p.version,p.story,p.parent,p.byline,p.submitted,p.published,p.body," +
            "s.locale,s.public_id,s.title,s.version AS storyVersion,m.status AS sourceStatus,COALESCE(m.approved_body,m.body) AS source," +
            "COUNT(*) OVER() AS total" +
            filter.sql +
            " ORDER BY " +
            order +
            " LIMIT ? OFFSET ?",
    )
        .bind(...filter.args, limit, (q.page - 1) * limit)
        .all<Item>();
    if (q.page > 1 && !results.length) return c.notFound();
    const total = results[0]?.total ?? 0;
    const last = Math.max(1, Math.ceil(total / limit));
    const csrf = csrfToken(c);
    const title = l.moderation.participation_queue;
    const labels: Record<string, string> = l.moderation;
    const heading =
        (q.state === "pending"
            ? "pending"
            : q.state === "hidden"
              ? "hidden"
              : "visible") +
        "_" +
        filters[q.type];
    const current = path(l);
    const list = (page: number) => current + "?" + parameters({ ...q, page });
    const t = l.moderation;
    const subheading = {
        pending: t.state_review,
        public: t.state_public,
        hidden: t.state_hidden,
    };
    const choices: Action[] =
        q.state === "pending"
            ? ["approve", "reject"]
            : q.state === "public"
              ? ["hide"]
              : ["restore"];
    const lines = (text: string) =>
        text.split("\n").map((line, i) => (
            <>
                {i > 0 && <br />}
                {line}
            </>
        ));
    const card = (item: Item) => {
        const content = languages.find((opt) => opt.code === item.locale)!;
        const parent = "/" + content.segment + "/confession/" + item.public_id;
        const url =
            current +
            "/" +
            q.type +
            "/" +
            item.id +
            "/decision?" +
            parameters(q, true);
        return (
            <article class="participation-card" id={"case-" + item.id}>
                <div class="moderation-card-meta">
                    <span class="moderation-pill">{content.native}</span>
                    <time
                        datetime={item.submitted ?? item.published ?? undefined}
                    >
                        {item.submitted ?? item.published}
                    </time>
                    {item.byline && <bdi>{item.byline}</bdi>}
                </div>
                <p>
                    {t.public_parent} ·{" "}
                    <a href={parent}>
                        <bdi>{item.title || t.untitled}</bdi>
                    </a>
                </p>
                {item.source && (
                    <blockquote class="comment-context">
                        <strong>{l.panel.comment}</strong>
                        <div class="confession-body" dir="auto">
                            {lines(item.source)}
                        </div>
                    </blockquote>
                )}
                <div class="confession-body" dir="auto">
                    {lines(item.body)}
                </div>
                {item.parent && item.sourceStatus !== "public" ? (
                    <p>
                        {l.panel.parent_hidden}{" "}
                        <a
                            href={
                                current +
                                "?type=comment&state=hidden&target=" +
                                item.parent
                            }
                        >
                            {l.panel.comment}
                        </a>
                    </p>
                ) : (
                    <div class="moderation-actions panel-actions">
                        {choices.map((choice) => {
                            const positive =
                                choice === "approve" || choice === "restore";
                            const reasonId = "reason-" + q.type + "-" + item.id;
                            const form = (
                                <form
                                    class="moderation-decision-form"
                                    method="post"
                                    action={url}
                                >
                                    <input
                                        type="hidden"
                                        name="_token"
                                        value={csrf}
                                    />
                                    <input
                                        type="hidden"
                                        name="revision_id"
                                        value={item.revision}
                                    />
                                    <input
                                        type="hidden"
                                        name="expected_lock_version"
                                        value={item.version}
                                    />
                                    <input
                                        type="hidden"
                                        name="expected_parent_lock_version"
                                        value={item.storyVersion}
                                    />
                                    <input
                                        type="hidden"
                                        name="idempotency_key"
                                        value={requestKey()}
                                    />
                                    {positive ? (
                                        <input
                                            type="hidden"
                                            name="reason_code"
                                            value="acceptable"
                                        />
                                    ) : (
                                        <label
                                            class="form-field"
                                            for={reasonId}
                                        >
                                            {t.reason_code}
                                            <select
                                                name="reason_code"
                                                id={reasonId}
                                                required
                                            >
                                                <option value="">—</option>
                                                {catalog.staff.reasons[
                                                    choice
                                                ].map((code) => (
                                                    <option value={code}>
                                                        {
                                                            labels[
                                                                "reason_" + code
                                                            ]
                                                        }
                                                    </option>
                                                ))}
                                            </select>
                                        </label>
                                    )}
                                    <button
                                        class={
                                            "button " +
                                            (positive
                                                ? "button-primary"
                                                : "button-secondary")
                                        }
                                        type="submit"
                                        name="decision"
                                        value={choice}
                                    >
                                        {t[choice]}
                                    </button>
                                </form>
                            );
                            return positive ? (
                                form
                            ) : (
                                <details class="workspace-inline-details">
                                    <summary>{t[choice]}</summary>
                                    {form}
                                </details>
                            );
                        })}
                    </div>
                )}
            </article>
        );
    };
    return c.html(
        <StaffPage l={l} title={title} staff={staff} csrf={csrf}>
            {q.target && (
                <a
                    href={
                        current +
                        "?" +
                        parameters({ ...q, target: undefined, page: 1 })
                    }
                >
                    {t.back_to_queue}
                </a>
            )}
            <form
                method="get"
                action={current}
                class="moderation-filters workspace-toolbar"
            >
                <label class="form-field" for="type">
                    {l.panel.type}
                    <select id="type" name="type">
                        {types.map((type) => (
                            <option value={type} selected={q.type === type}>
                                {l.panel[type]}
                            </option>
                        ))}
                    </select>
                </label>
                <label class="form-field" for="state">
                    {t.state}
                    <select id="state" name="state">
                        {states.map((state) => (
                            <option value={state} selected={q.state === state}>
                                {subheading[state]}
                            </option>
                        ))}
                    </select>
                </label>
                {staff.locales.length > 1 && (
                    <label class="form-field" for="language">
                        {t.target_language}
                        <select id="language" name="language">
                            <option value="">{t.all_languages}</option>
                            {languages
                                .filter((opt) =>
                                    staff.locales.includes(opt.code),
                                )
                                .map((opt) => (
                                    <option
                                        value={opt.code}
                                        selected={opt.code === q.language}
                                    >
                                        {opt.native}
                                    </option>
                                ))}
                        </select>
                    </label>
                )}
                <button class="button button-secondary" type="submit">
                    {t.workspace_filter}
                </button>
            </form>
            <h2 id={heading}>
                {labels[heading]} · {total}
            </h2>
            <div class="moderation-list moderation-participation-section">
                {results.map(card)}
                {!results.length && <p>{t.workspace_empty}</p>}
            </div>
            <Pagination l={l} page={q.page} last={last} href={list} />
        </StaffPage>,
    );
}
staffParticipation.get(base, async (c) => {
    const staff = await currentStaff(c);
    const l = lang(c.req.param("locale"));
    const q = staff && query(c, staff);
    if (!staff || !l || !q || !staff.locales.length) return c.notFound();
    return page(c, staff, l, q);
});
async function decide(
    c: Context,
    l: Language,
    staff: Staff,
    kind: Kind,
    id: number,
) {
    const fields: Record<string, string> = Object.create(null);
    try {
        for (const [key, value] of await c.req.formData()) {
            if (
                typeof value !== "string" ||
                Object.hasOwn(fields, key) ||
                !/^[_a-z]+$/.test(key) ||
                value.includes("\0")
            )
                return c.text(l.validation.in, 422);
            fields[key] = value;
        }
    } catch {
        return c.text(l.validation.in, 422);
    }
    const action = fields.decision as Action;
    const expected = number(fields.expected_lock_version);
    const parent = number(fields.expected_parent_lock_version);
    const revision = number(fields.revision_id);
    const reason = fields.reason_code ?? "";
    if (
        !actions.includes(action) ||
        !catalog.staff.reasons[action].includes(reason) ||
        !validKey(fields.idempotency_key) ||
        !expected ||
        !parent ||
        !revision
    )
        return c.text(l.staffflow.reason, 422);
    const state =
        action === "hide"
            ? "public"
            : action === "restore"
              ? "hidden"
              : "pending";
    const queryBack = query(c, staff, true);
    if (!queryBack) return c.notFound();
    const back = {
        ...queryBack,
        type: kind,
        state: new URL(c.req.url).searchParams.has("back[state]")
            ? queryBack.state
            : state,
    } as Query;
    const db = c.env.DB;
    const now = c.get("now");
    const command = await recoveryHash(
        c,
        "staff-participation|" +
            staff.id +
            "|" +
            kind +
            "|" +
            fields.idempotency_key,
    );
    const fingerprint = await recoveryHash(
        c,
        JSON.stringify([kind, id, revision, expected, parent, action, reason]),
    );
    const nonce = crypto.randomUUID();
    const filter = eligible(
        c,
        staff,
        { type: kind, state, target: String(id), page: 1 },
        true,
    );
    const table =
        kind === "continuation" ? "reader_continuations" : "reader_comments";
    const check = permission(staff);
    const visibleToActor =
        " FROM " +
        table +
        " x JOIN stories s ON s.id=x.story WHERE x.id=? AND " +
        check.sql;
    // A version mismatch or a revoked grant cannot create a receipt. Each
    // dependent write must see this attempt's private nonce in the same batch.
    const statements = [
        db
            .prepare(
                "INSERT INTO staff_participation_commands(command,fingerprint,nonce,actor,story,kind,target_id,revision,expected,parent_expected,decision,reason,created_at) " +
                    "SELECT ?,?,?,?,s.id,p.kind,p.id,p.revision,p.version,s.version,?,?,?" +
                    filter.sql +
                    " AND p.revision=? AND p.version=? AND s.version=? ON CONFLICT DO NOTHING RETURNING story",
            )
            .bind(
                command,
                fingerprint,
                nonce,
                staff.id,
                action,
                reason,
                now,
                ...filter.args,
                revision,
                expected,
                parent,
            ),
        audit(c, staff.id, action + "_" + kind, kind + ":" + id),
    ];
    const append = (sql: string, ...args: (string | number)[]) =>
        statements.push(
            db
                .prepare(
                    sql +
                        " AND EXISTS(SELECT 1 FROM staff_participation_commands WHERE nonce=?)",
                )
                .bind(...args, nonce),
        );
    const next =
        action === "hide"
            ? "hidden"
            : action === "reject"
              ? "rejected"
              : "public";
    const publish = next === "public";
    if (kind === "response") {
        // Here a response is addressed by its comment, with the exact pending
        // revision selected separately. Imported projections may have no row.
        append(
            "UPDATE reader_response_revisions SET status=?,published_at=CASE WHEN ? THEN ? ELSE published_at END " +
                "WHERE id=? AND comment=? AND status=?",
            publish ? "approved" : next,
            Number(action === "approve"),
            now,
            revision,
            id,
            state === "public" ? "approved" : state,
        );
        append(
            "UPDATE reader_comments SET response_version=response_version+1,response_approved=?," +
                "response_snapshot=CASE WHEN ? THEN response ELSE NULL END," +
                "response=CASE WHEN ? THEN COALESCE((SELECT body FROM reader_response_revisions WHERE comment=? AND id=? AND status='approved'),response_snapshot) ELSE NULL END " +
                "WHERE id=?",
            Number(publish),
            Number(action === "hide"),
            Number(publish),
            id,
            revision,
            id,
        );
    } else {
        const hideContinuation = kind === "continuation" && action === "hide";
        const hideComment = kind === "comment" && action === "hide";
        // The comment hide trigger snapshots the approved text, clears the
        // projection and suppresses children without automatically restoring them.
        append(
            "UPDATE " +
                table +
                " SET status=?,version=version+1," +
                "published_at=CASE WHEN ? THEN ? ELSE published_at END," +
                "approved=CASE WHEN ? THEN approved ELSE ? END," +
                "approved_body=CASE WHEN ? THEN body ELSE approved_body END," +
                "body=CASE WHEN ? THEN '' WHEN ? THEN COALESCE(approved_body,body) ELSE body END WHERE id=?",
            next,
            Number(action === "approve"),
            now,
            Number(hideComment),
            Number(publish),
            Number(hideContinuation),
            Number(hideContinuation),
            Number(action === "restore"),
            id,
        );
        if (kind === "comment" && (action === "hide" || action === "restore"))
            append(
                "INSERT INTO moderation_decisions(target_type,target_id,story,decision,resulting_lock_version,created_at) " +
                    "SELECT 'comment',id,story,?,version,? FROM reader_comments WHERE id=?",
                action + "_comment",
                now,
                id,
            );
    }
    const series = kind === "continuation" && action !== "reject";
    statements.push(
        db
            .prepare(
                "UPDATE stories SET version=version+1" +
                    (series ? ",public_updated_at=?" : "") +
                    " WHERE id=(SELECT story FROM staff_participation_commands WHERE nonce=?)",
            )
            .bind(...(series ? [now] : []), nonce),
    );
    if (series)
        append(
            "INSERT INTO effects(kind,event_key,story) SELECT 'update_continuation',public_id||':'||version,id FROM stories WHERE id=(SELECT story FROM staff_participation_commands WHERE nonce=?)",
            nonce,
        );
    const batch = await db.batch([
        ...statements,
        db
            .prepare(
                "SELECT (SELECT fingerprint FROM staff_participation_commands WHERE command=?) AS receipt" +
                    visibleToActor,
            )
            .bind(command, id, ...check.args),
    ]);
    const outcome = batch.at(-1)?.results[0] as
        { receipt: string | null } | undefined;
    if (!outcome) return c.notFound();
    if (outcome.receipt !== fingerprint)
        return c.text(l.write.validation_refresh, 409);
    // If the last item moved out of a filtered page, return to the last
    // remaining page. Never forward unvalidated back parameters.
    if (back.page > 1) {
        const remaining = eligible(c, staff, back);
        const total = await db
            .prepare("SELECT count(*) AS n" + remaining.sql)
            .bind(...remaining.args)
            .first<number>("n");
        back.page = Math.min(
            back.page,
            Math.max(1, Math.ceil((total ?? 0) / limit)),
        );
    }
    return c.redirect(path(l) + "?" + parameters(back), 303);
}
staffParticipation.post(base + "/:type/:id/decision", async (c) => {
    const l = lang(c.req.param("locale") ?? "");
    const staff = await currentStaff(c);
    const kind = c.req.param("type") as Kind;
    const id = number(c.req.param("id"));
    if (!staff || !l || !types.includes(kind) || !id || !staff.locales.length)
        return c.notFound();
    return decide(c, l, staff, kind, id);
});
