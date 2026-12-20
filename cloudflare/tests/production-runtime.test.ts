import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Context } from "hono";
import { parseHTML } from "linkedom";
import { beforeAll, afterAll, expect, test } from "vitest";
import { hash as bcrypt } from "bcryptjs";
import catalog from "../.generated/catalog.json";
import app from "../src/index";
import production from "../src/production";
import { enabledRuntime, isProduction, type Bindings } from "../src/data";
import type { ReaderApp } from "../src/grants";
import {
    authorizeProduction,
    authorizeWorkspace,
    admitted,
    publicRequest,
    productionOrigin as origin,
} from "../src/workspace-runtime";
import {
    loginAddress,
    matchesStaffPassword,
    workspaceRotation,
} from "../src/staff-password";
import { lab, now } from "./lab";

let site: Awaited<ReturnType<typeof lab>>;
const key = () => "base64:" + randomBytes(32).toString("base64");
const operator = randomUUID() + "@private.invalid";
const notices = Object.fromEntries(
    catalog.languages.map((l) => [l.code, l.code + " notice\n\n<literal>"]),
);
const publicContact = "help@operator.invalid";
function runtime(): Bindings {
    return {
        DB: site.db,
        CLOCK: now,
        PRODUCTION: true,
        OPERATOR_EMAIL: operator,
        TEST_KEY: key(),
        TEST_MFA_KEY: key(),
        OPERATOR_NAME: "Example Operator",
        PRIVACY_EMAIL: publicContact,
        OPERATOR_NOTICES: notices,
    };
}
beforeAll(async () => {
    site = await lab();
});
afterAll(async () => site?.mf.dispose());
test("public admission is tied to one object and host, and rejects all lab flags", async () => {
    const env = runtime();
    const url = origin + "/robots.txt";
    const spoof = {
        headers: {
            PRODUCTION: "true",
            INDEX_HEADER_MODE: "compare",
            LAB: "synthetic",
        },
    };
    expect((await app.request(url, spoof, env)).status).toBe(403);
    expect(() => authorizeWorkspace(env, origin)).toThrow();
    for (const bad of [
        "http://lavbe.com",
        "https://www.lavbe.com",
        origin + ".invalid",
        "http://localhost",
    ]) {
        expect(() => authorizeProduction(env, bad)).toThrow();
    }
    for (const extra of [
        { LAB: "synthetic" },
        { WORKSPACE: true as const },
        { INDEX_HEADER_MODE: "compare" },
        { TEST_TAGS: "both" as const },
        { AUTOMATION_LAB: "synthetic" as const },
        { DISCOVERY_SAMPLE: "both" as const },
        { TEST_TRAFFIC: "aggregate" as const },
        { TEST_RETENTION: { rejected: 1 } },
    ])
        expect(() =>
            authorizeProduction({ ...env, ...extra }, origin),
        ).toThrow();
    expect(enabledRuntime({ ...env, LAB: "synthetic" })).toBe(false);
    authorizeProduction(env, origin);
    expect(Object.isFrozen(env)).toBe(true);
    expect(admitted({ ...env }, origin)).toBe(false);
    expect(admitted(env, origin + ".invalid")).toBe(false);
    const response = await app.request(url, spoof, env);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(
        catalog.discovery.robots.replace("{origin}", origin),
    );
    expect(response.headers.has("X-Robots-Tag")).toBe(false);
    const testEnv: Bindings = {
        DB: site.db,
        LAB: "workspace",
        CLOCK: now,
        WORKSPACE: true,
    };
    const testOrigin = "https://workspace.example.invalid";
    authorizeWorkspace(testEnv, testOrigin);
    expect(publicRequest(testEnv, testOrigin)).toBe(false);
    const blocked = await app.request(
        testOrigin + "/robots.txt",
        spoof,
        testEnv,
    );
    expect(blocked.headers.get("X-Robots-Tag")).toContain("noindex");
    expect(await blocked.text()).toContain("Disallow: /\n");
});
test("hosted owner credentials require the configured address and a fresh challenge for rotation", async () => {
    const env = runtime();
    authorizeProduction(env, origin);
    const owner = "owner@example.invalid";
    const c = new Context<ReaderApp>(new Request(origin), { env });
    expect(isProduction(env)).toBe(true);
    expect(loginAddress(env, operator) === owner).toBe(true);
    for (const alias of [
        owner,
        "moderator@example.invalid",
        "other@private.invalid",
        "",
    ]) {
        expect(loginAddress(env, alias) === "").toBe(true);
    }
    const actor = { id: "1", session: randomUUID(), fresh: true };
    await expect(
        workspaceRotation(c, { ...actor, fresh: false }, 1),
    ).rejects.toThrow();
    const rotation = await workspaceRotation(c, actor, 1);
    const user = {
        id: actor.id,
        email: owner,
        password_hash: rotation.verifier,
    };
    expect(await matchesStaffPassword(c, user, rotation.password)).toBe(true);
    expect(
        await matchesStaffPassword(c, { ...user, id: "2" }, rotation.password),
    ).toBe(false);
    expect(
        await matchesStaffPassword(
            c,
            { ...user, password_hash: await bcrypt(rotation.password, 4) },
            rotation.password,
        ),
    ).toBe(false);
    for (const path of [
        "/en/my/transfer",
        "/en/moderation/setup",
        "/_ui/admin-preview",
    ]) {
        expect((await app.request(origin + path, {}, env)).status).toBe(404);
    }
});
test("all localized privacy, data request and operator pages render the public contact and escaped notice only", async () => {
    const env = runtime();
    authorizeProduction(env, origin);
    for (const l of catalog.languages) {
        for (const page of ["operator", "privacy", "data_request"]) {
            const result = await app.request(
                origin + "/" + l.segment + "/legal/" + page,
                {},
                env,
            );
            expect(result.status).toBe(200);
            expect(result.headers.get("X-Robots-Tag")).toContain("noindex");
            expect(result.headers.get("Cache-Control")).toContain("no-store");
            const body = await result.text();
            const article = parseHTML(body).document.querySelector(
                "article.reading-page",
            );
            expect(
                article
                    ?.querySelector('a[href^="mailto:"]')
                    ?.getAttribute("href"),
            ).toBe("mailto:" + publicContact);
            expect(article?.textContent).toContain("Example Operator");
            expect(article?.textContent).toContain(l.code + " notice");
            expect(article?.textContent).toContain("<literal>");
            expect(body.includes(operator) || body.includes("<literal>")).toBe(
                false,
            );
        }
    }
    const invalid = { ...env, PRIVACY_EMAIL: "unsafe@domain.invalid?bcc=bad" };
    authorizeProduction(invalid, origin);
    const text = await (
        await app.request(origin + "/az/legal/privacy", {}, invalid)
    ).text();
    expect(text.includes(operator) || text.includes("mailto:")).toBe(false);
});

