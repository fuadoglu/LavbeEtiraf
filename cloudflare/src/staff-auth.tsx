import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { loginAddress, matchesStaffPassword } from "./staff-password";
import { Secret, TOTP } from "otpauth";
import { encode } from "uqr";
import catalog from "../.generated/catalog.json";
import { isWorkspace, lang, languages, type Language } from "./data";
import type { ReaderApp, ReaderContext as C } from "./grants";
import {
    csrfToken,
    freshToken,
    recoveryHash,
    sessionHash,
    readerLimitSql,
} from "./session";
import { StaffPage } from "./staff-shell";
import { audit } from "./staff-effects";

export const staffAuth = new Hono<ReaderApp>();
export type Staff = {
    id: string;
    name: string;
    email: string;
    version: number;
    admin: boolean;
    locales: string[];
    fresh: boolean;
    session: string;
};
type Login = Pick<Staff, "id" | "email" | "version" | "session"> & {
    pending_secret: string | null;
    ciphertext: string | null;
    last_counter: number | null;
    return_to: string | null;
    retry: number;
};
const policy = catalog.mfa;
const seconds = policy.sessionHours * 3600;
const now = () => Math.floor(Date.now() / 1000);
const options = {
    secure: true,
    httpOnly: true,
    sameSite: "Strict",
    path: "/",
} as const;
const cookie = "__Host-lavbe-staff",
    notice = "__Host-lavbe-staff-notice";
export const STAFF_COOKIE = cookie;
const base = (l: Language) => "/" + l.segment + "/moderation";
const language = (c: C) => lang(c.req.param("locale") ?? "");
export const syntheticEmail = (email: string) =>
    email.length <= policy.emailLimit &&
    /^[a-z0-9][a-z0-9._+-]*@example\.invalid$/.test(email) &&
    !email.includes("..") &&
    !email.includes(".@");

const admin = "g.role='admin' AND g.locale='*'";
const grants =
    " FROM staff_grants g WHERE g.user_id=u.id AND g.active=1 AND g.revoked_at IS NULL AND ";
const liveGrants =
    grants +
    "((" +
    admin +
    ") OR (g.role='moderator' AND g.locale IN (" +
    languages.map((l) => "'" + l.code + "'").join(",") +
    ")))";
const enabled =
    "u.activated_at IS NOT NULL AND u.verified_at IS NOT NULL AND u.disabled_at IS NULL AND u.password_hash IS NOT NULL AND EXISTS(SELECT 1" +
    liveGrants +
    ")";
// All guards accept exactly two parameters: the bound session hash and Unix time.
// They also run inside mutations, never relying only on a prior request check.
const signed =
    " FROM staff_users u JOIN staff_sessions s ON s.user_id=u.id AND s.version=u.version" +
    " LEFT JOIN staff_mfa m ON m.user_id=u.id JOIN (SELECT ? AS session_key, ? AS epoch) t" +
    " WHERE s.hash=t.session_key AND s.expires_at>t.epoch AND " +
    enabled;
const verified =
    signed +
    " AND m.confirmed_at IS NOT NULL AND s.mfa_at<=t.epoch AND s.mfa_until>t.epoch AND t.epoch-s.mfa_at<" +
    seconds;
const recent = "t.epoch-s.mfa_at<=" + policy.freshSeconds;
export const activeStaffSql = "SELECT u.id" + verified;
export const freshStaffSql = activeStaffSql + " AND " + recent;
export const activeAdminSql =
    activeStaffSql + " AND EXISTS(SELECT 1" + grants + admin + ")";
export const freshAdminSql = activeAdminSql + " AND " + recent;

