import { Hono, type Context, type MiddlewareHandler } from "hono";
import type { Child } from "hono/jsx";
import catalog from "../.generated/catalog.json";
import {
    iso,
    lang,
    visible,
    visibleAs,
    type Bindings,
    type Language,
} from "./data";
import {
    commentAppeal,
    discussionQuery,
    liveComment,
    liveThread,
    pages,
    uuid,
    type Comment,
    type DiscussionPage,
    type ReaderStory,
} from "./detail-data";
import { Icon } from "./feed";
import { grants, granted, commentsGranted } from "./grants";
import { Pagination } from "./search-page";
import {
    csrfToken,
    deviceHash,
    freshToken,
    recoveryHash,
    sessionHash,
    stagedSession,
    reclaim,
    participationSeed,
} from "./session";
import { Page } from "./view";

type Env = { Bindings: Bindings; Variables: { now: string } };
type C = Context<Env>;
type Props = { l: Language; csrf: string; canonical: string };
export const comments = new Hono<Env>();
// The private response contract also applies to invalid or inaccessible targets.
const privateForm: MiddlewareHandler<Env> = async (c, next) => {
    await next();
    c.header("Cache-Control", "private, no-store, max-age=0");
    c.header("Pragma", "no-cache");
    c.header("X-Robots-Tag", "noindex, nofollow, noarchive");
    c.header("Referrer-Policy", "no-referrer");
};
comments.use("/:locale/comment/*", privateForm);
comments.use("/:locale/confession/:id/comment", privateForm);

