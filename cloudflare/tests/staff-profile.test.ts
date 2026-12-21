import { randomBytes, randomUUID } from "node:crypto";
import { compare } from "bcryptjs";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, expect, test } from "vitest";
import catalog from "../.generated/catalog.json";
import { delivered } from "../src/staff-effects";
import { hash, lab, origin } from "./lab";
import { staffBrowser, staffFixture } from "./staff-fixture";

const route = "/az/moderation/profile";
const codeRoute = route + "/email/confirm";
const login = "/az/moderation/login";
const key = "base64:" + randomBytes(32).toString("base64");
const synthetic = () => randomUUID() + "@example.invalid";
const secret = () => randomBytes(24).toString("base64url");
let env: Awaited<ReturnType<typeof lab>>;
type Fixture = Awaited<ReturnType<typeof staffFixture>>;
beforeEach(async () => {
    env = await lab([], true, key);
});
afterEach(async () => {
    await env?.mf.dispose();
});

async function profile(staff: Fixture, path = route) {
    const response = await staff.request(path);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("x-robots-tag")).toContain("noindex");
    const html = await response.text();
    expect(html.includes(staff.password) || html.includes(staff.secret)).toBe(
        false,
    );
    const doc = parseHTML(html).document;
    const version = doc
        .querySelector('input[name="profile_version"]')
        ?.getAttribute("value");
    expect(version).toMatch(/^[1-9]\d*$/);
    return { html, doc, profile_version: version! };
}

async function state(staff: Fixture) {
    return (await env.db
        .prepare(
            "SELECT name,email,password_hash,version,verified_at,profile_version FROM staff_users WHERE id=?",
        )
        .bind(staff.id)
        .first<{
            name: string;
            email: string;
            password_hash: string;
            version: number;
            verified_at: number;
            profile_version: number;
        }>())!;
}

async function decisions(staff: Fixture) {
    const rows = await env.db
        .prepare(
            "SELECT actor,action,target FROM staff_audit WHERE actor=? AND action LIKE 'change_profile_%' ORDER BY rowid",
        )
        .bind(staff.id)
        .all<{ actor: string; action: string; target: string }>();
    expect(
        rows.results.every(
            (row) => row.actor === staff.id && row.target === staff.id,
        ),
    ).toBe(true);
    return rows.results.map((row) => row.action);
}

async function begin(staff: Fixture, email = synthetic()) {
    const { profile_version } = await profile(staff);
    const r = await staff.request(route + "/email", {
        email: " " + email.toUpperCase() + " ",
        current_password: staff.password,
        profile_version,
    });
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe(route);
    const code = await delivered(env.db, key, "profile", email);
    expect(
        typeof code === "string" &&
            code.length === catalog.staff.profile.email_code_digits &&
            /^\d+$/.test(code),
    ).toBe(true);
    const next = await profile(staff);
    expect(next.html.includes(email)).toBe(true);
    expect(next.html.includes(code!)).toBe(false);
    expect(
        !!next.doc.querySelector('input[autocomplete="one-time-code"]'),
    ).toBe(true);
    const row = await env.db
        .prepare(
            "SELECT code_hash, expires>unixepoch() AS live FROM staff_profile_pending WHERE user_id=?",
        )
        .bind(staff.id)
        .first<{ code_hash: string; live: number }>();
    expect(row?.live).toBe(1);
    expect(row?.code_hash.length).toBe(64);
    expect((await state(staff)).email === staff.email).toBe(true);
    return {
        email,
        fields: {
            profile_version: next.profile_version,
            confirmation_code: code!,
            current_password: staff.password,
        },
    };
}

async function expectSignedOut(staff: Fixture) {
    expect(
        await env.db
            .prepare("SELECT count(*) AS n FROM staff_sessions WHERE user_id=?")
            .bind(staff.id)
            .first("n"),
    ).toBe(0);
    expect(
        await env.db
            .prepare(
                "SELECT count(*) AS n FROM staff_profile_pending WHERE user_id=?",
            )
            .bind(staff.id)
            .first("n"),
    ).toBe(0);
    expect((await staff.request(route)).headers.get("location")).toBe(login);
}

