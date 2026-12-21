import { hash } from "bcryptjs";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import catalog from "../.generated/catalog.json";
import { isHosted, isProduction, lang, type Language } from "./data";
import type { ReaderApp, ReaderContext } from "./grants";
import { csrfToken, recoveryHash } from "./session";
import {
    activeAdminSql,
    clearStaffCookie,
    currentStaff,
    freshAdminSql,
    staffChallenge,
    syntheticEmail,
    type Staff,
} from "./staff-auth";
import { audit, mail } from "./staff-effects";
import { matchesStaffPassword, workspaceRotation } from "./staff-password";
import { StaffPage } from "./staff-shell";

export const staffProfile = new Hono<ReaderApp>();
const route = "/:locale/moderation/profile";
const limits = catalog.staff;
const { email_code_digits: digits, email_code_minutes: minutes } =
    limits.profile;
const cookieOptions = {
    secure: true,
    httpOnly: true,
    sameSite: "Strict",
    path: "/",
} as const;
const notice = "__Host-lavbe-profile-notice";
const epoch = () => Math.floor(Date.now() / 1000);

type Profile = {
    id: string;
    name: string;
    email: string;
    password_hash: string | null;
    version: number;
    profile_version: number;
    pending: string | null;
    code_hash: string | null;
};
type Action = "name" | "password" | "email" | "email/confirm";

function generateCode() {
    // Reject the final six byte values so each digit has exactly 25 preimages.
    let code = "";
    while (code.length < digits) {
        for (const n of crypto.getRandomValues(new Uint8Array(16))) {
            if (n < 250) code += String(n % 10);
            if (code.length === digits) break;
        }
    }
    return code;
}

function Field({
    id,
    name = id,
    label,
    error,
    ...attributes
}: {
    id: string;
    name?: string;
    label: string;
    error?: string;
    type?: "text" | "email" | "password";
    value?: string;
    autocomplete: string;
    maxlength: number;
    minlength?: number;
    dir?: "ltr";
    inputmode?: "numeric";
}) {
    return (
        <div class={"form-field" + (error ? " form-field--invalid" : "")}>
            <label for={id}>{label}</label>
            <input
                id={id}
                name={name}
                required
                {...attributes}
                aria-invalid={error ? "true" : undefined}
                aria-describedby={error ? id + "-description" : undefined}
            />
            {error && (
                <p
                    class="field-description"
                    id={id + "-description"}
                    role="alert"
                >
                    {error}
                </p>
            )}
        </div>
    );
}