export function DateLabel({ l, value }: { l: Language; value: string }) {
    const time = iso(value);
    return (
        <time datetime={time} lang={l.code}>
            {Number(time.slice(8, 10)) +
                " " +
                l.detail.months[Number(time.slice(5, 7)) - 1] +
                " " +
                time.slice(0, 4)}
        </time>
    );
}
export function Lines({ text }: { text: string }) {
    return (
        <>
            {text.split(/\r\n?|\n/g).map((v, i) => (
                <>
                    {i > 0 && <br />}
                    {v}
                </>
            ))}
        </>
    );
}
function Proof({ csrf, submission }: { csrf: string; submission?: string }) {
    return (
        <>
            <input
                type="hidden"
                name="_token"
                value={csrf}
                autocomplete="off"
            />
            <input
                type="hidden"
                name="idempotency_key"
                value={submission ?? crypto.randomUUID().replaceAll("-", "")}
            />
        </>
    );
}
function Remember({ l, checked = false }: { l: Language; checked?: boolean }) {
    return (
        <label class="age-confirmation">
            <input
                type="checkbox"
                name="remember_device"
                value="1"
                checked={checked}
            />
            <span>{l.detail.remember_device}</span>
        </label>
    );
}
function CommentAgeNotice({ l, field }: { l: Language; field: string }) {
    return (
        <div class="comment-age-notice" data-nosnippet="">
            <p id={field + "-age"}>{l.detail.comment_age_notice}</p>
            <div class="comment-age-links">
                {(["terms", "community"] as const).map((key) => (
                    <a
                        href={"/" + l.segment + "/legal/" + key}
                        target="_blank"
                        rel="noopener noreferrer"
                    >
                        {l.legal[key].title}
                    </a>
                ))}
            </div>
        </div>
    );
}
function Composer({
    l,
    csrf,
    canonical,
    parent,
    standalone = false,
}: { parent?: string; standalone?: boolean } & Props) {
    const d = l.detail,
        id = standalone ? "comment-body" : "comment-body-" + (parent ?? "new");
    const inline = !parent && !standalone;
    return (
        <form
            method="post"
            action={canonical + "/comments"}
            class={"participation-form" + (inline ? " comment-composer" : "")}
            id={inline ? "comment-composer" : undefined}
        >
            <Proof csrf={csrf} />
            <input
                type="hidden"
                name="comment_scope"
                value={parent ? "reply" : inline ? "inline" : "standalone"}
            />
            {parent && (
                <input type="hidden" name="parent_public_id" value={parent} />
            )}
            <div class="form-field">
                <label for={id}>
                    {parent ? d.comment_reply : d.comment_label}
                </label>
                <textarea
                    id={id}
                    name="body"
                    data-codepoint-limit={d.commentLength}
                    data-over={l.write.excess}
                    aria-describedby={id + "-age"}
                    aria-invalid="false"
                    required
                ></textarea>
            </div>
            <CommentAgeNotice l={l} field={id} />
            <Remember l={l} />
            <button
                class={
                    "button " + (parent ? "button-secondary" : "button-primary")
                }
                type="submit"
            >
                {d.comment_submit}
            </button>
        </form>
    );
}
type Thread = Props & {
    base: string;
    page: DiscussionPage;
    story: ReaderStory;
    author?: AuthorState;
};
function Card({
    l,
    csrf,
    canonical,
    base,
    story,
    page,
    author,
    row,
    nested = false,
}: Thread & { row: Comment; nested?: boolean }) {
    const d = l.detail,
        id = row.public_id,
        reply = author?.get(id);
    return (
        <article
            id={"comment-" + id}
            class={
                "participation-card comment-card" +
                (nested ? " comment-reply-card" : "")
            }
        >
            <header class="comment-card-header">
                <p class="story-meta">
                    <bdi>
                        {row.origin === "ai"
                            ? d.question_label
                            : row.author_alias}
                    </bdi>
                    <DateLabel l={l} value={row.published_at} />
                </p>
            </header>
            <div class="confession-body">
                <Lines text={row.body} />
            </div>
            <div class="comment-card-actions">
                <form
                    method="post"
                    action={
                        canonical +
                        "/comments/" +
                        id +
                        "/reaction" +
                        discussionQuery(page)
                    }
                    data-reader-reaction={id}
                    data-failure={d.request_failed}
                >
                    <Proof csrf={csrf} />
                    <input
                        type="hidden"
                        name="action"
                        value={row.reacted ? "unreact" : "react"}
                    />
                    <button
                        class="button button-secondary comment-reaction"
                        type="submit"
                        aria-pressed={row.reacted ? "true" : "false"}
                    >
                        <Icon name="heart" />
                        <span>
                            {row.reacted
                                ? d.comment_reaction_remove
                                : d.comment_reaction}
                        </span>
                        <span class="comment-reaction-count">
                            {row.reaction_count}
                        </span>
                    </button>
                </form>
                {!!row.owned && (
                    <a href={base + "/comment/" + id}>{d.manage_comment}</a>
                )}
                <a href={base + "/report/comment/" + id}>{d.report_comment}</a>
            </div>
            {row.response && (
                <aside class="author-response">
                    <strong>{d.author_response}</strong>
                    <div class="confession-body">
                        <Lines text={row.response} />
                    </div>
                </aside>
            )}
            {reply && <AuthorComposer {...{ l, csrf, canonical, reply }} />}
            {!author && !nested && !!story.reviews_open && (
                <details class="comment-reply-composer">
                    <summary>
                        <Icon name="message-circle" cls="icon-small" />
                        {d.comment_reply}
                    </summary>
                    <Composer {...{ l, csrf, canonical }} parent={id} />
                </details>
            )}
        </article>
    );
}
export function Discussion({
    roots,
    replies,
    commentsLast,
    ...props
}: Thread & { roots: Comment[]; replies: Comment[]; commentsLast: number }) {
    const { l, page, story, canonical } = props,
        d = l.detail;
    const expectation = story.response_expectation;
    const note =
        expectation === "share" ||
        expectation === "advice" ||
        expectation === "similar"
            ? d[
                  ("write_" + expectation) as
                      "write_share" | "write_advice" | "write_similar"
              ]
            : undefined;
    return (
        <section
            class="participation-section confession-comments"
            aria-labelledby="comments-heading"
            id="comments"
            data-nosnippet=""
        >
            <div class="confession-comments-heading">
                <h2 id="comments-heading">{d.comments_heading}</h2>
            </div>
            {roots.length === 0 && <p class="muted">{d.comments_empty}</p>}
            {roots.map((row) => {
                const active = page.thread === row.public_id;
                const items: Comment[] = active
                    ? replies
                    : JSON.parse(row.preview ?? "[]");
                const total = row.replies ?? 0;
                const label = d.comment_replies_count.replace(
                    ":count",
                    String(total),
                );
                const href = (n: number) =>
                    canonical +
                    discussionQuery({
                        ...page,
                        thread: row.public_id,
                        reply_page: n,
                    }) +
                    "#comment-" +
                    row.public_id;
                const rendered = items.map((v) => (
                    <Card {...props} row={v} nested />
                ));
                return (
                    <>
                        <Card {...props} row={row} />
                        {active ? (
                            <div class="comment-replies" aria-label={label}>
                                {rendered}
                                <Pagination
                                    l={l}
                                    page={page.reply_page}
                                    last={Math.ceil(total / d.replies)}
                                    href={href}
                                />
                            </div>
                        ) : (
                            <>
                                {rendered}
                                {total > items.length && (
                                    <a
                                        class="comment-more-replies"
                                        href={href(1)}
                                    >
                                        {label}
                                    </a>
                                )}
                            </>
                        )}
                    </>
                );
            })}
            <Pagination
                l={l}
                page={page.comments_page}
                last={commentsLast}
                href={(n) =>
                    canonical +
                    discussionQuery({
                        comments_page: n,
                        continuations_page: page.continuations_page,
                        reply_page: 1,
                    }) +
                    "#comments"
                }
            />
            {story.reviews_open ? (
                <>
                    {note && (
                        <p class="author-response">
                            <strong>{d.write_expectation}</strong>
                            {" · " + note}
                        </p>
                    )}
                    <Composer {...props} />
                </>
            ) : (
                <p class="muted">{d.comments_closed}</p>
            )}
        </section>
    );
}

const baseURL = (c: C, l: Language) =>
    new URL(c.req.url).origin + "/" + l.segment;
