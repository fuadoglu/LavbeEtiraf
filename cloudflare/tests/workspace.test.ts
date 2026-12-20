import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { afterAll, beforeAll, expect, test } from "vitest";
import { assets } from "./static";
import { hash, migrateLab } from "./lab";

const name = "workspace-unit.demo.workers.dev";
const origin = "https://" + name;
const code = randomBytes(32).toString("base64url");
const seal = randomBytes(32).toString("hex");
const cookie = "__Host-lavbe-workspace=" + code;
let mf: Miniflare;
let db: D1Database;
let outbound = 0;
const get = (path: string, identity = cookie) =>
    mf.dispatchFetch(origin + path, {
        redirect: "manual",
        headers: { cookie: identity },
    });
const profile = JSON.parse(readFileSync("wrangler.workspace.jsonc", "utf8"));
beforeAll(async () => {
    execFileSync(
        "node_modules/.bin/wrangler",
        [
            "deploy",
            "--dry-run",
            "--config",
            "wrangler.workspace.jsonc",
            "--minify",
            "--outdir",
            ".generated/workspace",
        ],
        {
            stdio: "pipe",
            env: {
                PATH: process.env.PATH,
                HOME: process.env.HOME,
                WRANGLER_SEND_METRICS: "false",
                CI: "true",
            },
        },
    );
    mf = new Miniflare(
        convertV4MiniflareOptions({
            modules: true,
            scriptPath: ".generated/workspace/workspace.js",
            compatibilityDate: profile.compatibility_date,
            compatibilityFlags: profile.compatibility_flags,
            serviceBindings: { ASSETS: assets },
            d1Databases: ["DB"],
            bindings: {
                WORKSPACE_MODE: "private-v1",
                WORKSPACE_HOST: name,
                ACCESS_HASH: hash(code),
                DATABASE_SEAL: seal,
                APP_KEY: "base64:" + randomBytes(32).toString("base64"),
                MFA_KEY: "base64:" + randomBytes(32).toString("base64"),
                OPERATOR_EMAIL: "operator@example.invalid",
                // A comparison test environment must not leak into the protected runtime.
                INDEX_HEADER_MODE: "compare",
                LAB: "synthetic",
                CLOCK: "2000-01-01 00:00:00",
                TEST_TAGS: "both",
                AUTOMATION_LAB: "synthetic",
            },
            outboundService: () => {
                outbound++;
                return new Response(null, { status: 403 });
            },
        }),
    );
    db = await mf.getD1Database("DB");
    await migrateLab(db);
    await db
        .prepare(readFileSync("scripts/workspace-identity.sql", "utf8"))
        .run();
    await db
        .prepare("INSERT INTO workspace_identity VALUES(?,?,1)")
        .bind(name, seal)
        .run();
}, 90000);
afterAll(async () => {
    await mf?.dispose();
    expect(outbound).toBe(0);
});
test("private build has no publish route, secrets, real DB, provider or active timers", () => {
    expect(profile.workers_dev || profile.preview_urls).toBe(false);
    expect(profile.triggers.crons).toEqual([]);
    expect(profile.assets.run_worker_first).toBe(true);
    expect(profile.d1_databases[0].database_id).toBe("local-only");
    for (const key of ["vars", "routes", "route", "queues", "services"])
        expect(profile).not.toHaveProperty(key);
});
test("admission is required before accessing assets, dynamic pages and admin", async () => {
    for (const path of [
        "/az",
        "/ready",
        "/icons/lavbe-logo.svg",
        "/az/moderation/login",
        "/az/write",
        "/zz/manifest.webmanifest",
        "/az/manifest.webmanifest?private=1",
        "/sitemap.xml",
    ]) {
        const r = await get(path, "");
        expect(r.status).toBe(403);
        expect(r.headers.get("X-Robots-Tag")).toContain("noindex");
        expect(r.headers.get("Cache-Control")).toContain("no-store");
    }
    expect((await get("/az", cookie + "; " + cookie)).status).toBe(403);
    expect(
        (
            await mf.dispatchFetch("https://other.demo.workers.dev/az", {
                headers: { cookie },
            })
        ).status,
    ).toBe(403);
    expect((await get("/robots.txt", "")).status).toBe(200);
    const gate = await get("/az/moderation/login", "");
    expect(await gate.text()).toContain('name="admin" value="1"');
    expect(await (await get("/az", "")).text()).not.toContain('name="admin"');
    const login = async (value: string) =>
        mf.dispatchFetch(origin + "/enter", {
            method: "POST",
            redirect: "manual",
            headers: {
                "Content-Type": "application/x-www-form-urlencoded",
                "CF-Connecting-IP": "192.0.2.8",
            },
            body: "code=" + value + "&admin=1",
        });
    expect((await login("bad")).status).toBe(403);
    const opened = await login(code);
    expect(opened.status).toBe(303);
    expect(opened.headers.get("Location")).toBe("/az/moderation/login");
    expect(opened.headers.get("Set-Cookie")?.includes("HttpOnly")).toBe(true);
    expect((await opened.text()).includes(code)).toBe(false);
});
test("empty dynamic workspace uses server sessions and enforces database, CSRF, staff and crawler boundaries", async () => {
    const a = await get("/az/write"),
        b = await get("/az/write");
    expect(a.status).toBe(200);
    expect(await a.text()).toContain('rel="manifest"');
    const manifest = await get("/az/manifest.webmanifest");
    expect(manifest.status).toBe(200);
    expect(manifest.headers.get("Cache-Control")).toContain("no-store");
    expect(a.headers.get("Set-Cookie")?.includes("__Host-lavbe-csrf")).toBe(
        true,
    );
    expect(a.headers.get("Set-Cookie") !== b.headers.get("Set-Cookie")).toBe(
        true,
    );
    expect(a.headers.get("X-Robots-Tag")).toContain("noindex");
    const denied = await mf.dispatchFetch(origin + "/az/write", {
        method: "POST",
        headers: { cookie, Origin: origin, "CF-Connecting-IP": "192.0.2.8" },
    });
    expect(denied.status).toBe(403);
    expect((await get("/az/moderation")).status).toBe(302);
    expect((await get("/az/moderation/login")).status).toBe(200);
    expect((await get("/az/my/transfer")).status).toBe(404);
    expect((await get("/_ui/admin-preview")).status).toBe(404);
    expect((await get("/ads.txt")).status).toBe(403);
    expect(await db.prepare("SELECT COUNT(*) n FROM stories").first("n")).toBe(
        0,
    );
    await db.prepare("UPDATE workspace_identity SET active=0").run();
    try {
        expect((await get("/az")).status).toBe(503);
    } finally {
        await db.prepare("UPDATE workspace_identity SET active=1").run();
    }
});
test("a credentialless web app manifest only exposes the public catalog and listed brand assets", async () => {
    const response = await get("/az/manifest.webmanifest", "");
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain(
        "application/manifest+json",
    );
    expect(response.headers.has("Set-Cookie")).toBe(false);
    expect(response.headers.get("X-Robots-Tag")).toContain("noindex");
    const data = (await response.json()) as {
        lang: string;
        icons: { src: string }[];
    };
    expect(data.lang).toBe("az");
    expect(data.icons).toHaveLength(3);
    for (const { src } of data.icons) {
        const url = new URL(src);
        expect(url.origin).toBe(origin);
        const icon = await get(url.pathname, "");
        expect(icon.status).toBe(200);
        expect(icon.headers.get("Content-Type")).toContain("image/");
        expect(icon.headers.has("Set-Cookie")).toBe(false);
    }
});
test("clock publishes only internal calendar work and health, never synthetic provider jobs", async () => {
    const worker = await mf.getWorker();
    const time = Date.now();
    await worker.scheduled({
        scheduledTime: new Date(time),
        cron: "* * * * *",
    });
    await worker.scheduled({
        scheduledTime: new Date(time - 60000),
        cron: "* * * * *",
    });
    expect(await db.prepare("SELECT tick FROM job_clock").first("tick")).toBe(
        Math.floor(time / 60000) * 60,
    );
    expect((await get("/scheduler-health")).status).toBe(204);
    expect(
        await db.prepare("SELECT count(*) AS n FROM job_queue").first("n"),
    ).toBe(0);
});
