import { randomBytes, randomUUID } from "node:crypto";
import { compare } from "bcryptjs";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, expect, test } from "vitest";
import catalog from "../.generated/catalog.json";
import { issueStaffInvitation } from "../src/staff-grants";
import { delivered } from "../src/staff-effects";
import { lab } from "./lab";
import {
    seedStaff,
    staffBrowser,
    staffFixture,
    staffPath,
} from "./staff-fixture";

const setup = staffPath + "/setup",
    grants = staffPath + "/grants";
const key = "base64:" + randomBytes(32).toString("base64");
const email = () => randomUUID() + "@example.invalid",
    secret = () => randomBytes(24).toString("base64url");
const command = () => ({
    idempotency_key: randomBytes(catalog.reader.keyLength / 2).toString("hex"),
    reason: "Synthetic access decision",
});
let env: Awaited<ReturnType<typeof lab>>;
beforeEach(async () => {
    env = await lab([], true, key);
});
afterEach(async () => {
    await env?.mf.dispose();
});

const invite = (address: string, reset = false) =>
    issueStaffInvitation(
        { DB: env.db, LAB: "synthetic", TEST_KEY: key },
        address,
        "Synthetic participant",
        "en",
        reset,
    );
async function proof(address: string, reset = false) {
    expect(await invite(address, reset)).toBe(true);
    const code = await delivered(env.db, key, "invite", address);
    expect(!!code && /^[A-Za-z0-9_-]{43}$/.test(code)).toBe(true);
    return code!;
}
const params = (
    email: string,
    confirmation_code: string,
    password = secret(),
) => ({ email, confirmation_code, password, password_confirmation: password });
async function count(sql: string, ...args: string[]) {
    return env.db
        .prepare("SELECT COUNT(*) n FROM " + sql)
        .bind(...args)
        .first<number>("n");
}
async function grantId(id: string, locale: string) {
    const grant = await env.db
        .prepare(
            "SELECT CAST(id AS TEXT) grant_id FROM staff_grants WHERE user_id=? AND locale=?",
        )
        .bind(id, locale)
        .first<string>("grant_id");
    expect(!!grant).toBe(true);
    return grant!;
}

test("setup is private across all locales, consumes one replacement invitation and never creates a grant", async () => {
    const visitor = staffBrowser(env),
        address = email();
    const first = await proof(address),
        code = await proof(address);
    expect(first === code).toBe(false);
    for (const l of catalog.languages) {
        const url = "/" + l.segment + "/moderation/setup";
        const view = await visitor.request(url);
        expect(view.status).toBe(200);
        expect(view.headers.get("cache-control")).toContain("no-store");
        expect(view.headers.get("referrer-policy")).toBe("no-referrer");
        expect(view.headers.get("x-robots-tag")).toContain("noindex");
        const html = await view.text();
        expect(html.includes(code) || html.includes(address)).toBe(false);
        const doc = parseHTML(html).document;
        expect(
            !!doc.querySelector(
                'form[method="post"][action="' +
                    url +
                    '"] input[name="confirmation_code"][autocomplete="one-time-code"]',
            ),
        ).toBe(true);
    }
    for (const table of ["staff_invitations", "staff_mail"]) {
        const stored = JSON.stringify(
            await env.db.prepare("SELECT * FROM " + table).all(),
        );
        expect(
            stored.includes(code) ||
                stored.includes(first) ||
                stored.includes(address),
        ).toBe(false);
    }
    expect(await count("staff_users")).toBe(0);
    expect(
        (await visitor.request(setup, params(address, first))).headers.get(
            "location",
        ),
    ).toBe(setup);
    expect(
        (await visitor.request(setup, params(email(), code))).headers.get(
            "location",
        ),
    ).toBe(setup);
    const body = params(address.toUpperCase(), code);
    const race = await Promise.all([
        visitor.request(setup, body),
        visitor.request(setup, body),
    ]);
    expect(race.map((r) => r.headers.get("location")).sort()).toEqual([
        staffPath + "/login",
        setup,
    ]);
    expect((await visitor.request(setup, body)).headers.get("location")).toBe(
        setup,
    );
    expect(await count("staff_invitations")).toBe(0);
    expect(
        await count(
            "staff_users WHERE email=? AND verified_at IS NOT NULL AND activated_at IS NOT NULL",
            address,
        ),
    ).toBe(1);
    expect(await count("staff_grants")).toBe(0);
    expect(await count("staff_sessions")).toBe(0);
    expect(
        await count(
            "staff_audit WHERE actor='staff_cli' AND action='staff_invitation_accepted'",
        ),
    ).toBe(1);
    const digest = await env.db
        .prepare("SELECT password_hash FROM staff_users")
        .first<string>("password_hash");
    expect(!!digest && (await compare(body.password, digest))).toBe(true);
    expect(await invite(address)).toBe(false);
    expect(await invite(address, true)).toBe(false);
});

