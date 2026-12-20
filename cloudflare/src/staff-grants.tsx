import { compare, hash } from "bcryptjs";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import catalog from "../.generated/catalog.json";
import {
    isProduction,
    lang,
    languages,
    type Bindings,
    type Language,
} from "./data";
import type { ReaderApp, ReaderContext } from "./grants";
import { Pagination } from "./search-page";
import { csrfToken, freshToken, recoveryHash } from "./session";
import {
    activeAdminSql,
    currentStaff,
    freshAdminSql,
    syntheticEmail,
} from "./staff-auth";
import { audit, mail } from "./staff-effects";
import { StaffPage } from "./staff-shell";
import { requestKey, validKey } from "./support";

export const staffGrants = new Hono<ReaderApp>();
const base = "/:locale/moderation";
const limits = catalog.staff;
const epoch = () => Math.floor(Date.now() / 1000);
const active = "active=1 AND revoked_at IS NULL";
const eligible =
    "u.verified_at IS NOT NULL AND u.disabled_at IS NULL AND (u.activated_at IS NOT NULL OR EXISTS(SELECT 1 FROM staff_grants g WHERE g.user_id=u.id))";
const member =
    "u.disabled_at IS NULL AND u.verified_at IS NOT NULL AND EXISTS(SELECT 1 FROM staff_grants g WHERE g.user_id=u.id AND " +
    active +
    ")";
const cookie = {
    secure: true,
    httpOnly: true,
    sameSite: "Strict",
    path: "/",
} as const;
const setupNotice = "__Host-lavbe-staff-notice",
    grantNotice = "__Host-lavbe-grant-notice";
const address = (l: Language) => "/" + l.segment + "/moderation";
const length = (s: string) => Array.from(s).length;
const encoder = new TextEncoder();

async function fields(c: ReaderContext) {
    const result: Record<string, string> = Object.create(null);
    try {
        for (const [k, v] of await c.req.formData()) {
            if (
                typeof v !== "string" ||
                !/^[a-z_]+$/.test(k) ||
                Object.hasOwn(result, k) ||
                v.includes("\0")
            )
                return;
            result[k] = v;
        }
        return result;
    } catch {
        return;
    }
}

async function inviteDigest(env: Bindings, email: string, code?: string) {
    if (!env.TEST_KEY?.startsWith("base64:"))
        throw Error("Missing synthetic binding");
    const key = await crypto.subtle.importKey(
        "raw",
        encoder.encode(env.TEST_KEY),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"],
    );
    const data = encoder.encode(
        JSON.stringify(["staff-invitation", email, code ?? null]),
    );
    return Array.from(
        new Uint8Array(await crypto.subtle.sign("HMAC", key, data)),
        (b) => b.toString(16).padStart(2, "0"),
    ).join("");
}

// Local counterpart to lavbe:staff:invite. It is intentionally not an HTTP
// handler. Delivery and replacement are atomic, and setup never grants a role.
export async function issueStaffInvitation(
    env: Bindings,
    email: string,
    name: string,
    locale: string,
    reset = false,
): Promise<boolean> {
    email = email.trim().toLowerCase();
    name = reset ? "" : name.trim();
    const l = lang(locale.toLowerCase());
    if (
        env.LAB !== "synthetic" ||
        !env.TEST_KEY ||
        !l ||
        !syntheticEmail(email) ||
        email.length > limits.emailLimit ||
        (!reset &&
            (!name ||
                length(name) > limits.nameLimit ||
                /[\x00-\x1f\x7f]/.test(name)))
    )
        return false;
    const code = freshToken(),
        recipient = await inviteDigest(env, email);
    const source = reset
        ? "SELECT ?,?,u.id,?,?,u.version,unixepoch()+? FROM staff_users u WHERE u.email=? AND " +
          member
        : "SELECT ?,?,?,?,?,NULL,unixepoch()+? WHERE NOT EXISTS(SELECT 1 FROM staff_users WHERE email=?)";
    const issue = env.DB.prepare(
        "INSERT INTO staff_invitations(recipient,code_hash,user_id,display_name,locale,expected_version,expires) " +
            source +
            " ON CONFLICT(recipient) DO UPDATE SET code_hash=excluded.code_hash,user_id=excluded.user_id,display_name=excluded.display_name,locale=excluded.locale,expected_version=excluded.expected_version,expires=excluded.expires RETURNING 1",
    ).bind(
        recipient,
        await inviteDigest(env, email, code),
        ...(reset ? [] : [crypto.randomUUID()]),
        name,
        l.code,
        limits.invitationMinutes * 60,
        email,
    );
    try {
        const [sent] = await env.DB.batch([
            issue,
            await mail(env, "invite", email, code),
        ]);
        return sent?.results.length === 1;
    } catch {
        return false;
    }
}