function screen(
    c: C,
    l: Language,
    title: string,
    child: Child,
    status: 200 | 201 | 409 | 422 = 200,
) {
    const content = (
        <section class="write-page submission-result">
            <h1>{title}</h1>
            {child}
        </section>
    );
    c.header("Cache-Control", "private, no-store");
    c.header("X-Robots-Tag", "noindex, nofollow, noarchive");
    c.header("Referrer-Policy", "no-referrer");
    return c.html(
        <Page
            language={l}
            origin={new URL(c.req.url).origin}
            rows={[]}
            heading={title}
            title={title}
            iconName="message-circle"
            content={content}
            csrf={csrfToken(c)}
        />,
        status,
    );
}
// Only return the submitted text in its own editor on the private 422 page.
// Filter form fields by purpose. Never echo tokens, raw form data or stored content.
function correction(
    c: C,
    l: Language,
    form: Record<string, string> | undefined,
    kind: "comment" | "response" | "continuation",
    comment?: string,
) {
    if (
        !form ||
        !validKey(form.idempotency_key, l) ||
        form.body?.includes("\0")
    )
        return;
    const d = l.detail;
    const continuation = kind === "continuation";
    const response = kind === "response";
    const parent = form.parent_public_id;
    if (kind === "comment" && parent && !uuid.test(parent)) return;
    if (
        response &&
        ((form.response_comment_public_id &&
            form.response_comment_public_id !== comment) ||
            (form.replace_revision &&
                !/^[1-9]\d*$/.test(form.replace_revision)))
    )
        return;
    const label = continuation
        ? d.continuation_label
        : response
          ? d.author_response
          : parent
            ? d.comment_reply
            : d.comment_label;
    const limit = continuation
        ? d.continuationLength
        : response
          ? d.responseLength
          : d.commentLength;
    const confirm = continuation && form.confirm_continuation !== "1";
    return (
        <form
            class="participation-form"
            method="post"
            action={new URL(c.req.url).pathname}
            data-nosnippet=""
        >
            <Proof csrf={csrfToken(c)} submission={form.idempotency_key} />
            {kind === "comment" && parent && (
                <input type="hidden" name="parent_public_id" value={parent} />
            )}
            {response && (
                <input
                    type="hidden"
                    name="response_comment_public_id"
                    value={comment}
                />
            )}
            {response && form.replace_revision && (
                <input
                    type="hidden"
                    name="replace_revision"
                    value={form.replace_revision}
                />
            )}
            <div class="form-field">
                <label for="correct-body">{label}</label>
                <textarea
                    id="correct-body"
                    name="body"
                    required
                    data-codepoint-limit={limit}
                    data-over={l.write.excess}
                    autofocus={!confirm}
                    aria-invalid={confirm ? "false" : "true"}
                    aria-describedby={
                        continuation
                            ? "discussion-error"
                            : "discussion-error correct-body-age"
                    }
                >
                    {form.body ?? ""}
                </textarea>
            </div>
            {!continuation && <CommentAgeNotice l={l} field="correct-body" />}
            {kind === "comment" && (
                <Remember l={l} checked={form.remember_device === "1"} />
            )}
            {continuation && (
                <label class="age-confirmation">
                    <input
                        type="checkbox"
                        required
                        name="confirm_continuation"
                        value="1"
                        aria-describedby="discussion-error"
                        autofocus={confirm}
                        checked={!confirm}
                    />
                    <span>{d.continuation_confirm}</span>
                </label>
            )}
            <button type="submit" class="button button-primary">
                {d.comment_submit}
            </button>
        </form>
    );
}
function discussionError(
    c: C,
    l: Language,
    id: string,
    anchor: string,
    message: string,
    status: 409 | 422 = 422,
    editor?: Child,
) {
    return screen(
        c,
        l,
        l.detail.request_failed,
        <>
            <p class="status status-error" role="alert" id="discussion-error">
                {message}
            </p>
            {editor}
            <a href={baseURL(c, l) + "/confession/" + id + "#" + anchor}>
                {l.detail.back_to_story}
            </a>
        </>,
        status,
    );
}
function textIssue(l: Language, body: string | undefined, limit: number) {
    if (!body) return l.validation.required;
    if (Array.from(body).length > limit)
        return l.validation.max.string.replace(":max", String(limit));
    return l.write.validation_refresh;
}
async function fields(c: C) {
    try {
        const data = await c.req.raw.formData(),
            fields: Record<string, string> = Object.create(null);
        for (const [key, value] of data) {
            if (typeof value !== "string" || Object.hasOwn(fields, key)) return;
            fields[key] =
                key === "body" ? value.replace(/\r\n?/g, "\n") : value;
        }
        if (
            fields.remember_device !== undefined &&
            fields.remember_device !== "1"
        )
            return;
        return fields;
    } catch {
        return;
    }
}
const validKey = (key: string | undefined, l: Language): key is string =>
    !!key && key.length === l.detail.keyLength && /^[a-f0-9]+$/.test(key);
