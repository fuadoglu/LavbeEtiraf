import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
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
let env: Parameters<typeof production.fetch>[1];
beforeAll(async () => {
    site = await lab();
    const seal = randomBytes(32).toString("hex");
    const host = new URL(origin).hostname;
    await site.db
        .prepare(readFileSync("scripts/workspace-identity.sql", "utf8"))
        .run();
    await site.db
        .prepare("INSERT INTO workspace_identity VALUES(?,?,1)")
        .bind(host, seal)
        .run();
    env = {
        PRODUCTION_MODE: "public-v1",
        PRODUCTION_HOST: host,
        DB: site.db,
        ASSETS: {} as Fetcher,
        APP_KEY: key(),
        MFA_KEY: key(),
        OPERATOR_EMAIL: operator,
        DATABASE_SEAL: seal,
    };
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
        for (const page of [
            "legal/operator",
            "legal/privacy",
            "legal/data_request",
            "contact",
        ]) {
            const result = await app.request(
                origin + "/" + l.segment + "/" + page,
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
    for (const PRIVACY_EMAIL of [
        "unsafe@domain.invalid?bcc=bad",
        "a?bcc=x@domain.invalid",
        "a#x@domain.invalid",
        "a..b@domain.invalid",
        "ab@-domain.invalid",
        "ab@domain..invalid",
    ]) {
        const invalid = { ...env, PRIVACY_EMAIL };
        authorizeProduction(invalid, origin);
        for (const path of ["/az/legal/privacy", "/az/contact"]) {
            const text = await (
                await app.request(origin + path, {}, invalid)
            ).text();
            expect(text.includes(operator) || text.includes("mailto:")).toBe(
                false,
            );
        }
    }
});

test("production HTML opts out of intermediary transforms without changing the cache policy of technical files", async () => {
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

test("language navigations render localized, private errors and retain normal redirects", async () => {
    const csrf = randomBytes(32).toString("base64url");
    const post = (
        locale: string,
        submitted = csrf,
        accept = "*/*",
        mode: typeof env.PRODUCTION_MODE = "public-v1",
    ) =>
        production.fetch(
            new Request(origin + "/az/language", {
                method: "POST",
                headers: {
                    Accept: accept,
                    "Sec-Fetch-Dest": "document",
                    Origin: origin,
                    "CF-Connecting-IP": "192.0.2.5",
                    Cookie: "__Host-lavbe-csrf=" + csrf,
                },
                body: new URLSearchParams({
                    _token: submitted,
                    locale,
                    return_to: "/az/write",
                }),
            }),
            { ...env, PRODUCTION_MODE: mode },
            {} as ExecutionContext,
        );
    // Node exposes this primitive on node:crypto, workerd on SubtleCrypto.
    const subtle = crypto.subtle;
    const original = Object.getOwnPropertyDescriptor(subtle, "timingSafeEqual");
    Object.defineProperty(subtle, "timingSafeEqual", {
        configurable: true,
        value: timingSafeEqual,
    });
    try {
        for (const [status, result] of [
            [503, await post("de", csrf, "text/html", "readonly-v1")],
            [403, await post("de", "expired")],
            [422, await post("invalid")],
        ] as const) {
            expect(result.status).toBe(status);
            expect(result.headers.get("Content-Type")).toMatch(
                /^text\/html; charset=utf-8$/i,
            );
            expect(result.headers.get("Cache-Control")).toBe(
                "private, no-store, no-transform",
            );
            expect(result.headers.get("X-Robots-Tag")).toContain("noindex");
            expect(result.headers.get("X-Content-Type-Options")).toBe(
                "nosniff",
            );
            expect(result.headers.has("Content-Disposition")).toBe(false);
            expect(result.headers.has("Set-Cookie")).toBe(false);
            expect(result.headers.has("Location")).toBe(false);
            if (status === 503)
                expect(result.headers.get("Retry-After")).toBe("60");
            const html = await result.text();
            const doc = parseHTML(html).document;
            expect(doc.documentElement.getAttribute("lang")).toBe("az");
            expect(
                doc.querySelector("main h1")?.textContent?.trim(),
            ).toBeTruthy();
            expect(
                doc.querySelector('main a[href="/az"]')?.textContent?.trim(),
            ).toBeTruthy();
            expect(html.includes(csrf)).toBe(false);
        }
        const redirect = await post("de");
        expect(redirect.status).toBe(303);
        expect(redirect.headers.get("Location")).toBe("/de/write");
        expect(redirect.headers.get("Set-Cookie")).toContain(
            "lavbe_locale=de;",
        );
        for (const { segment } of catalog.languages) {
            const next = await post(segment);
            expect(next.status, segment).toBe(303);
            expect(next.headers.get("Location")).toBe("/" + segment + "/write");
        }
    } finally {
        if (original)
            Object.defineProperty(subtle, "timingSafeEqual", original);
        else Reflect.deleteProperty(subtle, "timingSafeEqual");
    }
});
test("failed assets, probes, HEAD and non-navigation requests keep their empty bodies", async () => {
    for (const [path, method, accept] of [
        ["/icons/lavbe-feather.svg", "GET", "text/html"],
        ["/ready", "GET", "text/html"],
        ["/az", "HEAD", "text/html"],
        ["/az/language", "POST", "application/json"],
    ] as const) {
        const result = await production.fetch(
            new Request(origin + path, { method, headers: { Accept: accept } }),
            { ...env, DATABASE_SEAL: "" },
            {} as ExecutionContext,
        );
        expect(result.status).toBe(503);
        expect(result.body).toBeNull();
        expect(result.headers.has("Content-Type")).toBe(false);
    }
});
