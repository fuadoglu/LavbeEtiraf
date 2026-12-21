import { afterEach, beforeEach, expect, test } from "vitest";
import { parseHTML } from "linkedom";
import { randomBytes } from "node:crypto";
import { TOTP } from "otpauth";
import catalog from "../.generated/catalog.json";
import {
    activeAdminSql,
    activeStaffSql,
    freshAdminSql,
    STAFF_COOKIE,
} from "../src/staff-auth";
import { lab } from "./lab";
import {
    staffFixture,
    staffBrowser,
    seedStaff,
    codeFor,
    staffPath,
} from "./staff-fixture";

const login = staffPath + "/login",
    enroll = staffPath + "/mfa/enroll",
    confirm = staffPath + "/mfa/confirm";
const challenge = staffPath + "/mfa/challenge",
    verify = staffPath + "/mfa/verify",
    logout = staffPath + "/logout";
const csrf = "__Host-lavbe-csrf",
    session = "__Host-lavbe-session";
let env: Awaited<ReturnType<typeof lab>>;
beforeEach(async () => {
    env = await lab();
});
afterEach(async () => {
    await env?.mf.dispose();
});
type Browser = ReturnType<typeof staffBrowser>;
async function enter(
    actor: { email: string; password: string },
    to = challenge,
) {
    const browser = staffBrowser(env);
    await browser.request(login);
    const original = browser.jar[csrf];
    const r = await browser.request(login, {
        email: actor.email.toUpperCase(),
        password: actor.password,
    });
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe(to);
    const cookie = r.headers
        .getSetCookie()
        .find((line) => line.startsWith(STAFF_COOKIE + "="));
    for (const flag of ["Secure", "HttpOnly", "SameSite=Strict", "Path=/"])
        expect(cookie?.includes(flag)).toBe(true);
    expect(
        browser.jar[csrf] !== original &&
            browser.jar[STAFF_COOKIE]?.length === 43,
    ).toBe(true);
    return browser;
}
async function setup(browser: Browser) {
    const response = await browser.request(enroll);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("x-robots-tag")).toContain("noindex");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    const html = await response.text();
    const doc = parseHTML(html).document;
    const secret = doc.querySelector(
        ".moderation-setup-manual code",
    )?.textContent;
    const path = doc
        .querySelector(".moderation-setup-qr path")
        ?.getAttribute("d");
    expect(
        !!secret &&
            /^[A-Z2-7]{32}$/.test(secret) &&
            !!path &&
            /^[M0-9 hvz-]+$/.test(path),
    ).toBe(true);
    expect(html.includes("otpauth://")).toBe(false);
    return { secret: secret!, path };
}
const permission = async (
    sql: string,
    key: string,
    at = Math.floor(Date.now() / 1000),
) => !!(await env.db.prepare(sql).bind(key, at).first());

test("all locales provide a private password form without staff navigation or MFA data", async () => {
    const browser = staffBrowser(env);
    for (const l of catalog.languages) {
        const path = "/" + l.segment + "/moderation/login";
        const response = await browser.request(path);
        expect(response.status).toBe(200);
        expect(response.headers.get("cache-control")).toContain("no-store");
        expect(response.headers.get("x-robots-tag")).toContain("noindex");
        const doc = parseHTML(await response.text()).document;
        expect(doc.querySelector("h1")?.textContent?.trim()).toBe(
            l.moderation.login_title,
        );
        const form = doc.querySelector('form[action="' + path + '"]');
        expect(
            !!form?.querySelector(
                'input[name="password"][autocomplete="current-password"]',
            ),
        ).toBe(true);
        expect(
            form
                ?.querySelector('input[name="_token"]')
                ?.getAttribute("value") === browser.jar[csrf],
        ).toBe(true);
        expect(
            !!doc.querySelector(
                ".moderation-setup-qr, a[href$='/moderation/grants']",
            ),
        ).toBe(false);
    }
});