test("only active admins see localized profile controls and fresh MFA is required before any change", async () => {
    const staff = await staffFixture(env);
    for (const l of catalog.languages) {
        const { doc, html } = await profile(
            staff,
            "/" + l.segment + "/moderation/profile",
        );
        expect(
            doc
                .querySelector("h1")
                ?.textContent?.includes(l.moderation.profile_title),
        ).toBe(true);
        expect(doc.querySelectorAll(".moderation-profile form").length).toBe(3);
        expect(html.includes(staff.email)).toBe(true);
    }
    const { profile_version } = await profile(staff);
    const changed = await staff.request("/az/language", {
        locale: "de",
        return_to: route,
    });
    expect(changed.status).toBe(303);
    expect(changed.headers.get("location")).toBe("/de/moderation/profile");
    const fields = { name: "Synthetic replacement", profile_version };
    const denied = await env.mf.dispatchFetch(origin + route + "/name", {
        method: "POST",
        headers: {
            Origin: origin,
            Cookie: Object.entries(staff.jar)
                .map(([k, v]) => k + "=" + v)
                .join("; "),
        },
        body: new URLSearchParams(fields),
    });
    expect(denied.status).toBe(403);
    await env.db
        .prepare(
            "UPDATE staff_sessions SET mfa_at=unixepoch()-600 WHERE user_id=?",
        )
        .bind(staff.id)
        .run();
    const stale = await staff.request(route + "/name", fields);
    expect(stale.status).toBe(303);
    expect(stale.headers.get("location")).toBe("/az/moderation/mfa/challenge");
    expect((await state(staff)).name === staff.name).toBe(true);
    expect(await decisions(staff)).toEqual([]);
    const limited = await staffFixture(env, { admin: false, locales: ["az"] });
    expect((await limited.request(route)).status).toBe(404);
    expect((await limited.request(route + "/name", fields)).status).toBe(404);
});

test("two tabs cannot overwrite each other, audit is redacted and grants are rechecked", async () => {
    const admin = await staffFixture(env);
    const { profile_version } = await profile(admin);
    const id = randomUUID();
    await env.db
        .prepare("INSERT INTO staff_users(id,name,email) VALUES(?,'Other',?)")
        .bind(id, synthetic())
        .run();
    const names = ["Synthetic one", "Synthetic two"];
    const replies = await Promise.all(
        names.map((name) =>
            admin.request(route + "/name", {
                name,
                user_id: id,
                profile_version,
            }),
        ),
    );
    expect(replies.map((r) => r.status).sort()).toEqual([303, 409]);
    expect(names.includes((await state(admin)).name)).toBe(true);
    expect(
        await env.db
            .prepare("SELECT name FROM staff_users WHERE id=?")
            .bind(id)
            .first("name"),
    ).toBe("Other");
    const fresh = await profile(admin);
    const name = (await state(admin)).name;
    const noOp = await admin.request(route + "/name", {
        name,
        profile_version: fresh.profile_version,
    });
    expect(noOp.status).toBe(303);
    await env.db
        .prepare(
            "UPDATE staff_grants SET active=0,revoked_at=unixepoch() WHERE user_id=?",
        )
        .bind(admin.id)
        .run();
    expect(
        (
            await admin.request(route + "/name", {
                name: "Denied",
                profile_version: fresh.profile_version,
            })
        ).headers.get("location"),
    ).toBe(login);
    expect((await state(admin)).name === name).toBe(true);
    expect(await decisions(admin)).toEqual(["change_profile_name"]);
});