function receipt(c: C, l: Language, id: string, code?: string, story?: string) {
    const base = baseURL(c, l),
        d = l.detail;
    return screen(
        c,
        l,
        story ? d.comment_pending : d.write_recovery_success,
        <>
            {code && (
                <div class="recovery-code" aria-labelledby="recovery-heading">
                    <h2 id="recovery-heading">{d.comment_recovery}</h2>
                    <p>
                        {story
                            ? d.comment_recovery_note
                            : d.write_recovery_once}
                    </p>
                    <code dir="ltr">{code}</code>
                </div>
            )}
            <a href={base + "/comment/" + id}>{d.manage_comment}</a>
            {story && (
                <a href={base + "/confession/" + story + "#comments"}>
                    <Icon name="arrow-left" cls="icon-small" />
                    {d.back_to_story}
                </a>
            )}
        </>,
        story ? 201 : 200,
    );
}

comments.get("/:locale/confession/:id/comment", async (c) => {
    const l = lang(c.req.param("locale")),
        id = c.req.param("id");
    if (!l || !uuid.test(id)) return c.notFound();
    const story = await c.env.DB.prepare(
        "SELECT title,reviews_open FROM stories WHERE locale=? AND public_id=? AND " +
            visible,
    )
        .bind(l.code, id, c.get("now"))
        .first<ReaderStory>();
    if (!story) return c.notFound();
    const canonical = baseURL(c, l) + "/confession/" + id;
    await sessionHash(c, true);
    return screen(
        c,
        l,
        l.detail.comment_label,
        <>
            <p>
                <a href={canonical}>
                    {story.title || l.detail.untitled_confession}
                </a>
            </p>
            {story.reviews_open ? (
                <Composer
                    l={l}
                    canonical={canonical}
                    csrf={csrfToken(c)}
                    standalone
                />
            ) : (
                <p>{l.detail.comments_closed}</p>
            )}
        </>,
    );
});

comments.post("/:locale/confession/:id/comments", async (c) => {
    const l = lang(c.req.param("locale")),
        story = c.req.param("id");
    if (!l || !uuid.test(story)) return c.notFound();
    const form = await fields(c),
        body = form?.body?.trim(),
        parent = form?.parent_public_id || null;
    if (
        !form ||
        !validKey(form.idempotency_key, l) ||
        !body ||
        body.includes("\0") ||
        Array.from(body).length > l.detail.commentLength ||
        (parent && !uuid.test(parent))
    )
        return discussionError(
            c,
            l,
            story,
            "comments",
            textIssue(l, body, l.detail.commentLength),
            422,
            correction(c, l, form, "comment"),
        );
    const session = await sessionHash(c, false);
    if (!session) return c.body(null, 403);
    const device = form.remember_device ? await deviceHash(c, true) : null;
    const seed = participationSeed(c, session);
    const key = await recoveryHash(
        c,
        "comment:" + seed + ":" + story + ":" + form.idempotency_key,
    );
    const alias =
        catalog.site +
        " #" +
        (await recoveryHash(c, "alias:" + seed + ":" + story))
            .slice(0, l.detail.aliasLength)
            .toUpperCase();
    const id = crypto.randomUUID(),
        code = freshToken(),
        hash = await recoveryHash(c, code),
        now = c.get("now"),
        db = c.env.DB;
    // Resolve the approved parent and open story inside the INSERT; a concurrent
    // withdrawal or closure cannot leave a new comment under a hidden thread.
    const result = await db
        .prepare(
            "INSERT INTO reader_comments(story,public_id,parent,author_alias,origin,status,body,owner_hash,device_hash,recovery_hash,submission_key,created_at) " +
                "SELECT s.id,?,p.id,?,'guest','unpublished',?,?,?,?,?,? FROM (SELECT id FROM stories WHERE public_id=? AND locale=? AND reviews_open=1 AND " +
                visible +
                ") s " +
                "LEFT JOIN reader_comments p ON p.story=s.id AND p.parent IS NULL AND p.public_id=? AND " +
                liveComment("p") +
                " " +
                "WHERE ? IS NULL OR p.id IS NOT NULL ON CONFLICT(submission_key) DO NOTHING RETURNING public_id",
        )
        .bind(
            id,
            alias,
            body,
            session,
            device,
            hash,
            key,
            now,
            story,
            l.code,
            now,
            parent,
            now,
            parent,
        )
        .first();
    if (result) return receipt(c, l, id, code, story);
    const existing = await db
        .prepare(
            "SELECT m.body,m.public_id,p.public_id parent FROM reader_comments m LEFT JOIN reader_comments p ON p.id=m.parent WHERE m.submission_key=? AND m.owner_hash=? AND m.legacy_owner IS NULL AND m.status!='deleted' AND m.story IN (SELECT id FROM stories WHERE public_id=? AND locale=? AND " +
                visible +
                ")",
        )
        .bind(key, session, story, l.code, now)
        .first<{ body: string; public_id: string; parent: string | null }>();
    if (existing) {
        if (existing.body !== body || existing.parent !== parent)
            return discussionError(
                c,
                l,
                story,
                "comments",
                l.write.validation_refresh,
                409,
            );
        return receipt(c, l, existing.public_id, undefined, story);
    }
    const closed = await db
        .prepare(
            "SELECT 1 FROM stories WHERE public_id=? AND locale=? AND reviews_open=0 AND " +
                visible,
        )
        .bind(story, l.code, now)
        .first();
    return closed
        ? screen(
              c,
              l,
              l.detail.comments_closed,
              <a href={baseURL(c, l) + "/confession/" + story}>
                  {l.detail.back_to_story}
              </a>,
              409,
          )
        : c.notFound();
});