function setupResult(c: ReaderContext, l: Language, done: boolean) {
    setCookie(c, setupNotice, done ? "setup" : "invalid", {
        ...cookie,
        maxAge: 60,
    });
    return c.redirect(address(l) + (done ? "/login" : "/setup"), 302);
}

staffGrants.get(base + "/setup", (c) => {
    const l = lang(c.req.param("locale") ?? "");
    if (!l || c.env.LAB !== "synthetic") return c.notFound();
    const csrf = csrfToken(c),
        notice = getCookie(c, setupNotice);
    if (notice === "invalid") deleteCookie(c, setupNotice, cookie);
    const field = (
        key: string,
        label: string,
        autocomplete: string,
        type: string,
        max: number,
        min?: number,
    ) => (
        <div class="form-field">
            <label for={key}>{label}</label>
            <input
                id={key}
                name={key}
                type={type}
                required
                autocomplete={autocomplete}
                maxlength={max}
                minlength={min}
                autocapitalize="none"
                spellcheck={false}
            />
        </div>
    );
    return c.html(
        <StaffPage
            l={l}
            title={l.transition.staff}
            staff={undefined}
            csrf={csrf}
        >
            <section class="moderation-auth">
                <h1>{l.transition.staff}</h1>
                <p>
                    {l.transition.invitation.replace(
                        ":minutes",
                        String(limits.invitationMinutes),
                    )}
                </p>
                {notice === "invalid" && (
                    <p role="alert">{l.transition.invalid}</p>
                )}
                <form method="post" action={address(l) + "/setup"}>
                    <input
                        type="hidden"
                        name="_token"
                        value={csrf}
                        autocomplete="off"
                    />
                    {field(
                        "email",
                        l.moderation.email,
                        "username",
                        "email",
                        limits.emailLimit,
                    )}
                    {field(
                        "confirmation_code",
                        l.moderation.profile_email_code,
                        "one-time-code",
                        "text",
                        catalog.reader.maxRecovery,
                    )}
                    {field(
                        "password",
                        l.account.password,
                        "new-password",
                        "password",
                        limits.maxPassword,
                        limits.minPassword,
                    )}
                    {field(
                        "password_confirmation",
                        l.account.password_confirmation,
                        "new-password",
                        "password",
                        limits.maxPassword,
                        limits.minPassword,
                    )}
                    <button class="button button-primary" type="submit">
                        {l.account.reset_password}
                    </button>
                    <a href={address(l) + "/login"}>
                        {l.moderation.login_title}
                    </a>
                </form>
            </section>
        </StaffPage>,
    );
});