test("password policy, current credential and confirmation are mandatory, then all sessions and pending codes expire", async () => {
    const admin = await staffFixture(env);
    const {
        fields: { profile_version },
    } = await begin(admin);
    const password = secret();
    const change = (
        value: string,
        current_password = admin.password,
        confirmation = value,
    ) =>
        admin.request(route + "/password", {
            current_password,
            password: value,
            password_confirmation: confirmation,
            profile_version,
        });
    for (const res of [
        await change(password, secret()),
        await change(admin.password),
        await change("short"),
        await change(password, admin.password, secret()),
        await change(
            "界".repeat(Math.ceil(catalog.staff.passwordBytes / 3) + 1),
        ),
        await change(password + "\0"),
    ]) {
        expect(res.status).toBe(422);
        const html = await res.text();
        expect(html.includes(admin.password) || html.includes(password)).toBe(
            false,
        );
    }
    expect(await decisions(admin)).toEqual([]);
    await env.db
        .prepare(
            "INSERT INTO staff_sessions(hash,user_id,version,expires_at,browser_hash) VALUES(?,?,?,unixepoch()+300,?)",
        )
        .bind(
            hash(secret()),
            admin.id,
            (await state(admin)).version,
            hash(secret()),
        )
        .run();
    const original = admin.jar["__Host-lavbe-csrf"];
    const saved = await change(password);
    expect(
        !!admin.jar["__Host-lavbe-csrf"] &&
            admin.jar["__Host-lavbe-csrf"] !== original,
    ).toBe(true);
    expect(saved.status).toBe(303);
    expect(saved.headers.get("location")).toBe(login);
    const member = await state(admin);
    expect(await compare(password, member.password_hash)).toBe(true);
    expect(await compare(admin.password, member.password_hash)).toBe(false);
    await expectSignedOut(admin);
    expect(await decisions(admin)).toEqual(["change_profile_password"]);
});

test("email verification is bound to delivery, session and current password, and cannot be replayed", async () => {
    const admin = await staffFixture(env);
    const before = await state(admin);
    const { email, fields } = await begin(admin);
    const wrongCode = fields.confirmation_code.replace(/^./, (d) =>
        d === "0" ? "1" : "0",
    );
    const wrong = await admin.request(codeRoute, {
        ...fields,
        confirmation_code: wrongCode,
    });
    expect(wrong.status).toBe(422);
    expect((await wrong.text()).includes(wrongCode)).toBe(false);
    expect(
        (
            await admin.request(codeRoute, {
                ...fields,
                current_password: secret(),
            })
        ).status,
    ).toBe(422);
    expect(await decisions(admin)).toEqual([]);
    const responses = await Promise.all([
        admin.request(codeRoute, fields),
        admin.request(codeRoute, fields),
    ]);
    expect(
        responses.some(
            (r) => r.headers.get("location") === login && r.status === 303,
        ),
    ).toBe(true);
    const member = await state(admin);
    expect(member.email === email).toBe(true);
    expect(member.version).toBe(before.version + 1);
    expect(member.verified_at).toBeGreaterThan(0);
    expect(member.password_hash !== before.password_hash).toBe(true);
    expect(await compare(admin.password, member.password_hash)).toBe(true);
    await expectSignedOut(admin);
    expect(await decisions(admin)).toEqual(["change_profile_email"]);
});

test("expired or superseded delivery and an address claimed between forms never update login", async () => {
    const admin = await staffFixture(env);
    const initial = await begin(admin);
    await env.db
        .prepare("UPDATE staff_profile_pending SET expires=unixepoch()")
        .run();
    expect((await admin.request(codeRoute, initial.fields)).status).toBe(422);
    expect((await profile(admin)).html.includes(initial.email)).toBe(false);
    const older = await begin(admin);
    const current = await begin(admin);
    expect((await admin.request(codeRoute, older.fields)).status).toBe(409);
    await env.db
        .prepare(
            "INSERT INTO staff_users(id,name,email) VALUES(?,'Synthetic other',?)",
        )
        .bind(randomUUID(), current.email)
        .run();
    expect((await admin.request(codeRoute, current.fields)).status).toBe(422);
    expect((await profile(admin)).html.includes(current.email)).toBe(false);
    expect((await state(admin)).email === admin.email).toBe(true);
    expect(await decisions(admin)).toEqual([]);
});

test("a valid code cannot move between two active sessions of the same administrator", async () => {
    const admin = await staffFixture(env);
    const { fields, email } = await begin(admin);
    const other = staffBrowser(env);
    await other.request(login);
    const check = await other.request(login, {
        email: admin.email,
        password: admin.password,
    });
    expect(check.headers.get("location")).toBe("/az/moderation/mfa/challenge");
    await other.request("/az/moderation/mfa/verify", {
        code: admin.recovery[0]!,
    });
    const second = await other.request(route);
    expect(second.status).toBe(200);
    expect((await second.text()).includes(email)).toBe(false);
    expect((await other.request(codeRoute, fields)).status).toBe(422);
    expect((await profile(admin)).html.includes(email)).toBe(true);
    expect((await state(admin)).email === admin.email).toBe(true);
    expect(await decisions(admin)).toEqual([]);
});