comments.post(
    "/:locale/confession/:id/comments/:comment/reaction",
    async (c) => {
        const l = lang(c.req.param("locale")),
            id = c.req.param("id"),
            comment = c.req.param("comment");
        const page = pages(new URL(c.req.url).searchParams);
        if (!l || !uuid.test(id) || !uuid.test(comment) || !page)
            return c.notFound();
        const f = await fields(c);
        if (
            !f ||
            !validKey(f.idempotency_key, l) ||
            !["react", "unreact"].includes(f.action ?? "")
        )
            return c.body(null, 422);
        const participant = await sessionHash(c, false);
        if (!participant) return c.body(null, 403);
        const active = Number(f.action === "react"),
            now = c.get("now"),
            db = c.env.DB;
        const command = await recoveryHash(
            c,
            "reaction:" +
                participationSeed(c, participant) +
                ":" +
                id +
                ":" +
                f.idempotency_key,
        );
        const created = await db
            .prepare(
                "INSERT INTO reader_reaction_log(command,comment,participant,active,created_at) SELECT ?,m.id,?,?,? FROM reader_comments m " +
                    "WHERE m.story IN (SELECT id FROM stories WHERE public_id=? AND locale=? AND " +
                    visible +
                    ") AND m.public_id=? AND " +
                    liveComment("m") +
                    " AND (m.parent IS NULL OR EXISTS(SELECT 1 FROM reader_comments p WHERE p.id=m.parent AND p.story=m.story AND p.parent IS NULL AND " +
                    liveComment("p") +
                    ")) " +
                    "ON CONFLICT(command) DO NOTHING RETURNING command",
            )
            .bind(
                command,
                participant,
                active,
                now,
                id,
                l.code,
                now,
                comment,
                now,
                now,
            )
            .first();
        if (!created) {
            const prior = await db
                .prepare(
                    "SELECT m.public_id,r.active FROM reader_reaction_log r JOIN reader_comments m ON m.id=r.comment WHERE command=? AND r.participant=? AND m.story IN (SELECT id FROM stories WHERE locale=? AND public_id=? AND " +
                        visible +
                        ") AND " +
                        liveComment("m") +
                        " AND (m.parent IS NULL OR EXISTS(SELECT 1 FROM reader_comments p WHERE p.id=m.parent AND p.story=m.story AND " +
                        liveComment("p") +
                        "))",
                )
                .bind(command, participant, l.code, id, now, now, now)
                .first();
            if (!prior) return c.notFound();
            if (prior.public_id !== comment || prior.active !== active)
                return c.body(null, 409);
        }
        return c.redirect(
            baseURL(c, l) +
                "/confession/" +
                id +
                discussionQuery(page) +
                "#comment-" +
                comment,
        );
    },
);