async function binding(c: C, token = getCookie(c, cookie)) {
    if (!token || !/^[\w-]{43}$/.test(token)) return null;
    const sid = await sessionHash(c, false);
    return sid ? recoveryHash(c, "staff-session:" + token + ":" + sid) : null;
}
export function clearStaffCookie(c: C) {
    rotate(c);
}
function rotate(c: C, token?: string) {
    if (token) setCookie(c, cookie, token, options);
    else deleteCookie(c, cookie, options);
    const csrf = freshToken();
    setCookie(c, "__Host-lavbe-csrf", csrf, options);
    return csrf;
}
async function signedIn(c: C): Promise<Login | null> {
    const key = await binding(c);
    if (!key) return null;
    return c.env.DB.prepare(
        "SELECT u.id,u.email,u.version,s.hash AS session,s.pending_secret,s.return_to,s.retry,m.ciphertext,m.last_counter" +
            signed,
    )
        .bind(key, now())
        .first<Login>();
}
export async function currentStaff(c: C): Promise<Staff | null> {
    const key = await binding(c);
    if (!key) return null;
    const record = await c.env.DB.prepare(
        "SELECT u.id,u.name,u.email,u.version," +
            recent +
            " AS fresh,(SELECT group_concat(g.locale)" +
            liveGrants +
            ") AS scopes" +
            verified,
    )
        .bind(key, now())
        .first<
            Pick<Staff, "id" | "name" | "email" | "version"> & {
                fresh: number;
                scopes: string;
            }
        >();
    if (!record) return null;
    const { scopes, fresh, ...user } = record;
    const roles = scopes.split(",");
    const admin = roles.includes("*");
    return {
        ...user,
        session: key,
        fresh: !!fresh,
        admin,
        locales: languages
            .filter((l) => admin || roles.includes(l.code))
            .map((l) => l.code),
    };
}

// Save only known GET paths and typed filters, never form values or arbitrary URLs.
function destination(l: Language, raw: string | null) {
    const home = base(l);
    if (!raw?.startsWith(home)) return home;
    const [path, query] = raw.slice(home.length).split("?");
    if (
        !/^(?:\/(?:profile|settings|calendar|audit|grants|growth|automation|write|bulk-write|participation|reports|appeals)|\/(?:reports|appeals|confessions)\/[1-9]\d{0,18})?$/.test(
            path!,
        )
    )
        return home;
    const params = new URLSearchParams(query),
        safe = new URLSearchParams();
    const filters: Record<string, RegExp> = {
        page: /^[1-9]\d{0,5}$/,
        state: /^(review|public|hidden|withdrawn|closed|ads|pending|resolved|draft|reserved|published|skipped|failed|expired|urgent|sample)$/,
        assignment:
            /^(all|mine|unassigned|staff-(?:[1-9]\d{0,18}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}))$/,
        section: /^(plan|drafts|review|settings)$/,
        priority: /^(urgent|legal|normal)$/,
        kind: /^(confession|comment)$/,
        month: /^\d{4}-(0[1-9]|1[012])$/,
        country: /^[A-Z]{3}$/,
        from: /^\d{4}-\d{2}-\d{2}$/,
        until: /^\d{4}-\d{2}-\d{2}$/,
    };
    // Only typed queue fields can survive reauthentication. A lookup is a
    // random handle, never search text, and is bound to this login in D1.
    const queueFields: Record<string, RegExp> = {
        lookup: /^[a-f0-9]{32}$/,
        queue_page: /^[1-9]\d{0,8}$/,
        position: /^[1-9]\d{0,5}$/,
        assignment: filters.assignment!,
        state: /^(review|public|hidden|withdrawn|closed|ads)$/,
    };
    const review = path?.startsWith("/confessions/");
    for (const [key, value] of params) {
        const back = review
            ? key.match(
                  /^back\[(lookup|queue_page|position|assignment|state|language|topic|subtopic)\]$/,
              )?.[1]
            : undefined;
        if (back || !path) {
            const name = back ?? key;
            if (
                (Object.hasOwn(queueFields, name) &&
                    queueFields[name]!.test(value)) ||
                (name === "language" &&
                    languages.some((item) => item.code === value)) ||
                (name === "topic" && Object.hasOwn(l.categories, value)) ||
                (name === "subtopic" &&
                    Object.values(l.categories).some((item) =>
                        Object.hasOwn(item.subtopics, value),
                    ))
            )
                safe.set(key, value);
            if (back) continue;
        }
        if (
            review &&
            ((key === "revision_id" && /^[1-9]\d{0,18}$/.test(value)) ||
                (key === "published" && value === "1"))
        )
            safe.set(key, value);

        if (
            (Object.hasOwn(filters, key) && filters[key]!.test(value)) ||
            (key === "language" &&
                languages.some((lang) => lang.code === value)) ||
            (key === "topic" && Object.hasOwn(l.categories, value)) ||
            (key === "subtopic" &&
                Object.values(l.categories).some((t) =>
                    Object.hasOwn(t.subtopics, value),
                ))
        )
            safe.set(key, value);
    }
    return home + path + (safe.size ? "?" + safe : "");
}
export async function staffChallenge(
    c: C,
    returnPath?: string,
): Promise<Response> {
    const l = language(c);
    if (!l) return c.notFound();
    const actor = await signedIn(c);
    const post = c.req.method === "POST";
    if (!actor) return c.redirect(base(l) + "/login", post ? 303 : 302);
    const url = new URL(c.req.url);
    const path = destination(
        l,
        returnPath ?? (post ? null : url.pathname + url.search),
    );
    await c.env.DB.prepare(
        "UPDATE staff_sessions SET return_to=?,retry=? WHERE hash=?",
    )
        .bind(path, +post, actor.session)
        .run();
    return c.redirect(
        base(l) + (actor.ciphertext ? "/mfa/challenge" : "/mfa/enroll"),
        post ? 303 : 302,
    );
}