test("denied password attempts cannot establish a session or redirect to the manifest", async () => {
    const actor = await seedStaff(env, { admin: false, locales: [] });
    const browser = staffBrowser(env);
    await browser.request(login);
    const credentials = { email: actor.email, password: actor.password };
    expect(
        (await browser.request(login, { ...credentials, _token: "invalid" }))
            .status,
    ).toBe(403);
    for (const mutation of [
        "SELECT 1",
        "UPDATE staff_users SET verified_at=NULL",
        "UPDATE staff_users SET verified_at=unixepoch(),activated_at=NULL",
        "UPDATE staff_users SET activated_at=unixepoch(),disabled_at=unixepoch()",
        "UPDATE staff_users SET disabled_at=NULL",
    ]) {
        await env.db.prepare(mutation).run();
        const last = mutation.endsWith("disabled_at=NULL");
        const result = await browser.request(login, {
            ...credentials,
            password: last
                ? randomBytes(32).toString("base64url")
                : actor.password,
        });
        expect(result.headers.get("location")).toBe(login);
        expect(!browser.jar[STAFF_COOKIE]).toBe(true);
        if (mutation === "SELECT 1")
            await env.db
                .prepare(
                    "INSERT INTO staff_grants(user_id,role,locale,reason) VALUES(?,'admin','*','Synthetic')",
                )
                .bind(actor.id)
                .run();
    }
    expect(
        await env.db
            .prepare("SELECT count(*) n FROM staff_sessions")
            .first("n"),
    ).toBe(0);
});

test("enrollment is browser-bound, survives refresh and has a single winner", async () => {
    const actor = await seedStaff(env);
    const browser = await enter(actor, enroll),
        other = await enter(actor, enroll);
    const first = await setup(browser),
        again = await setup(browser),
        second = await setup(other);
    expect(
        first.secret === again.secret &&
            first.path === again.path &&
            first.secret !== second.secret,
    ).toBe(true);
    const rows = await env.db
        .prepare("SELECT pending_secret FROM staff_sessions")
        .all();
    expect(JSON.stringify(rows).includes(first.secret)).toBe(false);
    const before = { ...browser.jar };
    const replay = staffBrowser(env, { ...before });
    const twins = await Promise.all(
        [browser, replay].map((b) =>
            b.request(confirm, { code: codeFor(first.secret) }),
        ),
    );
    expect(twins.filter((t) => t.status === 200).length).toBe(1);
    const winner = twins[0]!.status === 200 ? browser : replay;
    expect(
        winner.jar[STAFF_COOKIE] !== before[STAFF_COOKIE] &&
            winner.jar[csrf] !== before[csrf],
    ).toBe(true);
    expect(
        (
            await other.request(confirm, { code: codeFor(second.secret) })
        ).headers.get("location"),
    ).toBe(login);
    expect((await winner.request(enroll)).headers.get("location")).toBe(
        challenge,
    );
    const rendered = await (await winner.request(challenge)).text();
    expect(
        rendered.includes(first.secret) || rendered.includes(first.path!),
    ).toBe(false);
    expect(
        await env.db
            .prepare("SELECT count(*) n FROM staff_recovery")
            .first("n"),
    ).toBe(10);
    expect(
        await env.db
            .prepare(
                "SELECT count(*) n FROM staff_audit WHERE action='mfa_enrolled'",
            )
            .first("n"),
    ).toBe(1);
});

test("a spent TOTP and one-time fallback code cannot be replayed across sessions", async () => {
    const actor = await staffFixture(env);
    const first = await enter(actor),
        second = await enter(actor);
    const matched = await env.db
        .prepare("SELECT last_counter FROM staff_mfa")
        .first<number>("last_counter");
    if (!matched) throw Error("Missing enrollment counter");
    const otp = new TOTP({ secret: actor.secret, period: catalog.mfa.period });
    const prior = otp.generate({
        timestamp: matched * catalog.mfa.period * 1000,
    });
    expect(
        (await first.request(verify, { code: prior })).headers.get("location"),
    ).toBe(challenge);
    const next = otp.generate({
        timestamp: (matched + 1) * catalog.mfa.period * 1000,
    });
    const totps = await Promise.all(
        [first, second].map((b) => b.request(verify, { code: next })),
    );
    expect(
        totps.filter((r) => r.headers.get("location") === staffPath).length,
    ).toBe(1);
    expect(
        totps.filter((r) => r.headers.get("location") === challenge).length,
    ).toBe(1);
    const code = actor.recovery[0]!;
    const results = await Promise.all(
        [first, second].map((b) => b.request(verify, { code })),
    );
    expect(
        results.filter((r) => r.headers.get("location") === staffPath).length,
    ).toBe(1);
    expect(
        results.filter((r) => r.headers.get("location") === challenge).length,
    ).toBe(1);
    expect(
        await env.db
            .prepare("SELECT count(*) n FROM staff_recovery")
            .first("n"),
    ).toBe(9);
    const rows = await env.db.batch(
        ["staff_recovery", "staff_sessions", "staff_mfa", "staff_audit"].map(
            (t) => env.db.prepare("SELECT * FROM " + t),
        ),
    );
    const snapshot = JSON.stringify(rows);
    expect(
        [
            actor.password,
            actor.secret,
            actor.jar[STAFF_COOKIE]!,
            ...actor.recovery,
        ].some((v) => snapshot.includes(v)),
    ).toBe(false);
});

