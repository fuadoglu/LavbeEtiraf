import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { Context, Hono } from "hono";
import { contextStorage } from "hono/context-storage";
import { parseHTML } from "linkedom";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { Bindings } from "../src/data";
import type { ReaderApp } from "../src/grants";
import { staffRoutes } from "../src/staff";
import { issueStaffInvitation } from "../src/staff-grants";
import {
    loginAddress,
    matchesStaffPassword,
    workspaceRotation,
} from "../src/staff-password";
import { lab, origin } from "./lab";
import { codeFor, seedStaff, staffPath } from "./staff-fixture";

const secret = () => "base64:" + randomBytes(32).toString("base64");
const password = () => randomBytes(32).toString("base64url");
const owner = "owner@example.invalid";
const key = secret();
const operator = randomUUID() + "@operator.invalid";
const verifier = (id: string, token: string) =>
    "workspace-v1$" +
    createHmac("sha256", key)
        .update("workspace-password:v1:" + id + ":" + token)
        .digest("hex");
let site: Awaited<ReturnType<typeof lab>>;
let env: Bindings;
beforeAll(async () => {
    site = await lab();
    env = {
        DB: site.db,
        LAB: "workspace",
        WORKSPACE: true,
        TEST_KEY: key,
        TEST_MFA_KEY: secret(),
        OPERATOR_EMAIL: operator,
    };
});
afterAll(async () => site?.mf.dispose());

test("workspace operators map to the fixed owner and credentials are bound to one directory id and runtime", async () => {
    const context = (overrides: Partial<Bindings> = {}) =>
        new Context<ReaderApp>(new Request(origin), {
            env: { ...env, ...overrides },
        });
    const local = context({ LAB: "synthetic", WORKSPACE: undefined });
    expect(loginAddress(env, operator) === owner).toBe(true);
    expect(loginAddress(local.env, operator) === operator).toBe(true);
    const token = password();
    const moderator = {
        id: "2",
        email: "moderator@example.invalid",
        password_hash: verifier("2", token),
    };
    const c = context();
    const bcrypt = { ...moderator, password_hash: await hash(token, 4) };
    expect(await matchesStaffPassword(local, bcrypt, token)).toBe(true);
    expect(await matchesStaffPassword(c, bcrypt, token)).toBe(false);
    expect(await matchesStaffPassword(c, moderator, token)).toBe(true);
    expect(await matchesStaffPassword(c, moderator, password())).toBe(false);
    for (const user of [
        null,
        { ...moderator, email: owner },
        { ...moderator, id: "3" },
        { ...moderator, password_hash: "workspace-v1$" },
        { ...moderator, password_hash: null },
    ])
        expect(await matchesStaffPassword(c, user, token)).toBe(false);
    for (const invalid of [
        context({ TEST_KEY: secret() }),
        context({ LAB: "synthetic" }),
        context({ WORKSPACE: undefined }),
    ])
        expect(await matchesStaffPassword(invalid, moderator, token)).toBe(
            false,
        );
    const short = password().slice(0, 20);
    expect(
        await matchesStaffPassword(
            c,
            {
                ...moderator,
                password_hash: verifier(moderator.id, short),
            },
            short,
        ),
    ).toBe(false);
    const actor = { id: moderator.id, session: password(), fresh: true };
    const first = await workspaceRotation(c, actor, 1);
    expect(first.verifier === verifier(actor.id, first.password)).toBe(true);
    expect(
        (await workspaceRotation(c, actor, 2)).password !== first.password,
    ).toBe(true);
    expect(
        (await workspaceRotation(c, { ...actor, session: password() }, 1))
            .password !== first.password,
    ).toBe(true);
    await expect(
        workspaceRotation(c, { ...actor, fresh: false }, 1),
    ).rejects.toThrow();
    await expect(workspaceRotation(local, actor, 1)).rejects.toThrow();
});