const profilePath = (l: Language) => "/" + l.segment + "/moderation/profile";
function profileRenderer(
    c: ReaderContext,
    l: Language,
    staff: Staff,
    member: Pick<Profile, "name" | "profile_version" | "email" | "pending">,
    proposedPassword?: string,
) {
    const root = profilePath(l);
    const csrf = csrfToken(c);
    const m = l.moderation;
    const a = l.account;
    const flash = getCookie(c, notice);
    if (flash) deleteCookie(c, notice, cookieOptions);
    const status =
        flash === "sent" && member.pending
            ? m.profile_email_sent
            : flash === "name"
              ? m.profile_name_saved
              : undefined;
    const proof = (
        <>
            <input
                type="hidden"
                name="_token"
                value={csrf}
                autocomplete="off"
            />
            <input
                type="hidden"
                name="profile_version"
                value={member.profile_version}
            />
        </>
    );
    return (
        field?: string,
        error?: string,
        statusCode: 200 | 422 | 503 = field ? 422 : 200,
    ) => {
        const errorFor = (id: string) => (field === id ? error : undefined);
        const current = (id: string) => (
            <Field
                id={id}
                name="current_password"
                label={m.profile_current_password}
                type="password"
                maxlength={limits.currentPassword}
                autocomplete="current-password"
                error={errorFor(id)}
            />
        );
        return c.html(
            <StaffPage l={l} title={m.profile_title} staff={staff} csrf={csrf}>
                {!field && status && (
                    <p role="status" class="status status-success">
                        {status}
                    </p>
                )}
                {field === "confirmation_code" && !member.pending && (
                    <p role="alert" class="status status-error">
                        {error}
                    </p>
                )}
                <div class="moderation-profile">
                    <section
                        class="moderation-panel moderation-profile-name"
                        aria-labelledby="profile-name-heading"
                    >
                        <header class="moderation-panel-heading">
                            <h2 id="profile-name-heading">{m.profile_name}</h2>
                        </header>
                        <form
                            class="moderation-profile-name-form"
                            method="post"
                            action={root + "/name"}
                        >
                            {proof}
                            <Field
                                id="name"
                                autocomplete="name"
                                value={member.name}
                                maxlength={limits.nameLimit}
                                label={a.name}
                                error={errorFor("name")}
                            />
                            <button class="button button-primary" type="submit">
                                {m.settings_save}
                            </button>
                        </form>
                    </section>
                    <section
                        class="moderation-panel"
                        aria-labelledby="profile-email-heading"
                    >
                        <header class="moderation-panel-heading">
                            <h2 id="profile-email-heading">
                                {m.profile_email}
                            </h2>
                            <p>
                                <bdi>{member.email}</bdi>
                            </p>
                            {!proposedPassword && <p>{m.profile_email_hint}</p>}
                        </header>
                        {!proposedPassword && (
                            <div class="moderation-content-column">
                                <form
                                    class="moderation-decision-form"
                                    method="post"
                                    action={root + "/email"}
                                >
                                    {proof}
                                    <Field
                                        id="email"
                                        type="email"
                                        dir="ltr"
                                        autocomplete="email"
                                        label={m.profile_email_new}
                                        value={member.pending ?? ""}
                                        maxlength={limits.emailLimit}
                                        error={errorFor("email")}
                                    />
                                    {current("email-current-password")}
                                    <button
                                        class="button button-secondary"
                                        type="submit"
                                    >
                                        {m.profile_email_send}
                                    </button>
                                </form>
                                {member.pending && (
                                    <form
                                        class="moderation-decision-form moderation-profile-confirmation"
                                        method="post"
                                        action={root + "/email/confirm"}
                                    >
                                        {proof}
                                        <Field
                                            id="confirmation_code"
                                            label={m.profile_email_code}
                                            type="text"
                                            inputmode="numeric"
                                            autocomplete="one-time-code"
                                            dir="ltr"
                                            maxlength={digits}
                                            error={errorFor(
                                                "confirmation_code",
                                            )}
                                        />
                                        {current(
                                            "confirmation-current-password",
                                        )}
                                        <button
                                            class="button button-primary"
                                            type="submit"
                                        >
                                            {a.verification_title}
                                        </button>
                                    </form>
                                )}
                            </div>
                        )}
                    </section>
                    <section
                        class="moderation-panel"
                        aria-labelledby="profile-password-heading"
                    >
                        <header class="moderation-panel-heading">
                            <h2 id="profile-password-heading">
                                {m.profile_password}
                            </h2>
                            <p>{m.profile_password_hint}</p>
                        </header>
                        <form
                            class="moderation-decision-form"
                            method="post"
                            action={root + "/password"}
                        >
                            {proof}
                            {current("password-current-password")}
                            {proposedPassword ? (
                                <details class="moderation-setup-manual">
                                    <summary>{m.password}</summary>
                                    <code dir="ltr">{proposedPassword}</code>
                                </details>
                            ) : (
                                <Field
                                    id="password"
                                    label={a.password}
                                    type="password"
                                    autocomplete="new-password"
                                    minlength={limits.minPassword}
                                    maxlength={limits.maxPassword}
                                    error={errorFor("password")}
                                />
                            )}
                            <Field
                                id="password_confirmation"
                                label={a.password_confirmation}
                                type="password"
                                autocomplete="new-password"
                                maxlength={limits.maxPassword}
                                error={errorFor("password_confirmation")}
                            />
                            <button class="button button-primary" type="submit">
                                {a.reset_password}
                            </button>
                        </form>
                    </section>
                </div>
            </StaffPage>,
            statusCode,
        );
    };
}

