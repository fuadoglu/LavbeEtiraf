import { feedReviewSql } from "./ads-check";
import { Hono } from "hono";
import catalog from "../.generated/catalog.json";
import { lang, languages, type Language } from "./data";
import type { ReaderApp, ReaderContext as Context } from "./grants";
import { csrfToken, digest, recoveryHash } from "./session";
import { requestKey, validKey } from "./support";
import { fold } from "./search";
import {
    activeAdminSql,
    activeStaffSql,
    currentStaff,
    freshAdminSql,
    type Staff,
} from "./staff-auth";
import { StaffPage } from "./staff-shell";
import { audit } from "./staff-effects";
import { Assignment, queueBack } from "./staff-queue";
import { classify, normalizeStory } from "./staff-subtopics";

export const staffStories = new Hono<ReaderApp>();
const base = "/:locale/moderation/confessions/:id";
const config = catalog.staff;
const decisions = config.reasons;
type Action = keyof typeof decisions;
type Fields = Record<string, string>;
type Story = {
    id: number;
    public_id: string;
    deleted_at: string | null;
    author_alias: string | null;
    locale: string;
    status: string;
    approved: number;
    ever_public: number;
    published_at: string | null;
    reviews_open: number;
    visibility_version: number;
    origin: string;
    feed_review: number;
    title: string;
    body: string;
    author_display_name: string | null;
    category_key: string;
    subtopic: string | null;
    version: number;
    republish_requested_at: string | null;
    public_revision: number | null;
    public_before_hide: number;
    staff_assignee_id: string | null;
    staff_assignee_name: string | null;
    subtopic_override: string | null;
    subtopic_version: number;
    ad_decision: "pending" | "approved" | "rejected";
    lastRevision: number;
    pendingRevision: number | null;
    approvedRevision: number | null;
};
type Revision = Pick<
    Story,
    "title" | "body" | "author_display_name" | "status"
> & {
    revision: number;
    category_key: string | null;
    subtopic_key: string | null;
};
type Scope = {
    c: Context;
    l: Language;
    staff: Staff;
    s: Story;
    path: string;
    back: string;
    query: string;
};
const language = (code: string) => languages.find((l) => l.code === code);
const unix = () => Math.floor(Date.now() / 1000);
const integer = (n?: string) =>
    n && /^[1-9]\d*$/.test(n) && Number.isSafeInteger(+n) ? +n : 0;
const selection = (s: Story) => s.subtopic_override ?? "auto";
const first = (s: Story) =>
    s.status === "unpublished" && !s.ever_public && !s.public_revision;
const live = (s: Story, now: string) =>
    s.status === "public" &&
    s.approved &&
    s.published_at &&
    s.published_at <= now;
const editable = (s: Story, r: Revision) =>
    r.status === "pending" &&
    s.pendingRevision === r.revision &&
    (s.status === "public" ||
        s.status === "unpublished" ||
        (s.status === "withdrawn" && !!s.republish_requested_at));
