import { consumeTransferStatus, transferAvailable } from "./transfer";
import { WriteRevision } from "./write";
import { recoverComment } from "./comment";
import { Hono } from "hono";
import type { Child } from "hono/jsx";
import { lang, languages, isHosted, iso, type Language } from "./data";
import {
    grants,
    granted,
    commentsGranted,
    privateStory,
    safeId,
    type ReaderApp,
    type ReaderContext,
    type Owned,
} from "./grants";
import { Page } from "./view";
import { Icon } from "./feed";
import { Pagination } from "./search-page";
import { requestKey, validKey } from "./support";
import {
    csrfToken,
    stagedSession,
    reclaim,
    forgetSession,
    trustedSession,
    recoveryHash,
    freshToken,
} from "./session";
import catalog from "../.generated/catalog.json";
export const deviceRoutes = new Hono<ReaderApp>();
const localized = (code: string) => languages.find((l) => l.code === code)!;
function render(c: ReaderContext, l: Language, title: string, content: Child) {
    return c.html(
        <Page
            language={l}
            title={title}
            heading={title}
            origin={new URL(c.req.url).origin}
            rows={[]}
            csrf={csrfToken(c)}
            returnTo={c.req.path + new URL(c.req.url).search}
            iconName="user-round"
            content={content}
        />,
    );
}
function Recovery({
    l,
    action,
    csrf,
}: {
    l: Language;
    action: string;
    csrf: string;
}) {
    return (
        <form class="write-form" method="post" action={action}>
            <input
                type="hidden"
                name="_token"
                value={csrf}
                autocomplete="off"
            />
            <div class="form-field">
                <label for="recovery_code">{l.guest.write_recovery_code}</label>
                <input
                    id="recovery_code"
                    type="password"
                    name="recovery_code"
                    autocomplete="off"
                    autocapitalize="none"
                    spellcheck={false}
                    dir="ltr"
                    required
                    minlength={catalog.reader.minRecovery}
                    maxlength={catalog.reader.maxRecovery}
                />
            </div>
            <label class="age-confirmation">
                <input type="checkbox" name="remember_device" value="1" />
                <span>{l.participation.remember_device}</span>
            </label>
            <button class="button button-primary" type="submit">
                {l.guest.write_recover_submit}
            </button>
        </form>
    );
}
const state = (l: Language, r: Owned) =>
    l.states[
        (r.status === "unpublished"
            ? (r.review ?? "pending")
            : r.status) as keyof Language["states"]
    ];