test("permission fences enforce live grants, fixed MFA expiry, session version and a separate recent window", async () => {
    const actor = await staffFixture(env, { locales: ["az"] });
    const key = actor.session;
    const at = await env.db
        .prepare("SELECT mfa_at FROM staff_sessions")
        .first<number>("mfa_at");
    if (!at) throw Error("Missing confirmed session");
    expect(
        await permission(freshAdminSql, key, at + catalog.mfa.freshSeconds),
    ).toBe(true);
    expect(
        await permission(freshAdminSql, key, at + catalog.mfa.freshSeconds + 1),
    ).toBe(false);
    expect(
        await permission(
            activeAdminSql,
            key,
            at + catalog.mfa.freshSeconds + 1,
        ),
    ).toBe(true);
    expect(await permission(activeStaffSql, key, at - 1)).toBe(false);
    expect(
        await permission(
            activeStaffSql,
            key,
            at + catalog.mfa.sessionHours * 3600,
        ),
    ).toBe(false);
    await env.db
        .prepare(
            "UPDATE staff_grants SET revoked_at=unixepoch() WHERE role='admin'",
        )
        .run();
    expect(await permission(activeAdminSql, key)).toBe(false);
    expect(await permission(activeStaffSql, key)).toBe(true);
    await env.db.prepare("UPDATE staff_users SET version=version+1").run();
    expect(await permission(activeStaffSql, key)).toBe(false);
    expect((await actor.request(challenge)).headers.get("location")).toBe(
        login,
    );
});

test("copied staff cookie alone, expired sessions, logged-out sessions and disabled users cannot reach a challenge", async () => {
    const actor = await staffFixture(env);
    const other = staffBrowser(env, {
        ...actor.jar,
        [session]: randomBytes(32).toString("base64url"),
    });
    expect((await other.request(challenge)).headers.get("location")).toBe(
        login,
    );
    const snapshot = { ...actor.jar };
    const denied = await actor.request(logout, { _token: "bad" });
    expect(denied.status).toBe(403);
    expect(await permission(activeStaffSql, actor.session)).toBe(true);
    const done = await actor.request(logout, {});
    expect(done.headers.get("location")).toBe(login);
    expect(!actor.jar[STAFF_COOKIE]).toBe(true);
    expect(
        (await staffBrowser(env, snapshot).request(challenge)).headers.get(
            "location",
        ),
    ).toBe(login);
    const expired = await enter(actor);
    await env.db
        .prepare("UPDATE staff_sessions SET expires_at=unixepoch()")
        .run();
    expect((await expired.request(challenge)).headers.get("location")).toBe(
        login,
    );
    const invalid = await enter(actor);
    await env.db
        .prepare("UPDATE staff_users SET disabled_at=unixepoch()")
        .run();
    expect(
        (
            await invalid.request(verify, { code: actor.recovery[0]! })
        ).headers.get("location"),
    ).toBe(login);
    expect(
        await env.db
            .prepare("SELECT count(*) n FROM staff_recovery")
            .first("n"),
    ).toBe(10);
});