// Earlier synthetic snapshots may only have a public projection. Give it an
// unoccupied revision number while this version of the story remains current.
function published(s: Story) {
    return s.approved && s.ever_public
        ? (s.public_revision ?? s.approvedRevision ?? s.lastRevision + 1)
        : null;
}
function topicToken(c: Context, s: Story) {
    return recoveryHash(
        c,
        JSON.stringify([
            "staff-subtopic",
            s.id,
            published(s),
            s.subtopic_version,
            selection(s),
            s.subtopic,
        ]),
    );
}
function permitsAds(s: Story) {
    return (
        !config.excludedAds.includes(s.locale) &&
        (!s.reviews_open || (s.origin !== "ai" && !!s.feed_review))
    );
}
async function posted(c: Context) {
    const fields: Fields = Object.create(null);
    try {
        for (const [k, value] of await c.req.formData()) {
            if (
                typeof value !== "string" ||
                !/^[_a-z]+$/.test(k) ||
                Object.hasOwn(fields, k) ||
                value.includes("\0")
            )
                return;
            fields[k] = value.trim();
        }
        return fields;
    } catch {
        return;
    }
}
async function scope(c: Context): Promise<Scope | undefined> {
    const l = lang(c.req.param("locale") ?? "");
    const id = integer(c.req.param("id"));
    const staff = await currentStaff(c);
    if (!l || !id || !staff || !staff.locales.length) return;
    const scopeSql = staff.admin ? activeAdminSql : activeStaffSql;
    const liveRole = staff.admin
        ? ""
        : " AND EXISTS(SELECT 1 FROM staff_grants g WHERE g.user_id=? AND g.role='moderator' AND g.locale=s.locale AND g.active=1 AND g.revoked_at IS NULL)";
    const s = await c.env.DB.prepare(
        "SELECT s.*," +
            feedReviewSql +
            " AS feed_review,u.name AS staff_assignee_name,COALESCE((SELECT MAX(revision) FROM write_revisions r WHERE r.story=s.id),0) AS lastRevision," +
            "(SELECT MAX(revision) FROM write_revisions r WHERE r.story=s.id AND status='pending') AS pendingRevision," +
            "(SELECT MAX(revision) FROM write_revisions r WHERE r.story=s.id AND status='approved') AS approvedRevision " +
            "FROM stories s LEFT JOIN staff_users u ON u.id=s.staff_assignee_id WHERE s.id=? AND s.locale IN (" +
            staff.locales.map(() => "?").join(",") +
            ") AND ? IN (" +
            scopeSql +
            ")" +
            liveRole,
    )
        .bind(
            id,
            ...staff.locales,
            staff.id,
            staff.session,
            unix(),
            ...(staff.admin ? [] : [staff.id]),
        )
        .first<Story>();
    if (!s || !language(s.locale)) return;
    const path = "/" + l.segment + "/moderation/confessions/" + s.id;
    const back = queueBack(l, c.req.url);
    const parameters = new URL(back, c.req.url);
    const encoded = new URLSearchParams();
    for (const [name, value] of parameters.searchParams)
        encoded.set("back[" + name + "]", value);
    const position = /^#row-([1-9]\d*)$/.exec(parameters.hash)?.[1];
    if (position) encoded.set("back[position]", position);
    return {
        c,
        l,
        staff,
        s,
        path,
        back,
        query: encoded.size ? "?" + encoded : "",
    };
}
async function revision({ c, s, staff }: Scope, id: number) {
    if (id === published(s) && !s.public_revision && !s.approvedRevision)
        return {
            revision: id,
            title: s.title,
            body: s.body,
            category_key: s.category_key,
            subtopic_key: s.subtopic_override === null ? s.subtopic : null,
            author_display_name: s.author_display_name,
            status: "approved",
        };
    const check = permission(staff, [s.locale]);
    return c.env.DB.prepare(
        "SELECT r.revision,r.status,r.title,r.body,r.author_display_name,r.category_key,r.subtopic_key FROM write_revisions r JOIN stories s ON s.id=r.story " +
            "WHERE r.story=? AND r.revision=? AND s.version=? AND s.locale=? AND s.deleted_at IS NULL AND " +
            check.sql,
    )
        .bind(s.id, id, s.version, s.locale, ...check.args)
        .first<Revision>();
}
// Every mutation repeats both the grant checks and the expected state in SQL.
// The displayed interface language never grants access to the content language.
function permission(
    staff: Staff,
    locales: string[],
    mode: "normal" | "admin" | "fresh" = "normal",
) {
    const sql =
        mode === "fresh"
            ? freshAdminSql
            : mode === "admin"
              ? activeAdminSql
              : activeStaffSql;
    const checks = ["? IN (" + sql + ")"];
    const args: (string | number)[] = [staff.id, staff.session, unix()];
    if (mode === "normal")
        for (const code of new Set(locales)) {
            checks.push(
                "EXISTS(SELECT 1 FROM staff_grants WHERE user_id=? AND active=1 AND revoked_at IS NULL AND ((role='admin' AND locale='*') OR (role='moderator' AND locale=?)))",
            );
            args.push(staff.id, code);
        }
    return { sql: checks.join(" AND "), args };
}

const clean = (value: string) =>
    Array.from(
        value
            .replace(/<[^>]*>/gu, "")
            .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/gu, "")
            .trim(),
    )
        .slice(0, config.sanitizedMessage)
        .join("");