test("setup refuses non-lab destinations, CSRF failure, expired proofs and unsuitable passwords", async () => {
    const visitor = staffBrowser(env),
        address = email();
    expect(await invite("outside@invalid.invalid")).toBe(false);
    expect(
        await issueStaffInvitation(
            { DB: env.db, TEST_KEY: key },
            address,
            "Synthetic",
            "en",
        ),
    ).toBe(false);
    expect(await count("staff_mail")).toBe(0);
    const code = await proof(address);
    await visitor.request(setup);
    expect(
        (await visitor.request(setup, { ...params(address, code), _token: "" }))
            .status,
    ).toBe(403);
    for (const body of [
        params(address, code, secret().slice(0, catalog.staff.minPassword - 1)),
        params(address, code, "ə".repeat(catalog.staff.passwordBytes)),
        { ...params(address, code), password_confirmation: secret() },
    ]) {
        expect(
            (await visitor.request(setup, body)).headers.get("location"),
        ).toBe(setup);
    }
    await env.db
        .prepare("UPDATE staff_invitations SET expires=unixepoch()")
        .run();
    expect(
        (await visitor.request(setup, params(address, code))).headers.get(
            "location",
        ),
    ).toBe(setup);
    expect(await count("staff_users")).toBe(0);
    expect(await count("staff_audit")).toBe(0);
});

test("staff reset verifies the current grant and credential, preserves MFA, and revokes all sessions", async () => {
    const member = await staffFixture(env, { admin: false });
    const code = await proof(member.email, true),
        visitor = staffBrowser(env);
    await visitor.request(setup);
    expect(
        (
            await visitor.request(
                setup,
                params(member.email, code, member.password),
            )
        ).headers.get("location"),
    ).toBe(setup);
    const replacement = params(member.email, code);
    expect(
        (await visitor.request(setup, replacement)).headers.get("location"),
    ).toBe(staffPath + "/login");
    expect(await count("staff_invitations")).toBe(0);
    expect(await count("staff_sessions")).toBe(0);
    expect(await count("staff_mfa WHERE user_id=?", member.id)).toBe(1);
    expect(await count("staff_users WHERE id=? AND version=2", member.id)).toBe(
        1,
    );
    expect(
        await count(
            "staff_audit WHERE actor='staff_cli' AND action='staff_password_reset' AND target=?",
            member.id,
        ),
    ).toBe(1);
    const digest = await env.db
        .prepare("SELECT password_hash FROM staff_users WHERE id=?")
        .bind(member.id)
        .first<string>("password_hash");
    expect(!!digest && (await compare(replacement.password, digest))).toBe(
        true,
    );
    const stale = await proof(member.email, true);
    await env.db
        .prepare("UPDATE staff_users SET version=version+1, email=? WHERE id=?")
        .bind(email(), member.id)
        .run();
    expect(await count("staff_invitations")).toBe(0);
    expect(
        (await visitor.request(setup, params(member.email, stale))).headers.get(
            "location",
        ),
    ).toBe(setup);
});