deviceRoutes.use("/:locale/my/*", async (c, next) => {
    c.header("X-Robots-Tag", "noindex, nofollow, noarchive");
    c.header("Cache-Control", "private, no-store, max-age=0");
    if (!lang(c.req.param("locale") ?? "") || !c.env.TEST_KEY)
        return c.notFound();
    await next();
});
deviceRoutes.on("GET", ["/:locale/my", "/:locale/my/device"], async (c) => {
    const l = lang(c.req.param("locale")!);
    if (!l) return c.notFound();
    const copy = l.guest,
        base = "/" + l.segment,
        device = base + "/my/device",
        csrf = csrfToken(c),
        creds = await grants(c);
    const comments = c.req.query("section") === "comments",
        size = catalog.reader.pageSize,
        params = new URL(c.req.url).searchParams,
        raw = params.get("page") ?? "1",
        page = Number(raw);
    if (
        params.getAll("page").length > 1 ||
        [...params.keys()].some((key) => key.startsWith("page[")) ||
        !/^[1-9]\d*$/.test(raw) ||
        !Number.isSafeInteger(page * size)
    )
        return c.notFound();
    const sql = comments
        ? "SELECT m.public_id,s.locale,m.status,NULL AS review,m.author_alias AS title,m.created_at FROM reader_comments m JOIN stories s ON s.id=m.story WHERE " +
          commentsGranted +
          " AND m.status!='deleted' AND s.deleted_at IS NULL AND s.status!='deleted' ORDER BY m.id DESC"
        : privateStory + " ORDER BY s.id DESC";
    const items = (
        await c.env.DB.prepare(
            "SELECT public_id,locale,status,review,title,created_at,COUNT(*) OVER() total FROM (" +
                sql +
                ") LIMIT ? OFFSET ?",
        )
            .bind(
                ...(comments ? creds.comments : creds.stories),
                size,
                (page - 1) * size,
            )
            .all<Owned & { total: number; created_at: string | null }>()
    ).results;
    const last = Math.ceil((items[0]?.total ?? 0) / size);
    if (page > 1 && !items.length) return c.notFound();
    return render(
        c,
        l,
        copy.device_title,
        <section class="write-page device-page" aria-labelledby="device-title">
            <header class="page-heading">
                <h1 id="device-title">{copy.device_title}</h1>
                <p>{copy.device_intro}</p>
            </header>
            {consumeTransferStatus(c) === "success" && (
                <p role="status">{copy.write_recovery_success}</p>
            )}
            <nav class="device-tabs" aria-label={copy.device_title}>
                {(["confessions", "comments"] as const).map((s) => {
                    const selected = (s === "comments") === comments;
                    return (
                        <a
                            class={
                                "button " +
                                (selected
                                    ? "button-primary"
                                    : "button-secondary")
                            }
                            aria-current={selected ? "page" : undefined}
                            href={device + "?section=" + s}
                        >
                            <Icon
                                name={
                                    s === "comments"
                                        ? "message-circle"
                                        : "pen-line"
                                }
                            />
                            {
                                l.account[
                                    ("my_" + s) as keyof Language["account"]
                                ]
                            }
                        </a>
                    );
                })}
                <a
                    class="button button-secondary"
                    href={base + "/write"}
                    data-device-draft="guest"
                    hidden
                >
                    <Icon name="pen-line" />
                    {l.states.draft}
                </a>
            </nav>
            {!items.length ? (
                <div class="empty-state device-empty">
                    <span class="empty-mark" aria-hidden="true"></span>
                    <p>{comments ? l.book.empty : copy.device_empty}</p>
                    <a class="button" href={comments ? base : base + "/write"}>
                        {comments ? l.title : copy.write_title}
                    </a>
                </div>
            ) : (
                <>
                    <div class="device-confession-list">
                        {items.map((item) => (
                            <article class="feed-card">
                                <p class="device-confession-status">
                                    {state(l, item)}
                                    {item.created_at && (
                                        <>
                                            {" "}
                                            ·{" "}
                                            <time
                                                datetime={iso(item.created_at)}
                                            >
                                                {item.created_at.slice(0, 10)}
                                            </time>
                                        </>
                                    )}
                                </p>
                                <h2>
                                    <a
                                        href={
                                            "/" +
                                            localized(item.locale).segment +
                                            (comments ? "/comment/" : "/my/") +
                                            item.public_id
                                        }
                                        lang={
                                            comments ? undefined : item.locale
                                        }
                                    >
                                        {comments ? (
                                            <>
                                                {l.participation.manage_comment}{" "}
                                                · <bdi>{item.title}</bdi>
                                            </>
                                        ) : (
                                            <bdi>
                                                {item.title ||
                                                    l.detail
                                                        .untitled_confession}
                                            </bdi>
                                        )}
                                    </a>
                                </h2>
                            </article>
                        ))}
                    </div>
                    <Pagination
                        l={l}
                        page={page}
                        last={last}
                        href={(n) =>
                            device +
                            "?section=" +
                            (comments ? "comments" : "confessions") +
                            (n > 1 ? "&page=" + n : "")
                        }
                    />
                </>
            )}
            <div class="device-page-actions">
                {!isHosted(c.env) && (await transferAvailable(c.env.DB)) && (
                    <a
                        class="button button-secondary"
                        href={base + "/my/transfer"}
                    >
                        {l.transition.transfer}
                    </a>
                )}
                {!!items.length && (
                    <a class="button" href={base + "/write"}>
                        <Icon name="pen-line" />
                        {copy.write_title}
                    </a>
                )}
            </div>
            <details class="device-recover">
                <summary>{l.book.restore}</summary>
                <Recovery l={l} csrf={csrf} action={base + "/my/recover"} />
            </details>
            {(!!items.length ||
                !!creds.stories[1] ||
                !!creds.stories[2] ||
                creds.stories[3] !== "[]" ||
                creds.comments[3] !== "[]" ||
                !!(await trustedSession(c)) ||
                (!!creds.stories[0] &&
                    !!(await c.env.DB.prepare(
                        "SELECT 1 FROM ownership WHERE session_hash=? AND legacy_owner IS NULL UNION ALL SELECT 1 FROM reader_comments WHERE owner_hash=? AND legacy_owner IS NULL LIMIT 1",
                    )
                        .bind(creds.stories[0], creds.stories[0])
                        .first()))) && (
                <details class="device-access">
                    <summary>{copy.device_forget}</summary>
                    <p id="device-forget-hint">
                        {copy.device_forget_hint} {l.book.separate}
                    </p>
                    <form method="post" action={device + "/forget"}>
                        <input
                            type="hidden"
                            name="_token"
                            value={csrf}
                            autocomplete="off"
                        />
                        <button
                            class="button button-secondary"
                            type="submit"
                            aria-describedby="device-forget-hint"
                        >
                            {copy.device_forget}
                        </button>
                    </form>
                </details>
            )}
        </section>,
    );
});
deviceRoutes.post("/:locale/my/device/forget", async (c) => {
    const creds = await grants(c);
    // Preserve aggregate support and reaction counts without leaving the old
    // cookie in control of them. The rotation trigger also retires that browser,
    // revokes transfer/MFA sessions and keeps all changes in this transaction.
    // This random replacement is intentionally never issued to a browser.
    const retired = await stagedSession(c);
    // The reader session cookie may have expired since the browser was trusted.
    const remembered = await trustedSession(c);
    await c.env.DB.batch([
        ...(remembered
            ? [
                  c.env.DB.prepare(
                      "DELETE FROM staff_sessions WHERE hash=?",
                  ).bind(remembered),
              ]
            : []),
        c.env.DB.prepare(
            "UPDATE ownership SET session_hash=NULL,owner_hash=NULL,device_hash=NULL,credential_version=credential_version+1 WHERE story IN (" +
                granted +
                ")",
        ).bind(...creds.stories),
        c.env.DB.prepare(
            "UPDATE reader_comments AS m SET owner_hash=NULL,owner_cookie_hash=NULL,device_hash=NULL,credential_version=credential_version+1 WHERE " +
                commentsGranted,
        ).bind(...creds.comments),
        c.env.DB.prepare(
            "INSERT INTO session_rotations(old,hash) SELECT ?,? WHERE ? IS NOT NULL AND NOT EXISTS(SELECT 1 FROM reader_participants WHERE seed=? OR previous=?)",
        ).bind(
            retired.old,
            retired.hash,
            retired.old,
            retired.old,
            retired.old,
        ),
    ]);
    forgetSession(c);
    return c.redirect("/" + c.req.param("locale") + "/my/device", 302);
});
deviceRoutes.get("/:locale/my/:id/recover", (c) => {
    if (!safeId(c.req.param("id"))) return c.notFound();
    const l = lang(c.req.param("locale"))!,
        title = l.guest.write_recover_title;
    return render(
        c,
        l,
        title,
        <section class="write-page">
            <h1>{title}</h1>
            <Recovery l={l} csrf={csrfToken(c)} action={c.req.path} />
        </section>,
    );
});
deviceRoutes.on(
    "POST",
    ["/:locale/my/recover", "/:locale/my/:id/recover"],
    async (c) => {
        const l = lang(c.req.param("locale")!)!,
            id = c.req.param("id"),
            f = await c.req.parseBody({ all: true }),
            code = f.recovery_code;
        if (
            (id && !safeId(id)) ||
            (f.remember_device !== undefined && f.remember_device !== "1") ||
            typeof code !== "string" ||
            !/^[\w-]+$/.test(code) ||
            code.length < catalog.reader.minRecovery ||
            code.length > catalog.reader.maxRecovery
        )
            return c.notFound();
        const proof = await recoveryHash(c, code),
            next = freshToken(),
            remember = f.remember_device === "1",
            rotation = await stagedSession(c, remember),
            replacement = await recoveryHash(c, next);
        const found = await reclaim<{ public_id: string }>(
            c,
            "story",
            rotation,
            replacement,
            c.env.DB.prepare(
                "UPDATE ownership SET session_hash=?,owner_hash=NULL,device_hash=?,recovery_hash=?,credential_version=credential_version+1 WHERE recovery_hash=? AND legacy_owner IS NULL AND EXISTS(SELECT 1 FROM stories WHERE id=ownership.story AND (? IS NULL OR public_id=?) AND deleted_at IS NULL AND status!='deleted') RETURNING (SELECT public_id FROM stories WHERE id=ownership.story) AS public_id",
            ).bind(
                rotation.hash,
                rotation.device,
                replacement,
                proof,
                id ?? null,
                id ?? null,
            ),
        );
        if (!found) {
            if (!id) {
                const comment = await c.env.DB.prepare(
                    "SELECT m.public_id,s.locale FROM reader_comments m JOIN stories s ON s.id=m.story WHERE m.recovery_hash=? AND m.legacy_owner IS NULL AND m.status!='deleted' AND s.status!='deleted' AND s.deleted_at IS NULL",
                )
                    .bind(proof)
                    .first<{ public_id: string; locale: string }>();
                if (comment)
                    return recoverComment(
                        c,
                        localized(comment.locale),
                        comment.public_id,
                        code,
                        remember,
                    );
            }
            return c.notFound();
        }
        const g = l.guest;
        return render(
            c,
            l,
            g.write_recovery_success,
            <section class="write-page submission-result">
                <h1>{g.write_recovery_success}</h1>
                <p>{g.write_recovery_once}</p>
                <code dir="ltr">{next}</code>
                <p>
                    <a
                        class="button"
                        href={"/" + l.segment + "/my/" + found.public_id}
                    >
                        {g.write_owner_link}
                    </a>
                </p>
            </section>,
        );
    },
);