// Isolated synthetic key, never a reader key or a production binding.
const bytes = (s: string) => new TextEncoder().encode(s);
async function protectSecret(c: C, id: string, payload?: string) {
    const raw = c.env.TEST_MFA_KEY;
    if (!raw?.startsWith("base64:") || raw === c.env.TEST_KEY)
        throw Error("Missing isolated MFA binding");
    const material = Uint8Array.from(atob(raw.slice(7)), (ch) =>
        ch.charCodeAt(0),
    );
    if (material.byteLength !== 32) throw Error("Invalid MFA binding");
    const key = await crypto.subtle.importKey(
        "raw",
        material,
        "AES-GCM",
        false,
        ["encrypt", "decrypt"],
    );
    const aad = bytes("staff-mfa:v1:" + id);
    if (payload) {
        const encoded = Uint8Array.from(atob(payload), (ch) =>
            ch.charCodeAt(0),
        );
        const value = await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: encoded.slice(0, 12), additionalData: aad },
            key,
            encoded.slice(12),
        );
        return new TextDecoder().decode(value);
    }
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: aad },
        key,
        bytes(new Secret({ size: 20 }).base32),
    );
    return btoa(String.fromCharCode(...iv, ...new Uint8Array(encrypted)));
}
const authenticator = (secret: string, email: string) =>
    new TOTP({
        issuer: policy.issuer,
        label: email,
        algorithm: "SHA1",
        digits: 6,
        period: policy.period,
        secret,
    });