test("staff candidate lookup is POST-only with independent, private paging and a small result set", async () => {
    const admin = await staffFixture(env);
    const term = randomUUID();
    const rows = Array.from(
        {
            length:
                Math.max(catalog.staff.pageSize, catalog.staff.userLookup) + 2,
        },
        (_, i) => ({
            id: randomUUID(),
            address:
                term + "-" + String(i).padStart(3, "0") + "@example.invalid",
        }),
    );
    await env.db.batch(
        rows.flatMap((row) => [
            env.db
                .prepare(
                    "INSERT INTO staff_users(id,name,email,activated_at,verified_at) VALUES(?,'Synthetic',?,unixepoch(),unixepoch())",
                )
                .bind(row.id, row.address),
            env.db
                .prepare(
                    "INSERT INTO staff_grants(user_id,role,locale,reason) VALUES(?,'moderator','az','Synthetic')",
                )
                .bind(row.id),
        ]),
    );
    const localName = "Əlavə sınaq";
    await env.db
        .prepare("UPDATE staff_users SET name=? WHERE id=?")
        .bind(localName, rows[0]!.id)
        .run();
    const localResult = await admin.request(grants + "/search", {
        user_search: localName,
    });
    expect(localResult.status).toBe(200);
    const localOptions = parseHTML(
        await localResult.text(),
    ).document.querySelector("#user_id");
    expect(localOptions?.textContent?.includes(rows[0]!.address)).toBe(true);
    const hidden = term + "-hidden@example.invalid";
    await env.db
        .prepare(
            "INSERT INTO staff_users(id,name,email,verified_at) VALUES(?,'Ineligible',?,unixepoch())",
        )
        .bind(randomUUID(), hidden)
        .run();
    expect((await admin.request(grants + "?user_search=x")).status).toBe(404);
    expect((await admin.request(grants + "?grants_page=0")).status).toBe(404);
    expect(
        (
            await admin.request(grants + "/search", {
                user_search: term,
                users_page: "99",
            })
        ).status,
    ).toBe(404);
    const result = await admin.request(grants + "/search", {
        user_search: term.toUpperCase(),
    });
    expect(result.status).toBe(200);
    expect(result.headers.get("cache-control")).toContain("no-store");
    expect(result.headers.get("referrer-policy")).toBe("no-referrer");
    expect(result.headers.get("x-robots-tag")).toContain("noindex");
    const doc = parseHTML(await result.text()).document;
    expect(doc.querySelectorAll("#access optgroup option").length).toBe(
        catalog.languages.length,
    );
    expect(doc.querySelectorAll(".moderation-grant").length).toBe(
        catalog.staff.pageSize,
    );
    expect(doc.querySelectorAll("#user_id option").length).toBe(
        catalog.staff.userLookup + 1,
    );
    expect(
        [...doc.querySelectorAll("a,form")].some((node) =>
            (node.getAttribute("href") ?? node.getAttribute("action") ?? "")
                .toLowerCase()
                .includes(term),
        ),
    ).toBe(false);
    const page = await admin.request(grants + "/search", {
        user_search: term,
        page: "2",
        page_for: "users_page",
        grants_page: "2",
    });
    expect(page.status).toBe(200);
    const second = parseHTML(await page.text()).document;
    expect(second.querySelectorAll(".moderation-grant").length).toBe(
        rows.length + 1 - catalog.staff.pageSize,
    );
    expect(second.querySelectorAll("#user_id option").length).toBe(
        rows.length + 1 - catalog.staff.userLookup,
    );
    expect(
        second.querySelector("#user_id")?.textContent?.includes(hidden),
    ).toBe(false);
});