async function profile(c: ReaderContext, action?: Action) {
    const l = lang(c.req.param("locale") ?? "");
    const staff = await currentStaff(c);
    if (!l || !staff?.admin) return c.body(null, 404);
    const workspace = isHosted(c.env);
    if (workspace && (action === "email" || action === "email/confirm"))
        return c.body(null, 404);
    if (workspace && !staff.fresh) return staffChallenge(c);
    const root = profilePath(l);
    const db = c.env.DB;
    // Read only this administrator's own pending address in its originating session.
    const privateColumns =
        action && action !== "name"
            ? "u.password_hash,p.code_hash"
            : "NULL AS password_hash,NULL AS code_hash";
    const member = await db
        .prepare(
            "SELECT u.id,u.name,u.email,u.version,u.profile_version,p.email AS pending," +
                privateColumns +
                " FROM staff_users u LEFT JOIN staff_profile_pending p ON p.user_id=u.id AND p.version=u.version AND p.session_hash=? AND p.expires>unixepoch() " +
                "WHERE u.id IN (" +
                activeAdminSql +
                ")",
        )
        .bind(staff.session, staff.session, epoch())
        .first<Profile>();
    if (!member) return c.body(null, 404);

    const rotation = workspace
        ? await workspaceRotation(c, staff, member.profile_version)
        : undefined;
    const render = profileRenderer(
        c,
        l,
        staff,
        {
            name: member.name,
            email: isProduction(c.env)
                ? "•••@" + (c.env.OPERATOR_EMAIL?.split("@").at(-1) ?? "•••")
                : member.email,
            pending: member.pending,
            profile_version: member.profile_version,
        },
        rotation?.password,
    );
    const m = l.moderation;
    const v = l.validation;
    const success = (key: "name" | "sent" | "email" | "password") => {
        const signedOut = key === "email" || key === "password";
        if (signedOut) clearStaffCookie(c);
        // These one-use flags contain no submitted values and authorize no actions.
        setCookie(c, signedOut ? "__Host-lavbe-staff-notice" : notice, key, {
            ...cookieOptions,
            maxAge: 60,
        });
        return c.redirect(
            signedOut ? "/" + l.segment + "/moderation/login" : root,
            303,
        );
    };
    if (!action) return render();
    const fields = await c.req.parseBody({ all: true });
    const input = (name: string) => {
        const value = fields[name];
        return typeof value === "string" &&
            !value.includes("\0") &&
            !Object.keys(fields).some((k) => k.startsWith(name + "["))
            ? value
            : "";
    };
    const stale = () => c.text(l.write.validation_refresh, 409);
    if (input("profile_version") !== String(member.profile_version))
        return stale();
    // The credential version protects every login, while profile_version prevents
    // a stale form overwriting a later name change or replacing a newer code.
    const guard =
        "id=? AND version=? AND profile_version=? AND id IN (" +
        freshAdminSql +
        ")";
    const fence = () => [
        member.id,
        member.version,
        member.profile_version,
        staff.session,
        epoch(),
    ];
    const record = (action: string) => audit(c, member.id, action, member.id);
    if (action === "name") {
        const name = input("name").trim();
        if (!name) return render("name", v.required);
        if (/[\x00-\x1f\x7f]/.test(name)) return render("name", v.regex);
        if (Array.from(name).length > limits.nameLimit)
            return render(
                "name",
                v.max.string.replace(":max", String(limits.nameLimit)),
            );
        if (name === member.name) return success("name");
        const [saved] = await db.batch([
            db
                .prepare(
                    "UPDATE staff_users SET name=?,profile_version=profile_version+1 WHERE " +
                        guard +
                        " RETURNING id",
                )
                .bind(name, ...fence()),
            record("change_profile_name"),
        ]);
        return saved?.results.length ? success("name") : stale();
    }
    const current = input("current_password");
    const isConfirmation = action === "email/confirm";
    const currentField =
        (isConfirmation ? "confirmation" : action) + "-current-password";
    const currentValid =
        current !== "" &&
        Array.from(current).length <= limits.currentPassword &&
        new TextEncoder().encode(current).length <= limits.passwordBytes;
    const fingerprint = (email: string, code: string) =>
        recoveryHash(
            c,
            JSON.stringify([
                "staff-profile",
                member.id,
                member.version,
                email,
                code,
            ]),
        );
    if (isConfirmation) {
        const code = input("confirmation_code");
        const encode = (value: string) => new TextEncoder().encode(value);
        if (
            !member.pending ||
            !member.code_hash ||
            code.length !== digits ||
            !/^[0-9]+$/.test(code) ||
            !crypto.subtle.timingSafeEqual(
                encode(member.code_hash),
                encode(await fingerprint(member.pending, code)),
            )
        )
            return render("confirmation_code", m.profile_email_bad_code);
    }
    if (workspace && "password" in fields) return c.body(null, 422);
    const next =
        action === "password"
            ? (rotation?.password ?? input("password"))
            : current;
    if (action === "password") {
        if (!next) return render("password", v.required);
        if (input("password_confirmation") !== next)
            return render("password_confirmation", v.confirmed);
        if (Array.from(next).length < limits.minPassword)
            return render(
                "password",
                v.min.string.replace(":min", String(limits.minPassword)),
            );
        if (
            Array.from(next).length > limits.maxPassword ||
            new TextEncoder().encode(next).length > limits.passwordBytes
        )
            return render("password", m.profile_password_long);
    }
    if (
        !member.password_hash ||
        !currentValid ||
        !(await matchesStaffPassword(c, member, current))
    )
        return render(currentField, m.profile_password_wrong);
    if (action === "email") {
        const email = input("email").trim().toLowerCase();
        if (!syntheticEmail(email) || email.length > limits.emailLimit)
            return render("email", v.email);
        const code = generateCode();
        const digest = await fingerprint(email, code);
        // Both the session-bound pending change and the sealed local delivery
        // depend on the preceding statement succeeding in this same transaction.
        try {
            const [saved, , , taken] = await db.batch([
                db
                    .prepare(
                        "UPDATE staff_users SET profile_version=profile_version+1 WHERE " +
                            guard +
                            " AND password_hash=? AND NOT EXISTS(SELECT 1 FROM staff_users WHERE email=?) RETURNING id",
                    )
                    .bind(...fence(), member.password_hash, email),
                db
                    .prepare(
                        "INSERT INTO staff_profile_pending(session_hash,user_id,version,email,code_hash,expires) " +
                            "SELECT ?,?,?,?,?,unixepoch()+? WHERE changes()=1 ON CONFLICT(session_hash) DO UPDATE SET " +
                            "email=excluded.email,code_hash=excluded.code_hash,expires=excluded.expires",
                    )
                    .bind(
                        staff.session,
                        member.id,
                        member.version,
                        email,
                        digest,
                        minutes * 60,
                    ),
                await mail(c, "profile", email, code),
                db
                    .prepare("SELECT 1 FROM staff_users WHERE email=?")
                    .bind(email),
            ]);
            if (taken?.results.length) return render("email", v.unique);
            return saved?.results.length ? success("sent") : stale();
        } catch {
            return render("email", m.profile_email_unavailable, 503);
        }
    }
    if (!isConfirmation && current === next)
        return render("password", m.profile_password_different);
    const passwordHash =
        rotation?.verifier ?? (await hash(next, limits.rounds));
    // Credential changes always rotate the hash and credential version. The
    // staff_credentials_changed trigger removes all sessions and pending codes.
    const common =
        "password_hash=?,version=version+1,profile_version=profile_version+1";
    if (!isConfirmation) {
        const [saved] = await db.batch([
            db
                .prepare(
                    "UPDATE staff_users SET " +
                        common +
                        " WHERE " +
                        guard +
                        " AND password_hash=? RETURNING id",
                )
                .bind(passwordHash, ...fence(), member.password_hash),
            record("change_profile_password"),
        ]);
        return saved?.results.length ? success("password") : stale();
    }
    // The checks before bcrypt are for feedback only. Recheck ownership, the
    // exact pending proof, expiry and uniqueness inside the guarded mutation.
    const [saved, , rejected] = await db.batch([
        db
            .prepare(
                "UPDATE staff_users SET " +
                    common +
                    ",email=?,verified_at=unixepoch() WHERE " +
                    guard +
                    " AND password_hash=? AND NOT EXISTS(SELECT 1 FROM staff_users WHERE email=?) " +
                    "AND EXISTS(SELECT 1 FROM staff_profile_pending WHERE session_hash=? AND user_id=staff_users.id " +
                    "AND version=staff_users.version AND code_hash=? AND email=? AND expires>unixepoch()) RETURNING id",
            )
            .bind(
                passwordHash,
                member.pending,
                ...fence(),
                member.password_hash,
                member.pending,
                staff.session,
                member.code_hash,
                member.pending,
            ),
        record("change_profile_email"),
        db
            .prepare(
                "DELETE FROM staff_profile_pending WHERE session_hash=? AND user_id=? AND code_hash=? " +
                    "AND EXISTS(SELECT 1 FROM staff_users WHERE email=?) AND user_id IN (" +
                    freshAdminSql +
                    ") RETURNING user_id",
            )
            .bind(
                staff.session,
                member.id,
                member.code_hash,
                member.pending,
                staff.session,
                epoch(),
            ),
    ]);
    if (rejected?.results.length) return render("email", v.unique);
    return saved?.results.length ? success("email") : stale();
}

staffProfile.get(route, (c) => profile(c));
for (const action of ["name", "email", "email/confirm", "password"] as const) {
    staffProfile.post(route + "/" + action, (c) => profile(c, action));
}