// Exercise the staff handlers against disposable D1 independently of the outer
// Worker's HTTP admission and CSRF middleware, which have their own tests.
test("workspace rotation requires fresh MFA, the current token and the server proposal, then revokes every session", async () => {
    const app = new Hono<ReaderApp>()
        .use(contextStorage())
        .route("/", staffRoutes);
    const jar = new Map<string, string>();
    async function request(suffix: string, form?: Record<string, string>) {
        const result = await app.request(
            origin + staffPath + suffix,
            {
                method: form ? "POST" : "GET",
                headers: {
                    Cookie: [...jar].map(([k, v]) => k + "=" + v).join("; "),
                },
                body: form ? new URLSearchParams(form) : undefined,
            },
            env,
        );
        for (const line of result.headers.getSetCookie()) {
            const [k, v] = line.split(";")[0]!.split("=");
            if (v) jar.set(k!, v);
            else jar.delete(k!);
        }
        return result;
    }
    const { db } = site;
    const actor = await seedStaff(site, { id: "1", email: owner });
    expect(await issueStaffInvitation(env, owner, "Fixture", "en", true)).toBe(
        false,
    );
    expect((await request("/setup")).status).toBe(404);
    expect((await request("/setup", {})).status).toBe(404);
    const login = (token: string) =>
        request("/login", { email: operator.toUpperCase(), password: token });
    expect((await login(actor.password)).headers.get("location")).toBe(
        staffPath + "/login",
    );
    const current = password();
    await db
        .prepare("UPDATE staff_users SET password_hash=? WHERE id='1'")
        .bind(verifier("1", current))
        .run();
    expect((await login(current)).headers.get("location")).toBe(
        staffPath + "/mfa/enroll",
    );
    expect((await request("/profile")).headers.get("location")).toBe(
        staffPath + "/mfa/enroll",
    );
    const setup = parseHTML(
        await (await request("/mfa/enroll")).text(),
    ).document;
    const seed = setup.querySelector(
        ".moderation-setup-manual code",
    )?.textContent;
    if (!seed) throw Error("Missing synthetic enrollment");
    expect(
        (await request("/mfa/confirm", { code: codeFor(seed) })).status,
    ).toBe(200);
    const html = await (await request("/profile")).text();
    expect(html.includes(operator) || html.includes(current)).toBe(false);
    const doc = parseHTML(html).document;
    expect(
        !!doc.querySelector('input[name="email"], input[name="password"]'),
    ).toBe(false);
    const proposed = doc.querySelector(
        ".moderation-setup-manual code",
    )?.textContent;
    const version = doc
        .querySelector('input[name="profile_version"]')
        ?.getAttribute("value");
    if (!proposed || !version) throw Error("Missing workspace rotation form");
    const fields = {
        profile_version: version,
        current_password: current,
        password_confirmation: proposed,
    };
    const save = (patch = {}) =>
        request("/profile/password", { ...fields, ...patch });
    expect((await request("/profile/email", fields)).status).toBe(404);
    expect((await save({ password: password() })).status).toBe(422);
    expect((await save({ password_confirmation: password() })).status).toBe(
        422,
    );
    expect((await save({ current_password: password() })).status).toBe(422);
    await db.prepare("UPDATE staff_sessions SET mfa_at=unixepoch()-301").run();
    expect((await request("/profile")).headers.get("location")).toBe(
        staffPath + "/mfa/challenge",
    );
    expect((await save()).headers.get("location")).toBe(
        staffPath + "/mfa/challenge",
    );
    await db.prepare("UPDATE staff_sessions SET mfa_at=unixepoch()").run();
    expect((await save()).headers.get("location")).toBe(staffPath + "/login");
    expect(
        await db.prepare("SELECT count(*) n FROM staff_sessions").first("n"),
    ).toBe(0);
    const saved = await db
        .prepare("SELECT password_hash FROM staff_users WHERE id='1'")
        .first("password_hash");
    expect(saved === verifier("1", proposed)).toBe(true);
    expect(
        await db
            .prepare(
                "SELECT count(*) n FROM staff_audit WHERE action='change_profile_password'",
            )
            .first("n"),
    ).toBe(1);
    expect((await login(current)).headers.get("location")).toBe(
        staffPath + "/login",
    );
    expect((await login(proposed)).headers.get("location")).toBe(
        staffPath + "/mfa/challenge",
    );
});