test("changing locale and signing in again do not reset the same user's MFA attempts", async () => {
    const actor = await staffFixture(env);
    const fresh = await enter(actor);
    for (let i = 0; i < catalog.mfa.attempts; i++) {
        const path = i % 2 ? verify : "/az/moderation/mfa/verify";
        const r = await fresh.request(path, {
            code: randomBytes(20).toString("base64url"),
        });
        expect(r.status).toBe(302);
    }
    const retry = await enter(actor);
    const blocked = await retry.request(verify, { code: actor.recovery[0]! });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(
        await env.db
            .prepare("SELECT count(*) n FROM staff_recovery")
            .first("n"),
    ).toBe(10);
});

test("staff login clears a previous transfer proof and reader rotation or forgetting revokes that browser only", async () => {
    const actor = await staffFixture(env);
    const first = { ...actor.jar };
    const second = await enter(actor);
    await second.request(verify, { code: actor.recovery[0]! });
    const reader = await env.db
        .prepare("SELECT browser_hash FROM staff_sessions WHERE hash=?")
        .bind(actor.session)
        .first<string>("browser_hash");
    if (!reader) throw Error("Missing browser binding");
    await env.db
        .prepare("INSERT INTO session_rotations(old,hash) VALUES(?,?)")
        .bind(reader, randomBytes(32).toString("hex"))
        .run();
    expect(await permission(activeStaffSql, actor.session)).toBe(false);
    expect(
        (await staffBrowser(env, first).request(challenge)).headers.get(
            "location",
        ),
    ).toBe(login);
    expect((await second.request(challenge)).status).toBe(200);
    const next = { ...second.jar };
    const other = await env.db
        .prepare("SELECT browser_hash FROM staff_sessions")
        .first<string>("browser_hash");
    await env.db
        .prepare(
            "INSERT INTO transfer_accounts(id,login_hash,password_hash,had_staff_grant) VALUES('1',?,'unavailable',0)",
        )
        .bind(randomBytes(32).toString("hex"))
        .run();
    await env.db
        .prepare(
            "INSERT INTO transfer_proofs(session_hash,account_id,expires) VALUES(?,'1',unixepoch()+60)",
        )
        .bind(other)
        .run();
    await second.request(login, {
        email: actor.email,
        password: actor.password,
    });
    expect(
        (await staffBrowser(env, next).request(challenge)).headers.get(
            "location",
        ),
    ).toBe(login);
    expect(
        await env.db
            .prepare("SELECT count(*) n FROM transfer_proofs")
            .first("n"),
    ).toBe(0);
    const saved = { ...second.jar };
    expect((await second.request("/en/my/device/forget", {})).status).toBe(302);
    expect(
        (await staffBrowser(env, saved).request(challenge)).headers.get(
            "location",
        ),
    ).toBe(login);
    expect(
        await env.db
            .prepare("SELECT count(*) n FROM staff_sessions")
            .first("n"),
    ).toBe(0);
});

test("expired verification resumes only a safe local GET destination after a new proof", async () => {
    const actor = await staffFixture(env);
    await env.db
        .prepare("UPDATE staff_sessions SET mfa_until=unixepoch()")
        .run();
    const result = await actor.request(
        staffPath +
            "?state=public&language=en&topic=family&page=2&name=private&return_to=https://example.invalid",
    );
    expect(result.headers.get("location")).toBe(challenge);
    const safe = staffPath + "?state=public&language=en&topic=family&page=2";
    expect(
        (await env.db
            .prepare("SELECT return_to FROM staff_sessions")
            .first("return_to")) === safe,
    ).toBe(true);
    const next = await actor.request(verify, { code: actor.recovery[0]! });
    expect(next.status).toBe(303);
    expect(next.headers.get("location")).toBe(safe);
    expect(await permission(activeStaffSql, actor.session)).toBe(false);
    await env.db
        .prepare(
            "UPDATE staff_sessions SET return_to='//example.invalid',retry=1",
        )
        .run();
    const fallback = await actor.request(verify, { code: actor.recovery[1]! });
    expect(fallback.headers.get("location")).toBe(staffPath);
});