test("only current admins may grant and revoke, with an eligible independent target and a fresh challenge", async () => {
    const admin = await staffFixture(env),
        member = await staffFixture(env, { admin: false });
    const ownGrant = await grantId(admin.id, "*"),
        memberGrant = await grantId(member.id, "en");
    const decision = { ...command(), access: "*", user_id: member.id };
    expect((await member.request(grants)).status).toBe(404);
    expect(
        (await member.request(grants + "/search", { user_search: "x" })).status,
    ).toBe(404);
    expect(
        (await member.request(grants, { ...decision, user_id: admin.id }))
            .status,
    ).toBe(404);
    expect(
        (await admin.request(grants, { ...decision, _token: "" })).status,
    ).toBe(403);
    expect(
        (await admin.request(grants, { ...decision, user_id: admin.id }))
            .status,
    ).toBe(403);
    expect(
        (await admin.request(grants + "/" + ownGrant + "/revoke", command()))
            .status,
    ).toBe(403);
    expect(
        (await admin.request(grants, { ...decision, user_id: randomUUID() }))
            .status,
    ).toBe(404);
    await env.db
        .prepare(
            "UPDATE staff_sessions SET mfa_at=unixepoch()-? WHERE user_id=?",
        )
        .bind(catalog.mfa.freshSeconds + 3, admin.id)
        .run();
    for (const path of [grants, grants + "/" + memberGrant + "/revoke"]) {
        const result = await admin.request(path, decision);
        expect(result.status).toBe(303);
        expect(result.headers.get("location")).toBe(
            staffPath + "/mfa/challenge",
        );
    }
    expect(
        await count("staff_grants WHERE user_id=? AND role='admin'", member.id),
    ).toBe(0);
    expect(await count("staff_grants WHERE active=1")).toBe(2);
    expect(await count("staff_grant_receipts")).toBe(0);
    expect(await count("staff_audit WHERE action IN ('grant','revoke')")).toBe(
        0,
    );
});

test("grant commands reject ambiguous, missing or malformed payloads", async () => {
    const admin = await staffFixture(env),
        member = await seedStaff(env, { admin: false });
    const decision = { ...command(), access: "*", user_id: member.id };
    for (const extra of [
        { access: "xx" },
        { role: "moderator" },
        { locale: "az" },
        { user_id: "0" },
        { reason: "<b></b>" },
        { idempotency_key: "short" },
    ]) {
        expect(
            (await admin.request(grants, { ...decision, ...extra })).status,
        ).toBe(422);
    }
    expect(await count("staff_grant_receipts")).toBe(0);
    expect(await count("staff_audit WHERE action='grant'")).toBe(0);
});

