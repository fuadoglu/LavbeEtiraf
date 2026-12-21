import { compare, genSaltSync } from "bcryptjs";
import { Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import type { Child } from "hono/jsx";
import { lang, languages, type Language } from "./data";
import { type ReaderApp, type ReaderContext, safeId, latest } from "./grants";
import { Page } from "./view";
import { Pagination } from "./search-page";
import {
    csrfToken,
    freshToken,
    recoveryHash,
    sessionHash,
    stagedSession,
} from "./session";
import catalog from "../.generated/catalog.json";

export const transfer = new Hono<ReaderApp>();
const start = "/:locale/my/transfer";
// The historical account transfer flow has no public identity provider.
// Keep every step (including GET, selection and logout) inside the lab.
transfer.use(start + "/*", async (c, next) =>
    c.env.LAB === "synthetic" && !c.env.WORKSPACE && !c.env.PRODUCTION
        ? next()
        : c.notFound(),
);
const settings = catalog.transfer;
const options = {
    secure: true,
    httpOnly: true,
    sameSite: "Strict",
    path: "/",
} as const;
const notice = "__Host-lavbe-transfer-notice";
const path = (l: Language) => "/" + l.segment + "/my/transfer";
const language = (c: ReaderContext) => lang(c.req.param("locale") ?? "");
const access =
    " FROM transfer_access p JOIN transferable_items i ON i.account_id=p.account_id WHERE p.session_hash=? ";
export async function transferAvailable(db: D1Database) {
    return !!(await db
        .prepare("SELECT 1 FROM transferable_accounts LIMIT 1")
        .first());
}
export function consumeTransferStatus(c: ReaderContext) {
    const value = getCookie(c, notice);
    if (value) deleteCookie(c, notice, options);
    return value === "invalid" || value === "success" ? value : undefined;
}
function redirect(
    c: ReaderContext,
    l: Language,
    result: "invalid" | "success",
    done = false,
) {
    // Feedback only. This cookie never grants access or carries a submitted value.
    setCookie(c, notice, result, { ...options, maxAge: 60 });
    return c.redirect(done ? "/" + l.segment + "/my" : path(l), 302);
}
const Token = ({ c }: { c: ReaderContext }) => (
    <input
        type="hidden"
        name="_token"
        value={csrfToken(c)}
        autocomplete="off"
    />
);
function page(c: ReaderContext, l: Language, content: Child, exit = true) {
    const t = l.transition,
        status = consumeTransferStatus(c);
    return c.html(
        <Page
            language={l}
            title={t.transfer}
            heading={t.transfer}
            origin={new URL(c.req.url).origin}
            rows={[]}
            csrf={csrfToken(c)}
            returnTo={path(l)}
            iconName="user-round"
            content={
                <section
                    class="write-page account-page"
                    aria-labelledby="transfer-title"
                >
                    <header class="page-heading">
                        <h1 id="transfer-title">{t.transfer}</h1>
                        <p>{t.intro}</p>
                    </header>
                    {status === "success" && (
                        <p role="status">{l.guest.write_recovery_success}</p>
                    )}
                    {status === "invalid" && <p role="alert">{t.invalid}</p>}
                    {content}
                    {exit && (
                        <form method="post" action={path(l) + "/exit"}>
                            <Token c={c} />
                            <button
                                class="button button-secondary"
                                type="submit"
                            >
                                {l.account.logout}
                            </button>
                        </form>
                    )}
                </section>
            }
        />,
    );
}

function verifyForm(c: ReaderContext, l: Language) {
    return page(
        c,
        l,
        <>
            <form class="write-form" method="post" action={path(l)}>
                <Token c={c} />
                <div class="form-field">
                    <label for="email">{l.account.email}</label>
                    <input
                        id="email"
                        name="email"
                        type="email"
                        autocomplete="username"
                        required
                    />
                </div>
                <div class="form-field">
                    <label for="password">{l.transferPassword}</label>
                    <input
                        id="password"
                        name="password"
                        type="password"
                        autocomplete="current-password"
                        required
                    />
                </div>
                <button class="button button-primary" type="submit">
                    {l.transition.verify}
                </button>
            </form>
            <a href={"/" + l.segment + "/my"}>{l.ui.back}</a>
        </>,
        false,
    );
}
type Kind = "confession" | "comment";
type Item = {
    item: string;
    title: string;
    created_at: string | null;
    total: number;
};
function list(
    c: ReaderContext,
    l: Language,
    kind: Kind,
    items: Item[],
    n: number,
) {
    if (!items.length) return null;
    return (
        <section class="account-panel">
            <h2>
                {kind === "comment"
                    ? l.account.my_comments
                    : l.account.my_confessions}
            </h2>
            {items.map((row) => (
                <article class="account-item">
                    <div class="account-item-copy">
                        <bdi>{row.title}</bdi>
                        <span class="account-item-meta">
                            {row.created_at?.slice(0, 10)}
                        </span>
                    </div>
                    <form method="post" action={path(l) + "/select"}>
                        <Token c={c} />
                        <input type="hidden" name="kind" value={kind} />
                        <input type="hidden" name="item" value={row.item} />
                        <button class="button button-secondary" type="submit">
                            {l.guest.write_recovery_code}
                        </button>
                    </form>
                </article>
            ))}
            <Pagination
                l={l}
                page={n}
                last={Math.ceil(items[0]!.total / settings.pageSize)}
                href={(to) => path(l) + "?" + kind + "s_page=" + to}
            />
        </section>
    );
}
transfer.get(start, async (c) => {
    const l = language(c),
        db = c.env.DB;
    if (!l || !c.env.TEST_KEY || !(await transferAvailable(db)))
        return c.notFound();
    const sid = await sessionHash(c, true);
    if (
        !(await db
            .prepare("SELECT 1" + access + "LIMIT 1")
            .bind(sid)
            .first())
    )
        return verifyForm(c, l);
    const pageNumber = (key: string) => Number(c.req.query(key) ?? 1);
    const stories = pageNumber("confessions_page"),
        comments = pageNumber("comments_page"),
        size = settings.pageSize;
    if (
        [stories, comments].some(
            (n) => n < 1 || !Number.isSafeInteger(n * size),
        )
    )
        return c.notFound();
    // Both lists check the live grant again and select only private list labels.
    const [a, b] = await db.batch<Item>([
        db
            .prepare(
                "SELECT s.public_id AS item,COALESCE(r.title,s.title,s.author_alias) AS title,COALESCE(r.submitted_at,s.published_at) AS created_at,COUNT(*) OVER() total FROM stories s" +
                    latest +
                    "WHERE s.id IN (SELECT i.item_id" +
                    access +
                    "AND i.kind='confession') ORDER BY s.id DESC LIMIT ? OFFSET ?",
            )
            .bind(sid, size, (stories - 1) * size),
        db
            .prepare(
                "SELECT public_id AS item,author_alias AS title,created_at,COUNT(*) OVER() total FROM reader_comments WHERE id IN (SELECT i.item_id" +
                    access +
                    "AND i.kind='comment') ORDER BY id DESC LIMIT ? OFFSET ?",
            )
            .bind(sid, size, (comments - 1) * size),
    ]);
    return page(
        c,
        l,
        <>
            {list(c, l, "confession", a!.results, stories)}
            {list(c, l, "comment", b!.results, comments)}
        </>,
    );
});

transfer.post(start, async (c) => {
    const l = language(c),
        db = c.env.DB;
    if (!l || c.env.LAB !== "synthetic") return c.notFound();
    const rotation = await stagedSession(c);
    if (rotation.old)
        await db
            .prepare("DELETE FROM transfer_proofs WHERE session_hash=?")
            .bind(rotation.old)
            .run();
    const { email, password } = await c.req.parseBody({ all: true });
    if (
        typeof email !== "string" ||
        email.length > settings.email ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
        typeof password !== "string" ||
        !password ||
        [...password].length > settings.password ||
        password.includes("\0")
    )
        return redirect(c, l, "invalid");
    const minimum = new Promise((resolve) =>
        setTimeout(resolve, settings.timeboxMs),
    );
    const account = await db
        .prepare(
            "SELECT id,password_hash,auth_version FROM transferable_accounts WHERE login_hash=?",
        )
        .bind(
            await recoveryHash(
                c,
                "transfer-email:" + email.trim().toLowerCase(),
            ),
        )
        .first<{ id: string; password_hash: string; auth_version: number }>();
    // Compare via bcrypt even for unknown addresses. Unsupported formats fail closed.
    const valid =
        account &&
        /^\$2[aby]\$(0[4-9]|1[0-4])\$[./0-9A-Za-z]{53}$/.test(
            account.password_hash,
        );
    const credential = valid
        ? account.password_hash
        : genSaltSync(settings.rounds) + "A".repeat(31);
    const match = await compare(password, credential).catch(() => false);
    await minimum;
    if (!valid || !match) return redirect(c, l, "invalid");
    // Rotation moves only this anonymous session's other items, inside the same D1 statement.
    const proof = await db
        .prepare(
            "INSERT INTO transfer_proofs(session_hash,rotated_from,account_id,expires) SELECT ?,?,id,unixepoch()+? FROM transferable_accounts WHERE id=? AND auth_version=? ON CONFLICT DO NOTHING RETURNING 1",
        )
        .bind(
            rotation.hash,
            rotation.old,
            settings.minutes * 60,
            account.id,
            account.auth_version,
        )
        .first();
    if (!proof) return redirect(c, l, "invalid");
    rotation.commit();
    setCookie(c, "__Host-lavbe-csrf", freshToken(), options);
    deleteCookie(c, notice, options);
    return c.redirect(path(l), 302);
});

transfer.post(start + "/select", async (c) => {
    const l = language(c),
        sid = await sessionHash(c, false);
    if (!l || !sid) return c.notFound();
    const { item, kind } = await c.req.parseBody({ all: true });
    if (
        (kind !== "comment" && kind !== "confession") ||
        typeof item !== "string" ||
        !safeId(item)
    )
        return c.notFound();
    const code = freshToken();
    const selected = await c.env.DB.prepare(
        "UPDATE transfer_proofs SET kind=?,item=?,code_hash=?,credential_version=i.credential_version FROM transferable_items i WHERE session_hash=? AND expires>unixepoch() AND transfer_proofs.account_id=i.account_id AND i.kind=? AND i.item=? AND EXISTS(SELECT 1 FROM transfer_access a WHERE a.session_hash=transfer_proofs.session_hash) RETURNING (SELECT locale FROM transferable_items WHERE kind=? AND item=?) AS locale",
    )
        .bind(
            kind,
            item,
            await recoveryHash(c, code),
            sid,
            kind,
            item,
            kind,
            item,
        )
        .first<{ locale: string }>();
    const ownerLanguage = languages.find((x) => x.code === selected?.locale);
    if (!ownerLanguage) return c.notFound();
    const link =
        new URL(c.req.url).origin +
        "/" +
        ownerLanguage.segment +
        (kind === "comment" ? "/comment/" : "/my/") +
        item +
        "/recover";
    return page(
        c,
        l,
        <section class="submission-result">
            <p>{l.transition.confirm}</p>
            <code dir="ltr">{link}</code>
            <code dir="ltr">{code}</code>
            <form
                class="write-form"
                method="post"
                action={path(l) + "/confirm"}
            >
                <Token c={c} />
                <div class="form-field">
                    <label for="recovery_code">
                        {l.guest.write_recovery_code}
                    </label>
                    <input
                        id="recovery_code"
                        name="recovery_code"
                        type="password"
                        autocomplete="off"
                        required
                    />
                </div>
                <button type="submit" class="button button-primary">
                    {l.transition.transfer}
                </button>
            </form>
            <a href={path(l)}>{l.ui.back}</a>
        </section>,
    );
});
transfer.post(start + "/confirm", async (c) => {
    const l = language(c),
        sid = await sessionHash(c, false),
        db = c.env.DB;
    if (!l || !sid) return c.notFound();
    const selection = await db
        .prepare(
            "SELECT kind,code_hash FROM transfer_access WHERE session_hash=? AND code_hash IS NOT NULL",
        )
        .bind(sid)
        .first<{ kind: Kind; code_hash: string }>();
    if (!selection) return c.notFound();
    const code = (await c.req.parseBody({ all: true })).recovery_code;
    const hash =
        typeof code === "string" && /^[\w-]{43}$/.test(code)
            ? await recoveryHash(c, code)
            : null;
    const encoder = new TextEncoder();
    if (
        !hash ||
        !crypto.subtle.timingSafeEqual(
            encoder.encode(hash),
            encoder.encode(selection.code_hash),
        )
    )
        return redirect(c, l, "invalid");
    // Ignore item IDs supplied on confirm. Recheck expiry, staff flags, current ownership,
    // parent visibility for deletion, credential version and the selected hash atomically.
    const target =
        "(SELECT i.item_id" +
        access +
        "AND p.kind=? AND i.kind=p.kind AND i.item=p.item AND i.credential_version=p.credential_version AND p.code_hash=?)";
    const release =
        selection.kind === "comment"
            ? "UPDATE reader_comments SET owner_hash=?,owner_cookie_hash=NULL,device_hash=NULL,recovery_hash=?,legacy_owner=NULL,credential_version=credential_version+1 WHERE id="
            : "UPDATE ownership SET session_hash=?,owner_hash=NULL,device_hash=NULL,recovery_hash=?,legacy_owner=NULL,credential_version=credential_version+1 WHERE story=";
    const success = await db
        .prepare(release + target + " RETURNING 1")
        .bind(sid, hash, sid, selection.kind, hash)
        .first();
    if (!success) return c.notFound();
    const more = await db
        .prepare("SELECT 1" + access + "LIMIT 1")
        .bind(sid)
        .first();
    if (!more)
        await db
            .prepare("DELETE FROM transfer_proofs WHERE session_hash=?")
            .bind(sid)
            .run();
    return redirect(c, l, "success", !more);
});
transfer.post(start + "/exit", async (c) => {
    const l = language(c),
        sid = await sessionHash(c, false);
    if (!l) return c.notFound();
    if (sid)
        await c.env.DB.prepare(
            "DELETE FROM transfer_proofs WHERE session_hash=?",
        )
            .bind(sid)
            .run();
    return c.redirect("/" + l.segment + "/my", 302);
});