staffGrants.post(base + "/setup", async (c) => {
    const l = lang(c.req.param("locale") ?? "");
    if (!l || c.env.LAB !== "synthetic") return c.notFound();
    const form = await fields(c),
        email = form?.email?.trim().toLowerCase(),
        password = form?.password,
        code = form?.confirmation_code;
    const fail = () => setupResult(c, l, false);
    if (
        !email ||
        !syntheticEmail(email) ||
        email.length > limits.emailLimit ||
        !code ||
        code.length > catalog.reader.maxRecovery ||
        !password ||
        password !== form?.password_confirmation ||
        !password.trim() ||
        length(password) < limits.minPassword ||
        length(password) > limits.maxPassword ||
        encoder.encode(password).length > limits.passwordBytes
    )
        return fail();
    const db = c.env.DB,
        recipient = await inviteDigest(c.env, email),
        proof = await inviteDigest(c.env, email, code);
    const claim = "i.recipient=? AND i.code_hash=? AND i.expires>unixepoch()";
    const invite = await db
        .prepare(
            "SELECT i.user_id,i.expected_version,u.password_hash FROM staff_invitations i " +
                "LEFT JOIN staff_users u ON u.id=i.user_id AND u.email=? WHERE " +
                claim,
        )
        .bind(email, recipient, proof)
        .first<{
            user_id: string;
            expected_version: number | null;
            password_hash: string | null;
        }>();
    if (!invite) return fail();
    const reset = invite.expected_version !== null;
    if (
        reset &&
        (!invite.password_hash ||
            (await compare(password, invite.password_hash)))
    )
        return fail();
    const replacement = await hash(password, limits.rounds);
    // Verify the original invitation, identity, credential version and active
    // grant again after bcrypt. A successful write consumes its invite by trigger.
    const write = reset
        ? db
              .prepare(
                  "UPDATE staff_users AS u SET password_hash=?,version=version+1,activated_at=coalesce(activated_at,unixepoch()) " +
                      "WHERE u.id=? AND u.email=? AND u.password_hash=? AND " +
                      member +
                      " AND EXISTS(SELECT 1 FROM staff_invitations i WHERE i.user_id=u.id AND i.expected_version=u.version AND " +
                      claim +
                      ") RETURNING id",
              )
              .bind(
                  replacement,
                  invite.user_id,
                  email,
                  invite.password_hash,
                  recipient,
                  proof,
              )
        : db
              .prepare(
                  "INSERT INTO staff_users(id,name,email,password_hash,verified_at,activated_at) " +
                      "SELECT i.user_id,i.display_name,?,?,unixepoch(),unixepoch() FROM staff_invitations i " +
                      "WHERE i.user_id=? AND i.expected_version IS NULL AND " +
                      claim +
                      " ON CONFLICT DO NOTHING RETURNING id",
              )
              .bind(email, replacement, invite.user_id, recipient, proof);
    const [accepted] = await db.batch([
        write,
        audit(
            c,
            "staff_cli",
            reset ? "staff_password_reset" : "staff_invitation_accepted",
            invite.user_id,
        ),
    ]);
    return setupResult(c, l, accepted?.results.length === 1);
});

type Grant = {
    id: string;
    user_id: string;
    role: "admin" | "moderator";
    locale: string;
    email: string;
    enabled: number;
    total: number;
};
type Candidate = { id: string; email: string; total: number };
function commandInputs(l: Language, csrf: string, id: string) {
    return (
        <>
            <input
                type="hidden"
                name="_token"
                value={csrf}
                autocomplete="off"
            />
            <input type="hidden" name="idempotency_key" value={requestKey()} />
            <div class="form-field">
                <label for={id}>{l.moderation.grant_reason}</label>
                <textarea
                    id={id}
                    name="reason"
                    rows={id === "reason" ? 3 : 2}
                    required
                    minlength={limits.reasonMin}
                    maxlength={limits.reasonMax}
                ></textarea>
            </div>
        </>
    );
}

function requestedPage(value: string | undefined, size: number) {
    if (value === undefined) return 1;
    return /^[1-9]\d*$/.test(value) &&
        Number.isSafeInteger(Number(value) * size)
        ? Number(value)
        : 0;
}