test("parallel multilingual decisions commit once, reject changed input, and stale commands cannot replay after revoke or regrant", async () => {
    const admin = await staffFixture(env);
    const member = await seedStaff(env, {
        admin: false,
        locales: [],
        id: "9007199254740993",
    });
    const alternate = "/az/moderation/grants";
    const decision = { ...command(), access: "pt-br", user_id: member.id };
    const race = await Promise.all([
        admin.request(grants, decision),
        admin.request(alternate, { ...decision, access: "pt-BR" }),
    ]);
    expect(race.map((r) => r.headers.get("location"))).toEqual([
        grants,
        alternate,
    ]);
    expect(
        await count(
            "staff_grants WHERE user_id=? AND locale='pt-BR' AND active=1",
            member.id,
        ),
    ).toBe(1);
    const id = await grantId(member.id, "pt-BR");
    expect(
        (await admin.request(grants, { ...decision, access: "*" })).status,
    ).toBe(409);
    const remove = "/" + id + "/revoke",
        withdrawal = command();
    const revokes = await Promise.all([
        admin.request(grants + remove, withdrawal),
        admin.request(alternate + remove, withdrawal),
    ]);
    expect(revokes.map((r) => r.headers.get("location"))).toEqual([
        grants,
        alternate,
    ]);
    expect(
        (
            await admin.request(grants + remove, {
                ...withdrawal,
                reason: withdrawal.reason + " changed",
            })
        ).status,
    ).toBe(409);
    expect(
        (await admin.request(grants, decision)).headers.get("location"),
    ).toBe(grants);
    expect(
        await count("staff_grants WHERE user_id=? AND active=1", member.id),
    ).toBe(0);
    const regrant = {
        ...command(),
        user_id: member.id,
        role: "moderator",
        locale: "pt-br",
    };
    expect((await admin.request(grants, regrant)).headers.get("location")).toBe(
        grants,
    );
    expect(
        (await admin.request(grants + remove, withdrawal)).headers.get(
            "location",
        ),
    ).toBe(grants);
    expect(
        await count(
            "staff_grants WHERE user_id=? AND id=? AND active=1 AND revoked_at IS NULL",
            member.id,
            id,
        ),
    ).toBe(1);
    expect(await count("staff_grants WHERE user_id=?", member.id)).toBe(1);
    expect(
        await count(
            "staff_audit WHERE action='grant' AND actor=? AND target=?",
            admin.id,
            member.id,
        ),
    ).toBe(2);
    expect(
        await count(
            "staff_audit WHERE action='revoke' AND actor=? AND target=?",
            admin.id,
            member.id,
        ),
    ).toBe(1);
    expect(await count("staff_grant_receipts")).toBe(3);
    const stored = JSON.stringify(
        await env.db.prepare("SELECT * FROM staff_grant_receipts").all(),
    );
    expect(
        stored.includes(decision.idempotency_key) ||
            stored.includes(decision.reason),
    ).toBe(false);
});

test("admin promotion and removal re-evaluate existing sessions and last grant loss also cancels pending reset", async () => {
    const admin = await staffFixture(env),
        member = await staffFixture(env, { admin: false });
    const promote = { ...command(), user_id: member.id, access: "*" };
    expect((await admin.request(grants, promote)).headers.get("location")).toBe(
        grants,
    );
    expect((await member.request(grants)).status).toBe(200);
    const adminRole = await grantId(member.id, "*"),
        modRole = await grantId(member.id, "en");
    const pending = await proof(member.email, true);
    expect(
        (
            await admin.request(grants + "/" + adminRole + "/revoke", command())
        ).headers.get("location"),
    ).toBe(grants);
    expect((await member.request(grants)).status).toBe(404);
    expect(await count("staff_sessions WHERE user_id=?", member.id)).toBe(1);
    expect(
        (
            await admin.request(grants + "/" + modRole + "/revoke", command())
        ).headers.get("location"),
    ).toBe(grants);
    expect(await count("staff_sessions WHERE user_id=?", member.id)).toBe(0);
    expect(await count("staff_invitations")).toBe(0);
    const visitor = staffBrowser(env);
    await visitor.request(setup);
    expect(
        (
            await visitor.request(setup, params(member.email, pending))
        ).headers.get("location"),
    ).toBe(setup);
    expect(await invite(member.email, true)).toBe(false);
    expect(await count("staff_mfa WHERE user_id=?", member.id)).toBe(1);
});

test("two administrators cannot revoke each other in concurrent requests", async () => {
    const left = await staffFixture(env),
        right = await staffFixture(env);
    const leftGrant = await grantId(left.id, "*"),
        rightGrant = await grantId(right.id, "*");
    await Promise.all([
        left.request(grants + "/" + rightGrant + "/revoke", command()),
        right.request(grants + "/" + leftGrant + "/revoke", command()),
    ]);
    expect(
        await count(
            "staff_grants WHERE active=1 AND role='admin' AND revoked_at IS NULL",
        ),
    ).toBe(1);
    expect(await count("staff_sessions")).toBe(1);
    expect(await count("staff_grant_receipts")).toBe(1);
    expect(await count("staff_audit WHERE action='revoke'")).toBe(1);
});