async function decide(ctx: Scope, f: Fields) {
    const { s, c, l, staff, back } = ctx;
    const db = c.env.DB;
    const id = integer(f.revision_id);
    const expected = integer(f.expected_lock_version);
    const action = f.decision as Action;
    const reason = f.reason_code ?? "";
    const declining = action === "reject" || action === "request_changes";
    const terminal = action === "terminal_delete";
    const message = clean(f.author_message ?? "");
    const internal = clean(f.internal_note ?? "");
    const category = f.category_key || null,
        child = f.subtopic_key || null;
    const locale = f.content_locale || null;
    if (
        !id ||
        !expected ||
        !validKey(f.idempotency_key) ||
        !Object.hasOwn(decisions, action) ||
        !decisions[action].includes(reason) ||
        Array.from(f.author_message ?? "").length > config.authorMessage ||
        Array.from(f.internal_note ?? "").length > config.internalNote ||
        (declining && !message) ||
        (action === "restore" && f.restore_reviewed !== "1") ||
        (terminal && f.confirm_terminal_delete !== "1") ||
        (action !== "approve" && (locale || category || child))
    )
        return c.text(l.staffflow.reason, 422);
    if (terminal && !staff.admin) return c.notFound();
    if (locale && !language(locale))
        return c.text(l.write.content_language_invalid, 422);
    const destination = locale ?? s.locale;
    if (!staff.locales.includes(destination)) return c.notFound();
    const acceptance = () => {
        if (action !== "approve" || f.next !== "1")
            return c.redirect(back, 303);
        const target = new URL(back, c.req.url);
        if ((target.searchParams.get("state") ?? "review") === "review")
            target.searchParams.set("next", "1");
        return c.redirect(target.pathname + target.search, 303);
    };
    const stale = () => c.text(l.write.validation_refresh, 409);
    const command = await recoveryHash(
        c,
        "story-decision|" + staff.id + "|" + f.idempotency_key,
    );
    const fingerprint = await recoveryHash(
        c,
        JSON.stringify([
            s.id,
            id,
            expected,
            action,
            reason,
            locale,
            category,
            child,
            message,
            internal,
        ]),
    );
    const existing = db
        .prepare(
            "SELECT fingerprint,source_locale,destination_locale FROM staff_story_commands WHERE command=? AND actor=?",
        )
        .bind(command, staff.id);
    type Receipt = {
        fingerprint: string;
        source_locale: string;
        destination_locale: string;
    };
    const replay = (row: Receipt) =>
        !staff.locales.includes(row.source_locale) ||
        !staff.locales.includes(row.destination_locale)
            ? c.notFound()
            : row.fingerprint === fingerprint
              ? acceptance()
              : stale();
    const prior = await existing.first<Receipt>();
    if (prior) return replay(prior);
    if (s.status === "deleted" || s.deleted_at) return c.notFound();
    if (expected !== s.version) return stale();
    const r = await revision(ctx, id);
    if (!r) {
        // A concurrent commit can move the version after the initial read. Return
        // the original receipt to an identical retry, or conflict to another tab.
        const [observed, receipt] = await db.batch([
            db.prepare("SELECT version FROM stories WHERE id=?").bind(s.id),
            existing,
        ]);
        const winner = receipt?.results[0] as Receipt | undefined;
        if (winner) return replay(winner);
        return (observed?.results[0] as { version: number } | undefined)
            ?.version === expected
            ? c.notFound()
            : stale();
    }
    const approval = action === "approve";
    if (approval || declining) {
        if (!editable(s, r) || (locale && !first(s))) return stale();
    } else if (terminal) {
        if (
            !["unpublished", "withdrawn", "public", "hidden"].includes(s.status)
        )
            return stale();
    } else if (
        id !== published(s) ||
        r.status !== "approved" ||
        (action === "hide"
            ? !["public", "withdrawn"].includes(s.status)
            : s.status !== "hidden")
    )
        return stale();
    const topic = category ?? r.category_key;
    const categoryInfo =
        topic && Object.hasOwn(l.categories, topic)
            ? l.categories[topic]
            : undefined;
    if (
        approval &&
        (!categoryInfo ||
            (child &&
                child !== "none" &&
                !Object.hasOwn(categoryInfo.subtopics, child)))
    )
        return c.text(l.topics.invalid, 422);
    const correcting = approval && topic !== r.category_key;
    const target = correcting ? s.lastRevision + 1 : r.revision;
    const result = terminal
        ? "deleted"
        : approval
          ? "public"
          : action === "hide"
            ? "hidden"
            : action === "restore"
              ? s.public_before_hide
                  ? "public"
                  : "withdrawn"
              : s.status;
    const now = c.get("now");
    const nonce = crypto.randomUUID();
    const permissionCheck = permission(
        staff,
        [s.locale, destination],
        terminal ? "fresh" : "normal",
    );
    const pending = approval || declining;
    // Receipt, decision audit, revision changes and public projection are all
    // committed together. Only this batch knows the random receipt nonce.
    const statements = [
        db
            .prepare(
                "INSERT INTO staff_story_commands(command,fingerprint,nonce,actor,story,revision,source_locale,destination_locale,expected,decision,reason,previous_state,result_state,internal_note_hash,author_message_hash,created_at) " +
                    "SELECT ?,?,?,?,s.id,?,s.locale,?,s.version,?,?,s.status,?,?,?,? FROM stories s WHERE s.id=? AND s.version=? AND s.status=? AND s.locale=? AND s.deleted_at IS NULL " +
                    (pending
                        ? "AND EXISTS(SELECT 1 FROM write_revisions WHERE story=s.id AND revision=? AND status='pending') "
                        : "") +
                    "AND " +
                    permissionCheck.sql +
                    " ON CONFLICT DO NOTHING RETURNING story",
            )
            .bind(
                command,
                fingerprint,
                nonce,
                staff.id,
                target,
                destination,
                action,
                reason,
                result,
                internal
                    ? await recoveryHash(c, "staff-note|" + internal)
                    : null,
                message
                    ? await recoveryHash(c, "staff-message|" + message)
                    : null,
                now,
                s.id,
                expected,
                s.status,
                s.locale,
                ...(pending ? [id] : []),
                ...permissionCheck.args,
            ),
        audit(c, staff.id, action, String(s.id)),
    ];
    const accepted =
        " AND EXISTS(SELECT 1 FROM staff_story_commands WHERE nonce=?)";
    const append = (sql: string, ...args: (string | number | null)[]) =>
        statements.push(db.prepare(sql + accepted).bind(...args, nonce));
    if (pending) {
        const status = correcting
            ? "cancelled"
            : approval
              ? "approved"
              : action === "reject"
                ? "rejected"
                : "changes_requested";
        append(
            "UPDATE write_revisions SET status=?,moderator_message=? WHERE story=? AND revision=?",
            status,
            declining ? message : null,
            s.id,
            id,
        );
        if (correcting) {
            // Correcting a category creates a separate approved revision. The
            // author's original topic belongs only to the immutable submission.
            append(
                "INSERT INTO write_revisions(story,revision,title,body,author_display_name,category_key,reviews_open,response_expectation,status,submitted_at,age_confirmed_at,submission_key_hash,payload_fingerprint) " +
                    "SELECT story,?,title,body,author_display_name,?,reviews_open,response_expectation,'approved',?,age_confirmed_at,?,? FROM write_revisions WHERE story=? AND revision=?",
                target,
                topic,
                now,
                command,
                fingerprint,
                s.id,
                id,
            );
        }
    }
    if (action === "hide" || action === "restore") {
        if (action === "hide")
            append(
                "UPDATE write_revisions SET status='cancelled' WHERE story=? AND status='pending'",
                s.id,
            );
        append(
            "INSERT INTO moderation_decisions(target_type,target_id,story,decision,resulting_lock_version,created_at) SELECT 'confession',id,id,?,version+1,? FROM stories WHERE id=?",
            action,
            now,
            s.id,
        );
    }
    const change = (sql: string, ...args: (string | number | null)[]) =>
        append(
            "UPDATE stories SET status=?,staff_assignee_id=NULL,version=version+1," +
                sql +
                " WHERE id=?",
            result,
            ...args,
            s.id,
        );
    if (approval) {
        const lang = language(destination)!;
        const chosen = correcting ? null : r.subtopic_key;
        const manual = child && child !== chosen ? child : null;
        const indexed =
            manual === "none"
                ? null
                : (manual ?? chosen ?? classify(lang, topic!, r.title, r.body));
        const normalized = normalizeStory(r.body, destination);
        change(
            "locale=?,category_key=?,subtopic=?,subtopic_override=?,subtopic_version=subtopic_version+1,public_revision=?,ever_public=1,approved=1,republish_requested_at=NULL," +
                "title=?,body=?,author_display_name=?,response_expectation=(SELECT response_expectation FROM write_revisions WHERE story=? AND revision=?)," +
                "folded_title=?,folded_body=?,content_hash=?,published_at=COALESCE(published_at,?),public_updated_at=?",
            destination,
            topic,
            indexed,
            manual,
            target,
            r.title,
            r.body,
            r.author_display_name,
            s.id,
            target,
            fold(r.title, destination),
            fold(r.body, destination),
            await digest(normalized),
            now,
            now,
        );
        if (manual)
            statements.push(audit(c, staff.id, "set_subtopic", String(s.id)));
    } else if (terminal) {
        change(
            "deleted_at=?,public_revision=NULL,public_before_hide=0,approved=0,title='',body='',author_display_name=NULL,author_alias=NULL,category_key='',subtopic=NULL,subtopic_override=NULL," +
                "folded_title='',folded_body='',content_hash='',published_at=NULL,public_updated_at=NULL,republish_requested_at=NULL,unique_read_count=0,active_supports=0,commenters=0,reviews_open=0,response_expectation=NULL",
            now,
        );
    } else if (declining) {
        change(
            "republish_requested_at=CASE WHEN ? THEN NULL ELSE republish_requested_at END",
            Number(action === "reject" && s.status === "withdrawn"),
        );
    } else {
        change(
            "public_before_hide=?,republish_requested_at=NULL",
            Number(action === "hide" && s.status === "public"),
        );
    }
    const batch = await db.batch([...statements, existing]);
    const committed = batch.at(-1)?.results[0] as Receipt | undefined;
    return committed ? replay(committed) : stale();
}