comments.get("/:locale/comment/:id", async (c) => {
    const l = lang(c.req.param("locale")),
        id = c.req.param("id");
    if (!l || !uuid.test(id)) return c.notFound();
    const row = await c.env.DB.prepare(
        "SELECT m.status,m.body,m.author_alias,m.parent,d.id AS hide_audit,a.id AS appeal," +
            liveThread +
            " AS thread_live,(SELECT public_id FROM stories WHERE id=m.story AND " +
            visible +
            ") story FROM reader_comments m " +
            commentAppeal +
            " WHERE m.public_id=? AND " +
            commentsGranted +
            " AND m.status!='deleted' AND m.story IN (SELECT id FROM stories WHERE locale=? AND status!='deleted' AND deleted_at IS NULL)",
    )
        .bind(
            c.get("now"),
            c.get("now"),
            id,
            ...(await grants(c)).comments,
            l.code,
        )
        .first<{
            status: string;
            body: string;
            author_alias: string;
            parent: number | null;
            hide_audit: number | null;
            appeal: number | null;
            thread_live: number;
            story: string | null;
        }>();
    if (!row) return c.notFound();
    const d = l.detail,
        base = baseURL(c, l),
        url = base + "/comment/" + id;
    const state = row.status === "unpublished" ? "pending" : row.status;
    return screen(
        c,
        l,
        d.manage_comment,
        <>
            <p>
                {d.comment_state.replace(
                    ":state",
                    (d.states as Record<string, string>)[state] ??
                        d.states.unpublished,
                )}
            </p>
            <article class="owner-revision">
                <p class="submission-alias">{row.author_alias}</p>
                <p lang={l.code}>{row.body}</p>
            </article>
            <a href={url + "/recover"}>{d.recover_comment}</a>
            {row.story &&
                row.status === "hidden" &&
                (row.appeal ? (
                    <p>{l.report.appeal_received}</p>
                ) : row.hide_audit && row.thread_live ? (
                    <a href={base + "/appeal/comment/" + id}>
                        {l.report.appeal_title}
                    </a>
                ) : row.parent && !row.hide_audit ? (
                    <p>{l.report.reply_hidden_with_parent}</p>
                ) : null)}
            {["unpublished", "public", "hidden"].includes(row.status) && (
                <form method="post" action={url + "/withdraw"}>
                    <Proof csrf={csrfToken(c)} />
                    <label class="age-confirmation">
                        <input
                            type="checkbox"
                            name="confirm_withdraw"
                            value="1"
                            required
                        />
                        <span>{d.withdraw_comment_confirm}</span>
                    </label>
                    <button class="button button-secondary" type="submit">
                        {d.withdraw_comment}
                    </button>
                </form>
            )}
            <a
                href={
                    row.story
                        ? base + "/confession/" + row.story + "#comments"
                        : base
                }
            >
                <Icon name="arrow-left" cls="icon-small" />
                {row.story ? d.back_to_story : d.back}
            </a>
        </>,
    );
});
comments.get("/:locale/comment/:id/recover", async (c) => {
    const l = lang(c.req.param("locale")),
        id = c.req.param("id");
    if (!l || !uuid.test(id)) return c.notFound();
    // Laravel allows recovery before a comment is public. Only existence is
    // checked here. The credential and story are verified during the POST.
    const exists = await c.env.DB.prepare(
        "SELECT 1 FROM reader_comments WHERE public_id=?",
    )
        .bind(id)
        .first();
    if (!exists) return c.notFound();
    const d = l.detail;
    return screen(
        c,
        l,
        d.recover_comment,
        <form
            class="write-form"
            method="post"
            action={baseURL(c, l) + "/comment/" + id + "/recover"}
        >
            <input type="hidden" name="_token" value={csrfToken(c)} />
            <div class="form-field">
                <label for="recovery_code">{d.comment_recovery}</label>
                <input
                    id="recovery_code"
                    name="recovery_code"
                    type="password"
                    autocomplete="off"
                    autocapitalize="none"
                    spellcheck={false}
                    dir="ltr"
                    required
                    minlength={d.codeMin}
                    maxlength={d.codeMax}
                />
            </div>
            <Remember l={l} />
            <button class="button button-primary" type="submit">
                {d.write_recover_submit}
            </button>
        </form>,
    );
});
comments.post("/:locale/comment/:id/recover", async (c) => {
    const l = lang(c.req.param("locale")),
        id = c.req.param("id");
    if (!l || !uuid.test(id)) return c.notFound();
    const form = await fields(c),
        code = form?.recovery_code;
    if (!form || !code) return c.body(null, 422);
    return recoverComment(c, l, id, code, !!form.remember_device);
});
export async function recoverComment(
    c: C,
    l: Language,
    id: string,
    code: string,
    remember: boolean,
) {
    if (
        !uuid.test(id) ||
        !/^[A-Za-z0-9_-]+$/.test(code) ||
        code.length < l.detail.codeMin ||
        code.length > l.detail.codeMax
    )
        return c.body(null, 422);
    const rotation = await stagedSession(c, remember);
    const next = freshToken(),
        replacement = await recoveryHash(c, next);
    const updated = await reclaim(
        c,
        "comment",
        rotation,
        replacement,
        c.env.DB.prepare(
            "UPDATE reader_comments SET owner_hash=?,owner_cookie_hash=NULL,device_hash=?,recovery_hash=?,credential_version=credential_version+1 WHERE public_id=? AND recovery_hash=? AND legacy_owner IS NULL AND status!='deleted' AND story IN (SELECT id FROM stories WHERE locale=? AND status!='deleted' AND deleted_at IS NULL) RETURNING id",
        ).bind(
            rotation.hash,
            rotation.device,
            replacement,
            id,
            await recoveryHash(c, code),
            l.code,
        ),
    );
    if (!updated) return c.notFound();
    return receipt(c, l, id, next);
}
comments.post("/:locale/comment/:id/withdraw", async (c) => {
    const l = lang(c.req.param("locale")),
        id = c.req.param("id");
    if (!l || !uuid.test(id)) return c.notFound();
    const form = await fields(c);
    if (
        !form ||
        form.confirm_withdraw !== "1" ||
        !validKey(form.idempotency_key, l)
    )
        return c.body(null, 422);
    const key = await recoveryHash(
        c,
        "withdraw-comment:" + id + ":" + form.idempotency_key,
    );
    const updated = await c.env.DB.prepare(
        "UPDATE reader_comments AS m SET status='withdrawn',approved=0,withdraw_key=? WHERE public_id=? AND " +
            commentsGranted +
            " AND story IN (SELECT id FROM stories WHERE locale=? AND status!='deleted' AND deleted_at IS NULL) AND (status IN ('unpublished','public','hidden') OR (status='withdrawn' AND withdraw_key=?)) RETURNING id",
    )
        .bind(key, id, ...(await grants(c)).comments, l.code, key)
        .first();
    if (!updated) return c.notFound();
    return c.redirect(baseURL(c, l) + "/my/device?section=comments");
});