async function index(c: ReaderContext) {
    const l = lang(c.req.param("locale") ?? ""),
        staff = await currentStaff(c);
    if (!l || !staff?.admin) return c.notFound();
    const q = new URL(c.req.url).searchParams;
    if (
        [...q.keys()].some(
            (k) =>
                !["users_page", "grants_page"].includes(k) ||
                q.getAll(k).length !== 1,
        )
    )
        return c.notFound();
    const form: Record<string, string> | undefined =
        c.req.method === "POST" ? await fields(c) : {};
    if (!form) return c.body(null, 422);
    const term = form.user_search?.trim() ?? "";
    if (length(term) > limits.emailLimit) return c.body(null, 422);
    const page = (field: string, size: number) =>
        requestedPage(
            (form.page_for === field ? form.page : form[field]) ??
                q.get(field) ??
                undefined,
            size,
        );
    const gp = page("grants_page", limits.pageSize),
        up = page("users_page", limits.userLookup);
    if (!gp || !up) return c.notFound();
    const guard = [staff.session, epoch()];
    const [allowed, list, matches] = await c.env.DB.batch([
        c.env.DB.prepare(activeAdminSql).bind(...guard),
        c.env.DB.prepare(
            "SELECT CAST(g.id AS TEXT) id,g.user_id,g.role,g.locale,u.email,(g.active=1 AND g.revoked_at IS NULL) enabled,COUNT(*) OVER() total " +
                "FROM staff_grants g JOIN staff_users u ON g.user_id=u.id WHERE EXISTS(" +
                activeAdminSql +
                ") ORDER BY g.role,g.locale,g.id LIMIT ? OFFSET ?",
        ).bind(...guard, limits.pageSize, (gp - 1) * limits.pageSize),
        c.env.DB.prepare(
            "SELECT u.id,u.email,COUNT(*) OVER() total FROM staff_users u WHERE ?<>'' AND u.id<>? AND " +
                eligible +
                " AND (instr(u.email,?)>0 OR instr(lower(u.name),lower(?))>0) AND EXISTS(" +
                activeAdminSql +
                ") ORDER BY u.email,u.id LIMIT ? OFFSET ?",
        ).bind(
            term,
            staff.id,
            term.toLowerCase(),
            term,
            ...guard,
            limits.userLookup,
            (up - 1) * limits.userLookup,
        ),
    ]);
    const addressLabel = (email: string, id: string) =>
        isProduction(c.env) && id === staff.id ? staff.name : email;
    const grants = (list?.results ?? []) as Grant[],
        users = (matches?.results ?? []) as Candidate[];
    if (
        !allowed?.results.length ||
        (gp > 1 && !grants.length) ||
        (up > 1 && !users.length)
    )
        return c.notFound();
    const t = l.moderation,
        csrf = csrfToken(c),
        url = address(l) + "/grants";
    const saved = getCookie(c, grantNotice) === "saved";
    if (saved) deleteCookie(c, grantNotice, cookie);
    const common = { _token: csrf, user_search: term };
    return c.html(
        <StaffPage l={l} staff={staff} title={t.grant_title} csrf={csrf}>
            {saved && <p role="status">{t.grant_saved}</p>}
            <div class="moderation-grants-grid">
                <section
                    class="moderation-panel"
                    aria-labelledby="grant-add-title"
                >
                    <header class="moderation-panel-heading">
                        <h2 id="grant-add-title">{t.grant_submit}</h2>
                    </header>
                    <form
                        method="post"
                        class="moderation-search"
                        action={url + "/search"}
                    >
                        <input
                            type="hidden"
                            name="_token"
                            value={csrf}
                            autocomplete="off"
                        />
                        <label for="user_search">{t.grant_user}</label>
                        <div class="moderation-search-row">
                            <input
                                id="user_search"
                                type="search"
                                name="user_search"
                                value={term}
                                maxlength={limits.emailLimit}
                                required
                            />
                            <button
                                class="button button-secondary"
                                type="submit"
                            >
                                {l.searchPage.search_submit}
                            </button>
                        </div>
                    </form>
                    <form
                        class="moderation-decision-form"
                        method="post"
                        action={url}
                    >
                        <div class="form-field">
                            <label for="user_id">{t.grant_user}</label>
                            <select id="user_id" name="user_id" required>
                                <option value="">{t.grant_user}</option>
                                {users.map((user) => (
                                    <option value={user.id}>
                                        {addressLabel(user.email, user.id)}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div class="form-field">
                            <label for="access">
                                {t.grant_role} · {t.grant_language}
                            </label>
                            <select id="access" name="access" required>
                                <option value="">—</option>
                                <optgroup label={t.grant_moderator}>
                                    {languages.map((language) => (
                                        <option value={language.code}>
                                            {t.grant_moderator} ·{" "}
                                            {language.native}
                                        </option>
                                    ))}
                                </optgroup>
                                <option value="*">
                                    {t.grant_admin} · {t.all_languages}
                                </option>
                            </select>
                        </div>
                        {commandInputs(l, csrf, "reason")}
                        <button
                            type="submit"
                            class="button button-primary"
                            disabled={!users.length}
                        >
                            {t.grant_submit}
                        </button>
                    </form>
                    <Pagination
                        l={l}
                        action={url + "/search"}
                        fields={{
                            ...common,
                            page_for: "users_page",
                            grants_page: String(gp),
                        }}
                        page={up}
                        last={Math.ceil(
                            (users[0]?.total ?? 0) / limits.userLookup,
                        )}
                    />
                </section>
                <section
                    class="moderation-panel"
                    aria-labelledby="grant-list-title"
                >
                    <header class="moderation-panel-heading">
                        <h2 id="grant-list-title">{t.grant_title}</h2>
                    </header>
                    <div class="moderation-grant-list">
                        {grants.map((g) => (
                            <article class="moderation-grant">
                                <div class="moderation-card-meta">
                                    <span class="moderation-pill">
                                        {g.role === "admin"
                                            ? t.grant_admin
                                            : t.grant_moderator}
                                    </span>
                                    <span>
                                        {g.locale === "*"
                                            ? t.all_languages
                                            : g.locale.toUpperCase()}
                                    </span>
                                    <span
                                        class={
                                            "moderation-pill" +
                                            (g.enabled
                                                ? ""
                                                : " moderation-pill--inactive")
                                        }
                                    >
                                        {g.enabled
                                            ? t.grant_active
                                            : t.grant_inactive}
                                    </span>
                                </div>
                                <h3>{addressLabel(g.email, g.user_id)}</h3>
                                {!!g.enabled && g.user_id !== staff.id && (
                                    <form
                                        class="moderation-revoke-form"
                                        method="post"
                                        action={url + "/" + g.id + "/revoke"}
                                    >
                                        {commandInputs(
                                            l,
                                            csrf,
                                            "revoke-reason-" + g.id,
                                        )}
                                        <button
                                            type="submit"
                                            class="button button-secondary"
                                        >
                                            {t.grant_revoke}
                                        </button>
                                    </form>
                                )}
                            </article>
                        ))}
                        {!grants.length && <p>{t.grant_none}</p>}
                    </div>
                    <Pagination
                        l={l}
                        action={url + "/search"}
                        fields={{
                            ...common,
                            page_for: "grants_page",
                            users_page: String(up),
                        }}
                        page={gp}
                        last={Math.ceil(
                            (grants[0]?.total ?? 0) / limits.pageSize,
                        )}
                    />
                </section>
            </div>
        </StaffPage>,
    );
}
staffGrants.get(base + "/grants", index);
staffGrants.post(base + "/grants/search", index);

async function change(c: ReaderContext, grantId?: string) {
    const l = lang(c.req.param("locale") ?? ""),
        staff = await currentStaff(c);
    if (!l || !staff?.admin || !staff.fresh) return c.notFound();
    const form = await fields(c),
        key = form?.idempotency_key;
    const raw = form?.reason?.trim();
    if (!form || !validKey(key) || !raw || length(raw) > limits.reasonMax)
        return c.body(null, 422);
    const reason = raw
        .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "")
        .replace(/<[^>]*>/gu, "")
        .trim();
    if (length(reason) < limits.reasonMin) return c.body(null, 422);
    const db = c.env.DB;
    let target: string,
        role = "",
        locale = "";
    if (grantId !== undefined) {
        if (!/^[1-9]\d{0,18}$/.test(grantId)) return c.notFound();
        const user = await db
            .prepare(
                "SELECT user_id FROM staff_grants WHERE id=? AND EXISTS(" +
                    freshAdminSql +
                    ")",
            )
            .bind(grantId, staff.session, epoch())
            .first<string>("user_id");
        if (!user) return c.notFound();
        target = user;
    } else {
        if (
            !form.user_id ||
            !/^(?:[1-9][0-9]{0,19}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.test(
                form.user_id,
            ) ||
            ("access" in form && ("role" in form || "locale" in form))
        )
            return c.body(null, 422);
        target = form.user_id;
        role =
            "access" in form
                ? form.access === "*"
                    ? "admin"
                    : "moderator"
                : (form.role ?? "");
        const access = form.access ?? form.locale ?? "";
        if (role === "admin" && access === "*") locale = "*";
        if (role === "moderator")
            locale = lang(access.toLowerCase())?.code ?? "";
        if (!locale) return c.body(null, 422);
    }
    if (target === staff.id) return c.body(null, 403);

    const action = grantId ? "revoke" : "grant";
    const command = await recoveryHash(
        c,
        JSON.stringify(["staff-command", action, staff.id, key]),
    );
    const fingerprint = await recoveryHash(
        c,
        JSON.stringify(["staff-grant", target, grantId, role, locale, reason]),
    );
    const guard = [staff.session, epoch()];
    const targetCheck = grantId
        ? "SELECT 1 FROM staff_grants WHERE id=? AND user_id=? AND user_id<>?"
        : "SELECT 1 FROM staff_users u WHERE u.id=? AND u.id<>? AND " +
          eligible;

    // Reserve only while both the operator and the target are eligible. In the
    // same D1 transaction a replay changes zero rows, so it cannot repeat the
    // mutation or its audit entry, even after an intervening grant or revoke.
    const reserve = db
        .prepare(
            "INSERT INTO staff_grant_receipts(command,fingerprint) SELECT ?,? WHERE EXISTS(" +
                freshAdminSql +
                ") " +
                "AND EXISTS(" +
                targetCheck +
                ") ON CONFLICT(command) DO NOTHING",
        )
        .bind(
            command,
            fingerprint,
            ...guard,
            ...(grantId ? [grantId] : []),
            target,
            staff.id,
        );
    const change = grantId
        ? db
              .prepare(
                  "UPDATE staff_grants SET active=0,revoked_at=unixepoch(),revoked_by=?,reason=? WHERE id=? AND user_id=? AND changes()=1",
              )
              .bind(staff.id, reason, grantId, target)
        : db
              .prepare(
                  "INSERT INTO staff_grants(id,user_id,role,locale,reason,created_by) " +
                      "SELECT (SELECT id FROM staff_grants WHERE user_id=? AND role=? AND locale=? ORDER BY active DESC,id LIMIT 1),?,?,?,?,? WHERE changes()=1 " +
                      "ON CONFLICT(id) DO UPDATE SET active=1,reason=excluded.reason,revoked_at=NULL,revoked_by=NULL,created_by=coalesce(staff_grants.created_by,excluded.created_by)",
              )
              .bind(
                  target,
                  role,
                  locale,
                  target,
                  role,
                  locale,
                  reason,
                  staff.id,
              );
    const result = await db.batch<{ fingerprint: string }>([
        reserve,
        change,
        audit(c, staff.id, action, target),
        db
            .prepare(
                "SELECT fingerprint FROM staff_grant_receipts WHERE command=? AND EXISTS(" +
                    freshAdminSql +
                    ")",
            )
            .bind(command, ...guard),
    ]);
    const saved = result[3]?.results[0]?.fingerprint;
    if (!saved) return c.notFound();
    if (saved !== fingerprint) return c.body(null, 409);
    setCookie(c, grantNotice, "saved", { ...cookie, maxAge: 60 });
    return c.redirect(address(l) + "/grants", 302);
}

staffGrants.post(base + "/grants", (c) => change(c));
staffGrants.post(base + "/grants/:grantId/revoke", (c) =>
    change(c, c.req.param("grantId")),
);