async function correct(ctx: Scope, f: Fields, ads: boolean) {
    const { s, c, l, staff, path, query } = ctx;
    const primary = published(s);
    if (!primary || !live(s, c.get("now")) || (ads && !staff.admin))
        return c.notFound();
    const stale = () => c.text(l.write.validation_refresh, 409);
    const redirect = () =>
        c.redirect(
            path + (query ? query + "&" : "?") + "revision_id=" + primary,
            303,
        );
    const check = permission(staff, [s.locale], ads ? "admin" : "normal");
    const filter =
        "id=? AND version=? AND locale=? AND status='public' AND approved=1 AND deleted_at IS NULL AND published_at<=? AND " +
        check.sql;
    const args = [s.id, s.version, s.locale, c.get("now"), ...check.args];
    const db = c.env.DB;
    let mutation: D1PreparedStatement;
    let event: string;
    if (ads) {
        if (
            !["0", "1"].includes(f.eligible ?? "") ||
            !integer(f.expected_visibility_version)
        )
            return c.text(l.validation.in, 422);
        if (
            integer(f.expected_visibility_version) !== s.visibility_version ||
            f.expected_decision !== s.ad_decision
        )
            return stale();
        const approve = f.eligible === "1";
        if (approve && !permitsAds(s)) return stale();
        const next = approve ? "approved" : "rejected";
        if (next === s.ad_decision) return redirect();
        mutation = db
            .prepare(
                "UPDATE stories SET ad_decision=? WHERE ad_decision=? AND reviews_open=? AND visibility_version=? AND " +
                    (approve
                        ? "(reviews_open=0 OR (origin!='ai' AND " +
                          feedReviewSql +
                          ")) AND "
                        : "") +
                    filter +
                    " RETURNING id",
            )
            .bind(
                next,
                s.ad_decision,
                s.reviews_open,
                s.visibility_version,
                ...args,
            );
        event = approve ? "ads_eligible" : "ads_ineligible";
    } else {
        const choice = f.selection ?? "";
        if (
            !choice ||
            choice.length > 64 ||
            !integer(f.revision_id) ||
            f.previous?.length !== 64
        )
            return c.text(l.topics.invalid, 422);
        if (
            integer(f.revision_id) !== primary ||
            f.previous !== (await topicToken(c, s))
        )
            return stale();
        const available = l.categories[s.category_key]?.subtopics;
        if (
            !available ||
            !(
                choice === "auto" ||
                choice === "none" ||
                Object.hasOwn(available, choice)
            )
        )
            return c.text(l.topics.invalid, 422);
        if (choice === selection(s)) return redirect();
        const r = await revision(ctx, primary);
        if (!r || r.status !== "approved") return stale();
        const indexed =
            choice === "auto"
                ? (r.subtopic_key ??
                  classify(
                      language(s.locale)!,
                      s.category_key,
                      s.title,
                      s.body,
                  ))
                : choice === "none"
                  ? null
                  : choice;
        mutation = db
            .prepare(
                "UPDATE stories SET subtopic=?,subtopic_override=?,subtopic_version=subtopic_version+1 WHERE subtopic_version=? AND " +
                    filter +
                    " RETURNING id",
            )
            .bind(
                indexed,
                choice === "auto" ? null : choice,
                s.subtopic_version,
                ...args,
            );
        event = "set_subtopic";
    }
    const [saved] = await db.batch([
        mutation,
        audit(c, staff.id, event, String(s.id)),
    ]);
    return saved?.results.length ? redirect() : stale();
}