test("unrecognized email domains, occupied addresses and invalid credentials never generate a pending code", async () => {
    const staff = await staffFixture(env);
    const { profile_version } = await profile(staff);
    const address = synthetic();
    for (const [email, current_password] of [
        [staff.email, staff.password],
        ["not-an-address", staff.password],
        [address, secret()],
    ] as const) {
        const response = await staff.request(route + "/email", {
            email,
            current_password,
            profile_version,
        });
        expect(response.status).toBe(422);
        expect((await response.text()).includes(current_password)).toBe(false);
    }
    expect(
        await env.db
            .prepare("SELECT count(*) FROM staff_profile_pending")
            .first("count(*)"),
    ).toBe(0);
    expect(!(await delivered(env.db, key, "profile", address))).toBe(true);
    expect(await decisions(staff)).toEqual([]);
});

test("concurrent replacement requests deliver just the winning one and reauthentication preserves its session binding", async () => {
    const staff = await staffFixture(env);
    const { profile_version } = await profile(staff);
    const emails = [synthetic(), synthetic()];
    const statuses = await Promise.all(
        emails.map(
            async (email) =>
                (
                    await staff.request(route + "/email", {
                        email,
                        current_password: staff.password,
                        profile_version,
                    })
                ).status,
        ),
    );
    expect([...statuses].sort()).toEqual([303, 409]);
    const received = await Promise.all(
        emails.map((email) => delivered(env.db, key, "profile", email)),
    );
    expect(received.map(Boolean)).toEqual(
        statuses.map((status) => status === 303),
    );
    await env.db
        .prepare(
            "UPDATE staff_sessions SET mfa_at=unixepoch()-600 WHERE user_id=?",
        )
        .bind(staff.id)
        .run();
    const challenge = await staff.request(route + "/name", {
        name: "Synthetic",
        profile_version,
    });
    expect(challenge.headers.get("location")).toBe(
        "/az/moderation/mfa/challenge",
    );
    await staff.request("/az/moderation/mfa/verify", {
        code: staff.recovery[0]!,
    });
    const pending = await env.db
        .prepare(
            "SELECT session_hash FROM staff_profile_pending WHERE user_id=?",
        )
        .bind(staff.id)
        .first("session_hash");
    expect(typeof pending === "string" && pending !== staff.session).toBe(true);
    expect(
        (await profile(staff)).html.includes(emails[statuses.indexOf(303)]!),
    ).toBe(true);
});

test("a failed synthetic mail transaction leaves neither pending proof nor an advanced version", async () => {
    const staff = await staffFixture(env);
    const { profile_version } = await profile(staff);
    await env.db
        .prepare(
            "CREATE TRIGGER refuse_mail BEFORE INSERT ON staff_mail WHEN new.kind='profile' BEGIN SELECT RAISE(ABORT,'Synthetic disabled mail'); END",
        )
        .run();
    const address = synthetic();
    const response = await staff.request(route + "/email", {
        profile_version,
        email: address,
        current_password: staff.password,
    });
    expect(response.status).toBe(503);
    expect((await response.text()).includes(staff.password)).toBe(false);
    expect(String((await state(staff)).profile_version)).toBe(profile_version);
    expect(!(await delivered(env.db, key, "profile", address))).toBe(true);
    expect((await profile(staff)).html.includes(address)).toBe(false);
    expect(await decisions(staff)).toEqual([]);
});

test("profile attempts share one budget across locales and all profile actions", async () => {
    const staff = await staffFixture(env);
    const { profile_version } = await profile(staff);
    for (let i = 0; i < catalog.staff.profile.attempts_per_minute; i++) {
        const language =
            catalog.languages[i % catalog.languages.length]!.segment;
        const action = i % 2 === 0 ? "email/confirm" : "name";
        expect(
            (
                await staff.request(
                    "/" + language + "/moderation/profile/" + action,
                    { profile_version },
                )
            ).status,
        ).toBe(422);
    }
    const response = await staff.request(route + "/name", {
        name: "Over limit",
        profile_version,
    });
    expect(response.status).toBe(429);
    expect((await state(staff)).name === staff.name).toBe(true);
    expect(await decisions(staff)).toEqual([]);
});