function qr(totp: TOTP, workspace: boolean) {
    // Skip the eight-mask scoring pass on the CPU-limited workspace.
    const { size, data } = encode(totp.toString(), {
        border: 4,
        ecc: "M",
        maskPattern: workspace ? 0 : -1,
    });
    const path = data
        .map((row, y) =>
            row
                .map((on, x) => (on ? "M" + x + " " + y + "h1v1h-1z" : ""))
                .join(""),
        )
        .join("");
    return { size, path };
}
function failed(c: C, l: Language, path: string) {
    setCookie(c, notice, path === "/login" ? "login" : "code", {
        ...options,
        maxAge: 60,
    });
    return c.redirect(base(l) + path, 302);
}
const field = (csrf: string) => (
    <input name="_token" type="hidden" autocomplete="off" value={csrf} />
);
function Heading({ title, intro }: { title: string; intro: string }) {
    return (
        <div class="moderation-auth-heading">
            <div class="moderation-heading-title">
                <span class="moderation-heading-icon">
                    <img
                        src="/icons/lucide/shield-check.svg"
                        width="20"
                        height="20"
                        alt=""
                    />
                </span>
                <h1 id="moderation-auth-title">{title}</h1>
            </div>
            <p>{intro}</p>
        </div>
    );
}
const root = "/:locale/moderation";
staffAuth.get(root + "/login", (c) => {
    const l = language(c);
    if (!l) return c.notFound();
    const t = l.moderation,
        csrf = csrfToken(c);
    const flash = getCookie(c, notice);
    if (flash) deleteCookie(c, notice, options);
    const message =
        flash === "login"
            ? t.login_failed
            : flash === "password"
              ? l.account.password_reset
              : flash === "email"
                ? t.profile_email_saved
                : flash === "setup"
                  ? l.transition.saved
                  : null;
    return c.html(
        <StaffPage l={l} title={t.login_title} csrf={csrf}>
            <section
                class="moderation-auth"
                aria-labelledby="moderation-auth-title"
            >
                <Heading title={t.login_title} intro={t.login_intro} />
                {message && (
                    <p role={flash === "login" ? "alert" : "status"}>
                        {message}
                    </p>
                )}
                <form method="post" action={base(l) + "/login"}>
                    {field(csrf)}
                    <div class="form-field">
                        <label for="email">{t.email}</label>
                        <input
                            id="email"
                            type="email"
                            name="email"
                            autocomplete="username"
                            required
                        />
                    </div>
                    <div class="form-field">
                        <label for="password">{t.password}</label>
                        <input
                            id="password"
                            type="password"
                            name="password"
                            autocomplete="current-password"
                            required
                        />
                    </div>
                    <button type="submit" class="button button-primary">
                        {t.login_submit}
                    </button>
                </form>
            </section>
        </StaffPage>,
    );
});
staffAuth.post(root + "/login", async (c) => {
    const l = language(c);
    if (!l) return c.notFound();
    const data = await c.req.parseBody({ all: true });
    const address = loginAddress(
        c.env,
        typeof data.email === "string" ? data.email.trim().toLowerCase() : "",
    );
    const email = syntheticEmail(address) ? address : "";
    const password = data.password;
    if (
        (!email && !isWorkspace(c.env)) ||
        typeof password !== "string" ||
        !password ||
        password.includes("\0") ||
        password.length > policy.passwordLimit ||
        bytes(password).length > catalog.staff.passwordBytes
    )
        return failed(c, l, "/login");
    const timer = new Promise((resolve) =>
        setTimeout(resolve, policy.timeboxMs),
    );
    const db = c.env.DB;
    const user = await db
        .prepare(
            "SELECT u.id,u.email,u.version,u.password_hash FROM staff_users u WHERE u.email=? AND " +
                enabled,
        )
        .bind(email)
        .first<{
            id: string;
            email: string;
            version: number;
            password_hash: string;
        }>();
    const match = await matchesStaffPassword(c, user, password);
    await timer;
    if (!user || !match) return failed(c, l, "/login");
    const browser = await sessionHash(c, true);
    const token = freshToken(),
        key = await binding(c, token);
    const [inserted] = await db.batch([
        db
            .prepare(
                "INSERT INTO staff_sessions(hash,browser_hash,user_id,version,expires_at) SELECT ?,?,u.id,u.version,? FROM staff_users u WHERE u.id=? AND u.version=? AND u.password_hash=? AND NOT EXISTS(SELECT 1 FROM reader_participants WHERE seed=? OR previous=?) AND " +
                    enabled +
                    " RETURNING hash",
            )
            .bind(
                key,
                browser,
                now() + policy.freshSeconds,
                user.id,
                user.version,
                user.password_hash,
                browser,
                browser,
            ),
        db
            .prepare(
                "DELETE FROM staff_sessions WHERE browser_hash=? AND hash<>? AND EXISTS(SELECT 1 FROM staff_sessions WHERE hash=?)",
            )
            .bind(browser, key, key),
        db
            .prepare(
                "DELETE FROM transfer_proofs WHERE session_hash=? AND EXISTS(SELECT 1 FROM staff_sessions WHERE hash=?)",
            )
            .bind(browser, key),
    ]);
    if (!inserted?.results.length) return failed(c, l, "/login");
    rotate(c, token);
    const enrolled = await db
        .prepare("SELECT 1 FROM staff_mfa WHERE user_id=?")
        .bind(user.id)
        .first();
    return c.redirect(
        base(l) + (enrolled ? "/mfa/challenge" : "/mfa/enroll"),
        302,
    );
});