deviceRoutes.get("/:locale/my/:id", async (c) => {
    const id = c.req.param("id");
    if (!safeId(id)) return c.notFound();
    const story = await c.env.DB.prepare(privateStory + " AND s.public_id=?")
        .bind(...(await grants(c)).stories, id)
        .first<Owned>();
    if (!story) return c.notFound();
    const l = lang(c.req.param("locale"))!,
        base = new URL(c.req.url).origin + "/" + l.segment,
        csrf = csrfToken(c),
        g = l.guest;
    const canWithdraw = ["unpublished", "public"].includes(story.status);
    const action = canWithdraw ? "withdraw" : "republish";
    const fields = () => (
        <>
            <input
                type="hidden"
                name="_token"
                value={csrf}
                autocomplete="off"
            />
            <input type="hidden" name="idempotency_key" value={requestKey()} />
            <input
                type="hidden"
                name="expected_lock_version"
                value={story.version}
            />
        </>
    );
    return render(
        c,
        l,
        g.write_status_title,
        <section class="write-page submission-result">
            <h1>{g.write_status_title}</h1>
            <p>
                {story.status === "withdrawn"
                    ? g.write_withdrawn
                    : state(l, story)}
            </p>
            {story.status === "public" && (
                <a
                    href={
                        "/" +
                        localized(story.locale).segment +
                        "/confession/" +
                        id
                    }
                >
                    {g.read_published}
                </a>
            )}
            <article lang={story.locale}>
                <h2 dir="auto">{story.title}</h2>
                <p dir="auto">{story.body}</p>
            </article>
            {story.review && story.status !== "unpublished" && (
                <p>
                    {story.republish_requested_at && story.review === "pending"
                        ? g.write_republish_pending
                        : l.states[story.review as keyof Language["states"]]}
                </p>
            )}
            {story.moderator_message &&
                (story.review === "changes_requested" ||
                    story.review === "rejected") && (
                    <aside class="status status-info" data-nosnippet="">
                        <strong>{l.moderation.author_message}</strong>
                        <p dir="auto">{story.moderator_message}</p>
                    </aside>
                )}
            {story.status === "hidden" && (
                <a
                    href={
                        "/" +
                        localized(story.locale).segment +
                        "/appeal/confession/" +
                        id
                    }
                >
                    {l.report.appeal_title}
                </a>
            )}
            <WriteRevision {...{ l, story, csrf, base }} />
            {canWithdraw && (
                <form method="post" action={c.req.path + "/reviews"}>
                    {fields()}
                    <input
                        type="hidden"
                        name="open"
                        value={story.reviews_open ? "0" : "1"}
                    />
                    <button class="button button-secondary" type="submit">
                        {story.reviews_open
                            ? l.participation.reviews_close
                            : l.participation.reviews_open}
                    </button>
                </form>
            )}
            {(canWithdraw ||
                (story.status === "withdrawn" &&
                    !!story.approved &&
                    !story.republish_requested_at)) && (
                <form
                    class="write-form"
                    method="post"
                    action={c.req.path + "/" + action}
                >
                    {fields()}
                    <label class="age-confirmation">
                        <input
                            name={"confirm_" + action}
                            type="checkbox"
                            required
                            value="1"
                        />
                        {canWithdraw
                            ? g.write_confirm_withdraw
                            : g.write_confirm_republish}
                    </label>
                    <button type="submit" class="button button-secondary">
                        {canWithdraw ? g.write_withdraw : g.write_republish}
                    </button>
                </form>
            )}
            <a href={base + "/my"}>{g.device_title}</a>
        </section>,
    );
});
deviceRoutes.post(
    "/:locale/my/:id/:operation{withdraw|republish|reviews}",
    async (c) => {
        const id = c.req.param("id"),
            op = c.req.param("operation"),
            data = await c.req.parseBody({ all: true }),
            key = data.idempotency_key;
        if (!safeId(id)) return c.notFound();
        const reviews = op === "reviews",
            expected = reviews ? 0 : Number(data.expected_lock_version);
        if (
            !validKey(key) ||
            (!reviews &&
                (typeof data.expected_lock_version !== "string" ||
                    !/^[1-9]\d*$/.test(data.expected_lock_version) ||
                    !Number.isSafeInteger(expected) ||
                    expected < 1 ||
                    data["confirm_" + op] !== "1")) ||
            (reviews && data.open !== "0" && data.open !== "1")
        )
            return c.body(null, 422);
        const action = reviews
            ? data.open === "1"
                ? "reviews_open"
                : "reviews_close"
            : op;
        const command = await recoveryHash(
            c,
            "owner|" + id + "|" + op + "|" + key,
        );
        const args = (await grants(c)).stories;
        const ready = reviews
            ? "s.status IN ('public','unpublished')"
            : op === "withdraw"
              ? "s.status IN ('public','unpublished') AND s.version>=?"
              : "s.status='withdrawn' AND s.approved=1 AND s.republish_requested_at IS NULL AND s.version=?";
        // Authorization and version checks run inside the same write as the transition.
        // Replaying the same command may return its receipt, never execute a second trigger.
        const result = await c.env.DB.prepare(
            "INSERT INTO owner_actions(command,story,action,expected,occurred_at) SELECT ?,s.id,?,?,? FROM stories s WHERE s.public_id=? AND s.deleted_at IS NULL AND s.status!='deleted' AND s.id IN (" +
                granted +
                ") AND ((" +
                ready +
                ") OR EXISTS(SELECT 1 FROM owner_actions WHERE command=?)) ON CONFLICT(command) DO UPDATE SET command=excluded.command WHERE story=excluded.story AND action=excluded.action AND expected=excluded.expected RETURNING story",
        )
            .bind(
                command,
                action,
                expected,
                c.get("now"),
                id,
                ...args,
                ...(reviews ? [] : [expected]),
                command,
            )
            .first();
        if (!result) {
            const owned = await c.env.DB.prepare(
                "SELECT 1 FROM stories WHERE public_id=? AND deleted_at IS NULL AND status!='deleted' AND id IN (" +
                    granted +
                    ")",
            )
                .bind(id, ...args)
                .first();
            return owned ? c.body(null, 409) : c.notFound();
        }
        return c.redirect("/" + c.req.param("locale") + "/my/" + id, 302);
    },
);