staffStories.get(base, async (c) => {
    const ctx = await scope(c);
    if (!ctx || ctx.s.status === "deleted" || ctx.s.deleted_at)
        return c.notFound();
    const { s } = ctx;
    const selected = c.req.query("revision_id");
    const id =
        selected !== undefined
            ? integer(selected)
            : c.req.query("published") === "1"
              ? published(s)
              : ((s.status === "hidden" ? published(s) : s.pendingRevision) ??
                published(s) ??
                s.lastRevision);
    if (!id) return c.notFound();
    const r = await revision(ctx, id);
    if (!r) return c.notFound();
    return show(ctx, r);
});
for (const operation of ["decision", "ads", "subtopic"] as const) {
    staffStories.post(base + "/" + operation, async (c) => {
        const ctx = await scope(c);
        if (!ctx) return c.notFound();
        const fields = await posted(c);
        if (!fields) return c.text(ctx.l.validation.in, 422);
        return operation === "decision"
            ? decide(ctx, fields)
            : correct(ctx, fields, operation === "ads");
    });
}

async function show(ctx: Scope, r: Revision) {
    const { c, l, s, staff, path, query, back } = ctx;
    const t = l.moderation,
        tools = l.topic_tools,
        growth = l.growth;
    const csrf = csrfToken(c);
    const publishedId = published(s);
    const current = publishedId === r.revision && r.status === "approved";
    const reviewing = editable(s, r);
    const publicEdition = !!(current && live(s, c.get("now")));
    const hide = current && (s.status === "public" || s.status === "withdrawn");
    const restore = current && s.status === "hidden";
    const labels: Record<string, string> = l.states;
    const reasons: Record<string, string> = t;
    const topic = l.categories[r.category_key ?? ""];
    const child = (current ? s.subtopic : r.subtopic_key) ?? "";
    const action = path + "/decision" + query;
    const token = <input type="hidden" name="_token" value={csrf} />;
    const edition = (
        <>
            {token}
            <input type="hidden" name="revision_id" value={r.revision} />
        </>
    );
    const proof = () => (
        <>
            {edition}
            <input
                type="hidden"
                name="expected_lock_version"
                value={s.version}
            />
            <input type="hidden" name="idempotency_key" value={requestKey()} />
        </>
    );
    const note = (id: string) => (
        <label class="form-field" for={id}>
            {t.internal_note}
            <textarea
                id={id}
                name="internal_note"
                rows={2}
                maxlength={config.internalNote}
            ></textarea>
        </label>
    );
    const reason = (type: Action) => (
        <label class="form-field" for="reason_code">
            {t.reason_code}
            <select id="reason_code" name="reason_code" required>
                <option value="">—</option>
                {decisions[type].map((code) => (
                    <option value={code}>{reasons["reason_" + code]}</option>
                ))}
            </select>
        </label>
    );
    const subtopics = (category: string, chosen: string | null) =>
        Object.entries(l.categories[category]!.subtopics).map(
            ([key, topic]) => (
                <option value={key} selected={key === chosen}>
                    {topic.label}
                </option>
            ),
        );
    const renderText = (text: string) =>
        text.split("\n").map((line, i) => (
            <>
                {i > 0 && <br />}
                {line}
            </>
        ));
    return c.html(
        <StaffPage l={l} title={t.revision_title} staff={staff} csrf={csrf}>
            <a href={back}>{t.back_to_queue}</a>
            {reviewing && (
                <Assignment
                    l={l}
                    staff={staff}
                    csrf={csrf}
                    kind="confession"
                    id={String(s.id)}
                    assignee={s.staff_assignee_id}
                    name={s.staff_assignee_name}
                />
            )}
            <div class="moderation-detail-grid">
                <div class="moderation-content-column">
                    <dl class="moderation-facts">
                        <div>
                            <dt>{t.target_language}</dt>
                            <dd>{language(s.locale)?.native}</dd>
                        </div>
                        <div>
                            <dt>{t.topic}</dt>
                            <dd>{topic?.label ?? "—"}</dd>
                        </div>
                        {topic && child && (
                            <div>
                                <dt>{tools.label}</dt>
                                <dd>{topic.subtopics[child]?.label}</dd>
                            </div>
                        )}
                        <div>
                            <dt>{t.state}</dt>
                            <dd>{labels[current ? s.status : r.status]}</dd>
                        </div>
                    </dl>
                    <article class="moderation-story">
                        <div class="moderation-story-label">
                            {t.revision_title}
                        </div>
                        <h2>
                            <bdi>{r.title || t.untitled}</bdi>
                        </h2>
                        <p class="moderation-card-meta">
                            {l.staffflow.byline} ·{" "}
                            <bdi>{r.author_display_name || s.author_alias}</bdi>
                        </p>
                        <div class="confession-body" dir="auto">
                            {renderText(r.body)}
                        </div>
                    </article>
                    {!!publishedId && !current && (
                        <article class="moderation-story moderation-story--previous">
                            <div class="moderation-story-label">
                                {t.previous_public}
                            </div>
                            <h2>
                                <a
                                    href={
                                        path +
                                        (query ? query + "&" : "?") +
                                        "revision_id=" +
                                        publishedId
                                    }
                                >
                                    <bdi>{s.title}</bdi>
                                </a>
                            </h2>
                            <div class="confession-body" dir="auto">
                                {renderText(s.body)}
                            </div>
                        </article>
                    )}
                </div>
                <div class="moderation-content-column">
                    {reviewing && (
                        <section class="moderation-panel">
                            <h2>{t.decision}</h2>
                            <form
                                class="moderation-decision-form"
                                method="post"
                                action={action}
                                data-topic-picker=""
                            >
                                {proof()}
                                <input
                                    type="hidden"
                                    name="decision"
                                    value="approve"
                                />
                                <input
                                    type="hidden"
                                    name="reason_code"
                                    value="acceptable"
                                />
                                {first(s) && staff.locales.length > 1 && (
                                    <label
                                        class="form-field"
                                        for="content_locale"
                                    >
                                        {l.write.content_language}
                                        <select
                                            id="content_locale"
                                            name="content_locale"
                                        >
                                            {languages
                                                .filter((opt) =>
                                                    staff.locales.includes(
                                                        opt.code,
                                                    ),
                                                )
                                                .map((opt) => (
                                                    <option
                                                        value={opt.code}
                                                        selected={
                                                            s.locale ===
                                                            opt.code
                                                        }
                                                    >
                                                        {opt.native}
                                                    </option>
                                                ))}
                                        </select>
                                    </label>
                                )}
                                <label class="form-field" for="category_key">
                                    {t.topic}
                                    <select
                                        id="category_key"
                                        name="category_key"
                                        required
                                        data-topic-parent=""
                                    >
                                        <option value="">—</option>
                                        {Object.entries(l.categories).map(
                                            ([key, topic]) => (
                                                <option
                                                    value={key}
                                                    selected={
                                                        r.category_key === key
                                                    }
                                                >
                                                    {topic.label}
                                                </option>
                                            ),
                                        )}
                                    </select>
                                </label>
                                <label class="form-field" for="subtopic_key">
                                    {tools.label}
                                    <select
                                        id="subtopic_key"
                                        name="subtopic_key"
                                        data-topic-child=""
                                    >
                                        <option value="">{tools.auto}</option>
                                        <option value="none">
                                            {tools.none}
                                        </option>
                                        {Object.entries(l.categories).map(
                                            ([key, category]) => (
                                                <optgroup
                                                    label={category.label}
                                                    data-category={key}
                                                >
                                                    {subtopics(
                                                        key,
                                                        key === r.category_key
                                                            ? r.subtopic_key
                                                            : null,
                                                    )}
                                                </optgroup>
                                            ),
                                        )}
                                    </select>
                                </label>
                                {note("approve_note")}
                                <button
                                    type="submit"
                                    class="button button-primary"
                                >
                                    {t.approve}
                                </button>
                                <button
                                    class="button button-secondary"
                                    type="submit"
                                    name="next"
                                    value="1"
                                >
                                    {l.panel.next}
                                </button>
                            </form>
                            <details class="workspace-inline-details panel-reject">
                                <summary>
                                    {t.request_changes} / {t.reject}
                                </summary>
                                <form
                                    class="moderation-decision-form"
                                    method="post"
                                    action={action}
                                >
                                    {proof()}
                                    {reason("reject")}
                                    <label
                                        class="form-field"
                                        for="author_message"
                                    >
                                        {t.author_message}
                                        <textarea
                                            id="author_message"
                                            name="author_message"
                                            required
                                            rows={4}
                                            maxlength={config.authorMessage}
                                        ></textarea>
                                    </label>
                                    {note("decline_note")}
                                    {(
                                        ["request_changes", "reject"] as const
                                    ).map((key) => (
                                        <button
                                            type="submit"
                                            class="button button-secondary"
                                            name="decision"
                                            value={key}
                                        >
                                            {t[key]}
                                        </button>
                                    ))}
                                </form>
                            </details>
                        </section>
                    )}
                    {(hide || restore) && (
                        <section class="moderation-panel">
                            <h2>{t.decision}</h2>
                            <form
                                class="moderation-decision-form"
                                method="post"
                                action={action}
                            >
                                {proof()}
                                <input
                                    type="hidden"
                                    name="decision"
                                    value={hide ? "hide" : "restore"}
                                />
                                {hide ? (
                                    reason("hide")
                                ) : (
                                    <>
                                        <input
                                            type="hidden"
                                            name="reason_code"
                                            value="acceptable"
                                        />
                                        <label for="restore_reviewed">
                                            <input
                                                type="checkbox"
                                                id="restore_reviewed"
                                                name="restore_reviewed"
                                                value="1"
                                                required
                                            />
                                            {t.restore_reviewed}
                                        </label>
                                    </>
                                )}
                                {note("visibility_note")}
                                <button
                                    type="submit"
                                    class="button button-primary"
                                >
                                    {hide ? t.hide : t.restore}
                                </button>
                            </form>
                        </section>
                    )}
                    {publicEdition && topic && (
                        <section class="moderation-panel">
                            <form
                                class="moderation-decision-form"
                                method="post"
                                action={path + "/subtopic" + query}
                            >
                                {edition}
                                <input
                                    type="hidden"
                                    name="previous"
                                    value={await topicToken(c, s)}
                                />
                                <label class="form-field" for="selection">
                                    {tools.label}
                                    <select
                                        id="selection"
                                        name="selection"
                                        required
                                    >
                                        <option
                                            value="auto"
                                            selected={selection(s) === "auto"}
                                        >
                                            {r.subtopic_key
                                                ? l.topics.author_choice
                                                : tools.auto}
                                        </option>
                                        <option
                                            value="none"
                                            selected={selection(s) === "none"}
                                        >
                                            {tools.none}
                                        </option>
                                        {subtopics(
                                            s.category_key,
                                            selection(s),
                                        )}
                                    </select>
                                </label>
                                <button
                                    class="button button-secondary"
                                    type="submit"
                                >
                                    {tools.save}
                                </button>
                            </form>
                        </section>
                    )}
                    {publicEdition && staff.admin && (
                        <section class="moderation-panel">
                            <h2>{t.settings_ads}</h2>
                            <strong>{growth[s.ad_decision]}</strong>
                            {!!s.reviews_open && permitsAds(s) && (
                                <p>{l.placements.feed_only}</p>
                            )}
                            {!permitsAds(s) && (
                                <p>
                                    {config.excludedAds.includes(s.locale)
                                        ? growth.language
                                        : growth.form}
                                </p>
                            )}
                            <p class="field-description">
                                {growth.environment} · {growth.consent}
                            </p>
                            <form
                                class="moderation-actions"
                                method="post"
                                action={path + "/ads" + query}
                            >
                                {token}
                                <input
                                    type="hidden"
                                    name="expected_visibility_version"
                                    value={s.visibility_version}
                                />
                                <input
                                    type="hidden"
                                    name="expected_decision"
                                    value={s.ad_decision}
                                />
                                {permitsAds(s) &&
                                    s.ad_decision !== "approved" && (
                                        <button
                                            class="button button-secondary"
                                            type="submit"
                                            name="eligible"
                                            value="1"
                                        >
                                            {t.ads_mark_eligible}
                                        </button>
                                    )}
                                {s.ad_decision !== "rejected" && (
                                    <button
                                        class="button button-secondary"
                                        type="submit"
                                        name="eligible"
                                        value="0"
                                    >
                                        {growth.reject}
                                    </button>
                                )}
                            </form>
                        </section>
                    )}
                    {staff.admin &&
                        [
                            "public",
                            "hidden",
                            "withdrawn",
                            "unpublished",
                        ].includes(s.status) && (
                            <details class="moderation-panel workspace-danger">
                                <summary>{t.terminal_delete}</summary>
                                <form
                                    class="moderation-decision-form"
                                    method="post"
                                    action={action}
                                >
                                    {proof()}
                                    <input
                                        type="hidden"
                                        name="decision"
                                        value="terminal_delete"
                                    />
                                    <input
                                        type="hidden"
                                        name="reason_code"
                                        value="legal"
                                    />
                                    <label for="confirm_terminal_delete">
                                        <input
                                            type="checkbox"
                                            id="confirm_terminal_delete"
                                            name="confirm_terminal_delete"
                                            value="1"
                                            required
                                        />
                                        {t.confirm_terminal_delete}
                                    </label>
                                    <button
                                        type="submit"
                                        class="button workspace-danger-button"
                                    >
                                        {t.terminal_delete}
                                    </button>
                                </form>
                            </details>
                        )}
                </div>
            </div>
        </StaffPage>,
    );
}