type AuthorReply = {
    id: number | null;
    body: string | null;
    public_id: string;
};
type AuthorState = Map<string, AuthorReply>;

// A grant must still be present when reading a pending reply. Imported rows
// use padded text IDs and intentionally have no writable reader credentials.
export async function authorState(
    c: C,
    story: ReaderStory,
    roots: Comment[],
    replies: Comment[],
): Promise<AuthorState | undefined> {
    if (!c.env.TEST_KEY || typeof story.id !== "number") return;
    const credentials = (await grants(c)).stories;
    if (!credentials.slice(0, 3).some(Boolean) && credentials[3] === "[]")
        return;
    const ids = [
        ...roots,
        ...replies,
        ...roots.flatMap((r) => JSON.parse(r.preview ?? "[]") as Comment[]),
    ].map((v) => v.public_id);
    const rows = await c.env.DB.prepare(
        "SELECT m.public_id,r.id,r.body FROM stories s LEFT JOIN reader_comments m ON m.story=s.id AND m.public_id IN (SELECT value FROM json_each(?)) " +
            "AND " +
            liveComment("m") +
            " AND m.response IS NULL AND m.response_approved=0 AND m.response_snapshot IS NULL " +
            "AND NOT EXISTS (SELECT 1 FROM reader_response_revisions x WHERE x.comment=m.id AND x.status IN ('approved','hidden')) " +
            "LEFT JOIN reader_response_revisions r ON r.comment=m.id AND r.status='pending' " +
            "WHERE s.id=? AND s.id IN (" +
            granted +
            ") AND " +
            visibleAs("s"),
    )
        .bind(
            JSON.stringify(ids),
            c.get("now"),
            story.id,
            ...credentials,
            c.get("now"),
        )
        .all<AuthorReply>();
    if (!rows.results.length) return;
    return new Map(
        rows.results.filter((r) => r.public_id).map((r) => [r.public_id, r]),
    );
}
function AuthorComposer({
    l,
    csrf,
    canonical,
    reply,
}: Props & { reply: AuthorReply }) {
    const d = l.detail,
        id = reply.public_id,
        field = "response-body-" + id;
    return (
        <>
            {reply.id !== null && <p class="muted">{d.response_pending}</p>}
            <details class="comment-reply-composer">
                <summary>
                    <Icon name="message-circle" cls="icon-small" />
                    {d.author_response}
                </summary>
                <form
                    class="comment-inline-form"
                    method="post"
                    action={canonical + "/comments/" + id + "/response"}
                >
                    <Proof csrf={csrf} />
                    <input
                        type="hidden"
                        name="response_comment_public_id"
                        value={id}
                    />
                    {reply.id !== null && (
                        <input
                            type="hidden"
                            name="replace_revision"
                            value={reply.id}
                        />
                    )}
                    <div class="form-field">
                        <label for={field}>{d.author_response}</label>
                        <textarea
                            id={field}
                            name="body"
                            data-codepoint-limit={d.responseLength}
                            data-over={l.write.excess}
                            aria-describedby={field + "-age"}
                            aria-invalid="false"
                            required
                        >
                            {reply.body ?? ""}
                        </textarea>
                    </div>
                    <CommentAgeNotice l={l} field={field} />
                    <button class="button button-secondary" type="submit">
                        {d.comment_submit}
                    </button>
                </form>
            </details>
        </>
    );
}
export function Continuation({ l, csrf, canonical }: Props) {
    const d = l.detail;
    return (
        <section
            class="participation-section"
            aria-labelledby="owner-continuation-heading"
            data-nosnippet=""
        >
            <h2 id="owner-continuation-heading">{d.continuation_heading}</h2>
            <form method="post" action={canonical + "/continuations"}>
                <Proof csrf={csrf} />
                <div class="form-field">
                    <label for="continuation-body">
                        {d.continuation_label}
                    </label>
                    <textarea
                        name="body"
                        id="continuation-body"
                        aria-invalid="false"
                        data-codepoint-limit={d.continuationLength}
                        data-over={l.write.excess}
                        required
                    ></textarea>
                </div>
                <label class="age-confirmation">
                    <input
                        id="confirm_continuation"
                        type="checkbox"
                        name="confirm_continuation"
                        value="1"
                        required
                    />
                    <span>{d.continuation_confirm}</span>
                </label>
                <button class="button button-primary" type="submit">
                    {d.comment_submit}
                </button>
            </form>
        </section>
    );
}
const authorStory =
    "SELECT id FROM stories WHERE public_id=? AND locale=? AND " +
    visible +
    " AND id IN (" +
    granted +
    ")";