test("an altered MFA payload fails closed without granting a session or consuming recovery codes", async () => {
    const actor = await staffFixture(env);
    const attempt = await enter(actor);
    await env.db
        .prepare("UPDATE staff_mfa SET ciphertext=?")
        .bind(randomBytes(60).toString("base64"))
        .run();
    const denied = await attempt.request(verify, { code: actor.recovery[0]! });
    expect(denied.status).toBe(503);
    expect((await denied.text()).includes(actor.recovery[0]!)).toBe(false);
    expect(
        await env.db
            .prepare("SELECT count(*) n FROM staff_recovery")
            .first("n"),
    ).toBe(10);
    expect(
        await env.db
            .prepare(
                "SELECT count(*) n FROM staff_sessions WHERE mfa_at IS NULL",
            )
            .first("n"),
    ).toBe(1);
});

const trust = "__Host-lavbe-staff-trust";
const trustedSeconds = catalog.mfa.trustedDays * 86400;
const resume = async (
    actor: { email: string; password: string },
    value: string,
) => {
    const browser = staffBrowser(env, { [trust]: value });
    await browser.request(login);
    const reply = await browser.request(login, {
        email: actor.email,
        password: actor.password,
    });
    expect(reply.status).toBe(302);
    return { ...browser, to: reply.headers.get("location") };
};
async function trusted() {
    const actor = await staffFixture(env);
    const browser = await enter(actor);
    const answer = await browser.request(verify, {
        code: codeFor(actor.secret, 1),
        trust_browser: "1",
    });
    expect(answer.headers.get("location")).toBe(staffPath);
    const token = browser.jar[trust];
    if (!token) throw Error("Missing remembered browser");
    const proof = await env.db
        .prepare(
            "SELECT hash, mfa_at, mfa_until FROM staff_sessions WHERE user_id=? AND mfa_until-mfa_at=?",
        )
        .bind(actor.id, trustedSeconds)
        .first<{ hash: string; mfa_at: number; mfa_until: number }>();
    if (!proof) throw Error("Missing trusted server-side grant");
    return { actor, browser, answer, token, proof };
}

test("30-day browser trust survives a restart only after password, rotates once, and never restamps fresh MFA", async () => {
    const { actor, browser, token, answer, proof } = await trusted();
    expect(catalog.mfa.trustedDays).toBe(30);
    const lines = answer.headers.getSetCookie();
    const line = lines.find((v) => v.startsWith(trust + "="));
    for (const flag of [
        "Max-Age=" + trustedSeconds,
        "Secure",
        "HttpOnly",
        "SameSite=Strict",
        "Path=/",
    ])
        expect(line?.includes(flag)).toBe(true);
    expect(
        lines.some(
            (v) =>
                !v.startsWith(trust + "=") &&
                v.includes("Max-Age=" + trustedSeconds),
        ),
    ).toBe(false);
    expect((await browser.request(login)).headers.get("location")).toBe(
        staffPath,
    );
    expect(
        (
            await staffBrowser(env, { [trust]: token }).request(staffPath)
        ).headers.get("location"),
    ).toBe(login);
    expect(
        await permission(activeStaffSql, proof.hash, proof.mfa_until - 1),
    ).toBe(true);
    expect(await permission(activeStaffSql, proof.hash, proof.mfa_until)).toBe(
        false,
    );
    const days = 29 * 86400;
    await env.db
        .prepare(
            "UPDATE staff_sessions SET mfa_at=mfa_at-?,mfa_until=mfa_until-?,expires_at=expires_at-? WHERE hash=?",
        )
        .bind(days, days, days, proof.hash)
        .run();
    const recovered = await resume(actor, token);
    expect(recovered.to).toBe(staffPath);
    expect(!!recovered.jar[trust] && recovered.jar[trust] !== token).toBe(true);
    expect(await permission(activeStaffSql, proof.hash)).toBe(false);
    expect((await recovered.request(staffPath)).status).toBe(200);
    expect(
        (await recovered.request(staffPath + "/settings", {})).headers.get(
            "location",
        ),
    ).toBe(challenge);
    const latest = await env.db
        .prepare(
            "SELECT mfa_at,mfa_until FROM staff_sessions WHERE user_id=? AND mfa_until-mfa_at=?",
        )
        .bind(actor.id, trustedSeconds)
        .first();
    expect(latest).toEqual({
        mfa_at: proof.mfa_at - days,
        mfa_until: proof.mfa_until - days,
    });
    expect((await resume(actor, token)).to).toBe(challenge);
    const last = recovered.jar[trust]!;
    await recovered.request(logout, {});
    expect(!!recovered.jar[trust]).toBe(false);
    expect((await resume(actor, last)).to).toBe(challenge);
});