async function mfaForm(c: C, enrolling: boolean) {
    const l = language(c);
    if (!l) return c.notFound();
    const actor = await signedIn(c);
    if (!actor) return c.redirect(base(l) + "/login", 302);
    if (enrolling === !!actor.ciphertext)
        return c.redirect(
            base(l) + (enrolling ? "/mfa/challenge" : "/mfa/enroll"),
            302,
        );
    const t = l.moderation,
        csrf = csrfToken(c);
    const invalid = getCookie(c, notice) === "code";
    if (invalid) deleteCookie(c, notice, options);
    let setup;
    if (enrolling) {
        // A pending secret belongs only to this password session. Concurrent
        // refreshes receive the same value and a second browser gets its own.
        const proposed =
            actor.pending_secret ?? (await protectSecret(c, actor.id));
        const sealed = await c.env.DB.prepare(
            "UPDATE staff_sessions SET pending_secret=COALESCE(pending_secret,?) WHERE hash=? AND user_id IN (SELECT u.id" +
                signed +
                " AND m.user_id IS NULL) RETURNING pending_secret",
        )
            .bind(proposed, actor.session, actor.session, now())
            .first<string>("pending_secret");
        if (!sealed) return c.notFound();
        const secret = await protectSecret(c, actor.id, sealed);
        const { size, path } = qr(
            authenticator(secret, actor.email),
            isWorkspace(c.env),
        );
        setup = (
            <>
                <figure class="moderation-setup">
                    <svg
                        class="moderation-setup-qr"
                        xmlns="http://www.w3.org/2000/svg"
                        role="img"
                        aria-label={t.setup_qr}
                        shape-rendering="crispEdges"
                        viewBox={"0 0 " + size + " " + size}
                    >
                        <rect width="100%" height="100%" fill="#fff" />
                        <path d={path} fill="#000" />
                    </svg>
                    <figcaption>{t.setup_private}</figcaption>
                </figure>
                <details class="moderation-setup-manual">
                    <summary>{t.setup_manual}</summary>
                    <strong>{t.secret}</strong>
                    <code dir="ltr">{secret}</code>
                </details>
            </>
        );
    }
    return c.html(
        <StaffPage
            l={l}
            title={enrolling ? t.setup_title : t.challenge_title}
            csrf={csrf}
        >
            <section
                class="moderation-auth"
                aria-labelledby="moderation-auth-title"
            >
                <Heading
                    title={enrolling ? t.setup_title : t.challenge_title}
                    intro={
                        enrolling
                            ? t.setup_body
                            : t.challenge_body.replace(
                                  ":hours",
                                  String(policy.sessionHours),
                              )
                    }
                />
                {setup}
                {!enrolling && !!actor.retry && (
                    <p role="status">{t.mfa_retry_action}</p>
                )}
                <form
                    method="post"
                    action={
                        base(l) + (enrolling ? "/mfa/confirm" : "/mfa/verify")
                    }
                >
                    {field(csrf)}
                    <div class="form-field">
                        <label for="code">{t.verify_code}</label>
                        <input
                            id="code"
                            name="code"
                            type="text"
                            autocomplete="one-time-code"
                            autocapitalize="off"
                            autocorrect="off"
                            spellcheck={false}
                            required
                            inputmode={enrolling ? "numeric" : undefined}
                            pattern={enrolling ? "[0-9]{6}" : undefined}
                            aria-invalid={invalid ? "true" : "false"}
                            aria-describedby={
                                invalid ? "code-description" : undefined
                            }
                        />
                        {invalid && (
                            <p role="alert" id="code-description">
                                {t.invalid_code}
                            </p>
                        )}
                    </div>
                    <button class="button button-primary" type="submit">
                        {enrolling ? t.confirm_setup : t.verify}
                    </button>
                </form>
                {!enrolling && (
                    <form method="post" action={base(l) + "/logout"}>
                        {field(csrf)}
                        <button class="button button-secondary" type="submit">
                            {t.logout}
                        </button>
                    </form>
                )}
            </section>
        </StaffPage>,
    );
}
staffAuth.get(root + "/mfa/enroll", (c) => mfaForm(c, true));
staffAuth.get(root + "/mfa/challenge", (c) => mfaForm(c, false));