test("production HTML opts out of intermediary transforms without changing the cache policy of technical files", async () => {
    const seal = randomBytes(32).toString("hex");
    const host = new URL(origin).hostname;
    await site.db
        .prepare(readFileSync("scripts/workspace-identity.sql", "utf8"))
        .run();
    await site.db
        .prepare("INSERT INTO workspace_identity VALUES(?,?,1)")
        .bind(host, seal)
        .run();
    const env: Parameters<typeof production.fetch>[1] = {
        PRODUCTION_MODE: "public-v1",
        PRODUCTION_HOST: host,
        DB: site.db,
        ASSETS: {} as Fetcher,
        APP_KEY: key(),
        MFA_KEY: key(),
        OPERATOR_EMAIL: operator,
        DATABASE_SEAL: seal,
    };
    for (const [path, policy] of [
        ["/up", "private, no-store, no-transform"],
        ["/az", "private, no-store, no-transform"],
        ["/az/moderation/login", "private, no-store, no-transform"],
        ["/ready", "private, no-store"],
        [
            "/robots.txt",
            "max-age=" + catalog.discovery.robotsSeconds + ", public",
        ],
        ["/sitemap.xml", "must-revalidate, no-cache, public"],
    ] as const) {
        const result = await production.fetch(
            new Request(origin + path),
            env,
            {} as ExecutionContext,
        );
        expect(result.status, path).toBe(200);
        expect(result.headers.get("Cache-Control"), path).toBe(policy);
    }
});