test("trusted MFA cannot move to a different account", async () => {
    const { actor, browser, token, proof } = await trusted();
    const other = await staffFixture(env);
    expect((await resume(other, token)).to).toBe(challenge);
    expect(await permission(activeStaffSql, proof.hash)).toBe(false);
    expect((await browser.request(staffPath)).headers.get("location")).toBe(
        login,
    );
    expect((await resume(actor, token)).to).toBe(challenge);
});

test("forgetting the device revokes browser trust even after a restart", async () => {
    const fresh = await trusted();
    const copy = staffBrowser(env, { [trust]: fresh.token });
    const device = await copy.request("/en/my/device");
    expect(device.headers.get("cache-control")).toContain("no-store");
    expect(
        parseHTML(await device.text()).document.querySelector(
            'form[action="/en/my/device/forget"]',
        ),
    ).toBeTruthy();
    expect((await copy.request("/en/my/device/forget", {})).status).toBe(302);
    expect(!!copy.jar[trust]).toBe(false);
    expect(await permission(activeStaffSql, fresh.proof.hash)).toBe(false);
    expect((await resume(fresh.actor, fresh.token)).to).toBe(challenge);
});

test("only an explicitly selected authenticator challenge can remember the browser across all locales", async () => {
    const actor = await staffFixture(env);
    expect(!!actor.jar[trust]).toBe(false);
    const browser = await enter(actor);
    for (const l of catalog.languages) {
        const doc = parseHTML(
            await (
                await browser.request(
                    "/" + l.segment + "/moderation/mfa/challenge",
                )
            ).text(),
        ).document;
        const checkbox = doc.querySelector("input[name=trust_browser]");
        expect(checkbox?.hasAttribute("checked")).toBe(false);
        expect(checkbox?.parentElement?.textContent?.trim()).toBe(
            l.moderation.trust_browser.replace(
                ":days",
                String(catalog.mfa.trustedDays),
            ),
        );
        expect(doc.querySelector("#trust-hint")?.textContent).toBe(
            l.moderation.trust_browser_hint,
        );
    }
    await browser.request(verify, {
        code: actor.recovery[0]!,
        trust_browser: "1",
    });
    expect(!!browser.jar[trust]).toBe(false);
    expect((await browser.request(staffPath)).status).toBe(200);
    const untrusted = await enter(actor);
    await untrusted.request(verify, { code: codeFor(actor.secret, 1) });
    expect(!!untrusted.jar[trust]).toBe(false);
    expect((await untrusted.request(staffPath)).status).toBe(200);
});

test("expired browser trust requires MFA", async () => {
    const first = await trusted();
    await env.db
        .prepare(
            "UPDATE staff_sessions SET mfa_at=unixepoch()-?,mfa_until=unixepoch() WHERE hash=?",
        )
        .bind(trustedSeconds, first.proof.hash)
        .run();
    expect((await resume(first.actor, first.token)).to).toBe(challenge);
});
test("account version changes invalidate trust", async () => {
    const second = await trusted();
    await env.db
        .prepare("UPDATE staff_users SET version=version+1 WHERE id=?")
        .bind(second.actor.id)
        .run();
    expect((await resume(second.actor, second.token)).to).toBe(challenge);
});
test("grant removal blocks even trusted browsers", async () => {
    const third = await trusted();
    await env.db
        .prepare("UPDATE staff_grants SET active=0 WHERE user_id=?")
        .bind(third.actor.id)
        .run();
    expect((await resume(third.actor, third.token)).to).toBe(login);
});

test("incorrect password and modified browser proof never restore a trusted grant", async () => {
    const { actor, token } = await trusted();
    expect((await resume({ ...actor, password: "invalid" }, token)).to).toBe(
        login,
    );
    expect(
        (await resume(actor, token.slice(0, 5) + "x" + token.slice(6))).to,
    ).toBe(challenge);
});