const recoveryDigest = (c: C, code: string) =>
    recoveryHash(c, "moderator-recovery|" + code);
async function mfa(c: C, enrolling: boolean) {
    const l = language(c);
    if (!l) return c.notFound();
    const actor = await signedIn(c);
    if (!actor) return c.redirect(base(l) + "/login", 303);
    const retry = () =>
        failed(c, l, enrolling ? "/mfa/enroll" : "/mfa/challenge");
    if (enrolling === !!actor.ciphertext) return c.notFound();
    const { code } = await c.req.parseBody({ all: true });
    const sealed = enrolling ? actor.pending_secret : actor.ciphertext;
    if (!sealed || typeof code !== "string") return retry();
    // The same actor cannot reset the enrollment/verification budget by
    // changing language, opening another tab or signing in again.
    const bucket = await recoveryHash(
        c,
        "staff-mfa:" +
            actor.id +
            "|" +
            (c.req.header("CF-Connecting-IP") ?? "loopback"),
    );
    const start = now();
    const admitted = await c.env.DB.prepare(readerLimitSql)
        .bind(
            bucket,
            start + policy.decaySeconds,
            start,
            start,
            start,
            policy.attempts,
            null,
            null,
            null,
        )
        .first();
    if (!admitted) {
        c.header("Retry-After", String(policy.decaySeconds));
        return c.text(l.moderation.too_many, 429);
    }
    const secret = await protectSecret(c, actor.id, sealed);
    const at = now();
    let counter: number | null = null,
        backup: string | null = null;
    if (/^\d{6}$/.test(code)) {
        const otp = authenticator(secret, actor.email);
        const timestamp = at * 1000;
        const delta = otp.validate({
            token: code,
            timestamp,
            window: policy.window,
            afterCounter: actor.last_counter ?? undefined,
        });
        if (delta === null) return retry();
        counter = otp.counter({ timestamp }) + delta;
    } else if (!enrolling && /^[\w-]{27}$/.test(code)) {
        backup = await recoveryDigest(c, code);
    } else return retry();

    // The winning statement stamps a new, random hash. Every dependent write
    // in the D1 transaction requires this exact stamp. Only that result may
    // set cookies, reveal recovery codes or advance the authenticated session.
    const db = c.env.DB,
        token = freshToken(),
        next = await binding(c, token);
    if (!next) return c.notFound();
    const codes = enrolling
        ? Array.from({ length: 10 }, () => freshToken().slice(0, 27))
        : [];
    const access = "SELECT u.id" + signed;
    const proof = enrolling
        ? db
              .prepare(
                  "INSERT INTO staff_mfa(user_id,ciphertext,confirmed_at,last_counter,proof_hash) SELECT u.id,s.pending_secret,?,?,?" +
                      signed +
                      " AND s.pending_secret=? AND m.user_id IS NULL ON CONFLICT DO NOTHING RETURNING 1",
              )
              .bind(at, counter, next, actor.session, at, sealed)
        : backup
          ? db
                .prepare(
                    "UPDATE staff_mfa SET proof_hash=? WHERE user_id IN (" +
                        access +
                        ") AND ciphertext=? AND EXISTS(SELECT 1 FROM staff_recovery r WHERE r.user_id=staff_mfa.user_id AND r.code_hash=?) RETURNING 1",
                )
                .bind(next, actor.session, at, sealed, backup)
          : db
                .prepare(
                    "UPDATE staff_mfa SET proof_hash=?,last_counter=? WHERE user_id IN (" +
                        access +
                        ") AND ciphertext=? AND last_counter<? RETURNING 1",
                )
                .bind(next, counter, actor.session, at, sealed, counter);
    const ops = [
        proof,
        db
            .prepare(
                "UPDATE staff_sessions SET hash=?,pending_secret=NULL,expires_at=?,mfa_at=?,mfa_until=?,return_to=NULL,retry=0 WHERE hash=? AND user_id IN (SELECT user_id FROM staff_mfa WHERE proof_hash=? AND user_id=?) RETURNING 1",
            )
            .bind(
                next,
                at + seconds + policy.lifetimeMinutes * 60,
                at,
                at + seconds,
                actor.session,
                next,
                actor.id,
            ),
        audit(
            c,
            actor.id,
            enrolling
                ? "mfa_enrolled"
                : backup
                  ? "mfa_recovered"
                  : "mfa_verified",
            "staff",
        ),
        db
            .prepare(
                "DELETE FROM reader_limits WHERE bucket=? AND EXISTS(SELECT 1 FROM staff_sessions WHERE hash=?)",
            )
            .bind(bucket, next),
    ];
    if (enrolling) {
        const hashes = await Promise.all(
            codes.map((code) => recoveryDigest(c, code)),
        );
        ops.push(
            db
                .prepare(
                    "INSERT INTO staff_recovery(user_id,code_hash) SELECT s.user_id,j.value FROM staff_sessions s JOIN json_each(?) j WHERE s.hash=?",
                )
                .bind(JSON.stringify(hashes), next),
            db
                .prepare(
                    "DELETE FROM staff_sessions WHERE user_id=? AND hash<>? AND EXISTS(SELECT 1 FROM staff_sessions WHERE hash=?)",
                )
                .bind(actor.id, next, next),
        );
    }
    if (backup)
        ops.push(
            db
                .prepare(
                    "DELETE FROM staff_recovery WHERE user_id=? AND code_hash=? AND EXISTS(SELECT 1 FROM staff_sessions WHERE hash=?)",
                )
                .bind(actor.id, backup, next),
        );
    const [, rotated] = await db.batch(ops);
    if (!rotated?.results.length) return retry();
    const csrf = rotate(c, token);
    if (!enrolling)
        return c.redirect(
            destination(l, actor.return_to),
            actor.return_to ? 303 : 302,
        );
    const t = l.moderation;
    return c.html(
        <StaffPage l={l} title={t.recovery_title} csrf={csrf}>
            <section
                class="moderation-auth"
                aria-labelledby="moderation-auth-title"
            >
                <Heading title={t.recovery_title} intro={t.recovery_body} />
                <ul>
                    {codes.map((code) => (
                        <li>
                            <code dir="ltr">{code}</code>
                        </li>
                    ))}
                </ul>
                <a class="button button-primary" href={base(l)}>
                    {t.queue_title}
                </a>
            </section>
        </StaffPage>,
    );
}
staffAuth.post(root + "/mfa/confirm", (c) => mfa(c, true));
staffAuth.post(root + "/mfa/verify", (c) => mfa(c, false));
staffAuth.post(root + "/logout", async (c) => {
    const l = language(c);
    if (!l) return c.notFound();
    const key = await binding(c);
    if (key)
        await c.env.DB.prepare("DELETE FROM staff_sessions WHERE hash=?")
            .bind(key)
            .run();
    rotate(c);
    return c.redirect(base(l) + "/login", 302);
});