comments.post("/:locale/confession/:id/continuations", async (c) => {
    const l = lang(c.req.param("locale")),
        id = c.req.param("id");
    if (!l || !uuid.test(id)) return c.notFound();
    const f = await fields(c),
        body = f?.body?.trim();
    if (
        !f ||
        !validKey(f.idempotency_key, l) ||
        f.confirm_continuation !== "1" ||
        !body ||
        body.includes("\0") ||
        Array.from(body).length > l.detail.continuationLength
    )
        return discussionError(
            c,
            l,
            id,
            "owner-continuation-heading",
            f?.confirm_continuation !== "1"
                ? l.validation.accepted
                : textIssue(l, body, l.detail.continuationLength),
            422,
            correction(c, l, f, "continuation"),
        );
    const scope = [id, l.code, c.get("now"), ...(await grants(c)).stories];
    const command = await recoveryHash(
        c,
        "continuation:" + id + ":" + f.idempotency_key,
    );
    const created = await c.env.DB.prepare(
        "INSERT INTO reader_continuations(story,command,body,status,submitted_at) SELECT id,?,?,'unpublished',? FROM (" +
            authorStory +
            ") WHERE 1 ON CONFLICT(command) WHERE command IS NOT NULL DO NOTHING RETURNING id",
    )
        .bind(command, body, c.get("now"), ...scope)
        .first();
    if (!created) {
        const replay = await c.env.DB.prepare(
            "SELECT body FROM reader_continuations WHERE command=? AND story IN (" +
                authorStory +
                ")",
        )
            .bind(command, ...scope)
            .first();
        if (!replay) return c.notFound();
        if (replay.body !== body)
            return discussionError(
                c,
                l,
                id,
                "owner-continuation-heading",
                l.write.validation_refresh,
                409,
            );
    }
    const base = baseURL(c, l);
    return screen(
        c,
        l,
        l.detail.continuation_pending,
        <>
            <a href={base + "/my/" + id}>{l.guest.write_owner_link}</a>
            <a href={base + "/confession/" + id}>
                <Icon name="arrow-left" cls="icon-small" />
                {l.detail.back_to_story}
            </a>
        </>,
        201,
    );
});

comments.post(
    "/:locale/confession/:id/comments/:comment/response",
    async (c) => {
        const l = lang(c.req.param("locale")),
            id = c.req.param("id"),
            comment = c.req.param("comment");
        if (!l || !uuid.test(id) || !uuid.test(comment)) return c.notFound();
        const f = await fields(c),
            body = f?.body?.trim(),
            prior = f?.replace_revision;
        if (
            !f ||
            !validKey(f.idempotency_key, l) ||
            !body ||
            body.includes("\0") ||
            Array.from(body).length > l.detail.responseLength ||
            (prior !== undefined &&
                (!/^[1-9]\d*$/.test(prior) || !Number.isSafeInteger(+prior))) ||
            (f.response_comment_public_id !== undefined &&
                f.response_comment_public_id !== comment)
        )
            return discussionError(
                c,
                l,
                id,
                "comment-" + comment,
                textIssue(l, body, l.detail.responseLength),
                422,
                correction(c, l, f, "response", comment),
            );
        const now = c.get("now"),
            command = await recoveryHash(
                c,
                "response:" + id + ":" + comment + ":" + f.idempotency_key,
            );
        const args = [
            id,
            l.code,
            now,
            ...(await grants(c)).stories,
            comment,
            now,
            now,
        ];
        const target =
            "m.story IN (" +
            authorStory +
            ") AND m.public_id=? AND " +
            liveComment("m") +
            " AND (m.parent IS NULL OR EXISTS(SELECT 1 FROM reader_comments p WHERE p.id=m.parent AND p.story=m.story AND p.parent IS NULL AND " +
            liveComment("p") +
            "))";
        // Once accepted, a pending revision is immutable. A replacement must name
        // the currently pending row, and the insert trigger cancels only its predecessor.
        const created = await c.env.DB.prepare(
            "INSERT INTO reader_response_revisions(comment,command,revision,body,submitted_at) " +
                "SELECT m.id,?,COALESCE((SELECT MAX(revision) FROM reader_response_revisions WHERE comment=m.id),0)+1,?,? FROM reader_comments m WHERE " +
                target +
                " AND m.response IS NULL AND m.response_approved=0 AND m.response_snapshot IS NULL AND NOT EXISTS(SELECT 1 FROM reader_response_revisions WHERE comment=m.id AND status IN ('approved','hidden')) " +
                " AND (SELECT id FROM reader_response_revisions WHERE comment=m.id AND status='pending') IS ? ON CONFLICT(command) DO NOTHING RETURNING id",
        )
            .bind(command, body, now, ...args, prior ? +prior : null)
            .first();
        if (!created) {
            const row = await c.env.DB.prepare(
                "SELECT r.body FROM reader_comments m LEFT JOIN reader_response_revisions r ON r.comment=m.id AND r.command=? WHERE " +
                    target,
            )
                .bind(command, ...args)
                .first();
            if (!row) return c.notFound();
            if (row.body !== body)
                return discussionError(
                    c,
                    l,
                    id,
                    "comment-" + comment,
                    l.write.validation_refresh,
                    409,
                );
        }
        return c.redirect(
            baseURL(c, l) + "/confession/" + id + "#comment-" + comment,
        );
    },
);
