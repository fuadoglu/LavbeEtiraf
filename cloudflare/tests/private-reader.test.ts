import { afterAll, beforeAll, expect, test } from "vitest";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { languages } from "../src/data";
import readerWindow from "../src/reader-window";
import { assets } from "./static";
import { migrateLab } from "./lab";

const config = (name: string) =>
    JSON.parse(readFileSync("wrangler." + name + ".jsonc", "utf8"));
const profile = config("private-reader");
const local = "http://127.0.0.1:8796";
let mf: Miniflare;
let db: D1Database;
let external = 0;
const get = (path: string) => mf.dispatchFetch(local + path);
beforeAll(async () => {
    execFileSync("npm", ["run", "build:private"], {
        stdio: "pipe",
        env: {
            PATH: process.env.PATH,
            HOME: process.env.HOME,
            WRANGLER_SEND_METRICS: "false",
            CI: "true",
        },
    });
    const options = {
        modules: true as const,
        compatibilityDate: profile.compatibility_date,
        outboundService: () => {
            external++;
            return new Response(null, { status: 403 });
        },
    };
    mf = new Miniflare(
        convertV4MiniflareOptions({
            workers: [
                {
                    ...options,
                    name: "window",
                    scriptPath: ".generated/window/reader-window.js",
                    serviceBindings: { READER: profile.name, ASSETS: assets },
                },
                {
                    ...options,
                    name: profile.name,
                    scriptPath: ".generated/reader/private-reader.js",
                    bindings: profile.vars,
                    compatibilityFlags: profile.compatibility_flags,
                    d1Databases: ["REHEARSAL_DB"],
                },
            ],
        }),
    );
    db = await mf.getD1Database("REHEARSAL_DB", profile.name);
    await migrateLab(db);
    expect((await get("/en")).status).toBe(403);
    const sql = readFileSync(".generated/private-reader.sql", "utf8")
        .trim()
        .split("\n");
    for (let i = 0; i < sql.length; i += 30)
        await db.batch(sql.slice(i, i + 30).map((line) => db.prepare(line)));
}, 90000);
afterAll(async () => {
    await mf?.dispose();
});

test("private profiles have no edge routes, preview URL, automatic dispatch or production database", () => {
    for (const p of [profile, config("reader-window")]) {
        expect(p.workers_dev).toBe(false);
        expect(p.preview_urls).toBe(false);
        expect(p.triggers.crons).toEqual([]);
        for (const k of ["route", "routes", "queues", "env"])
            expect(p).not.toHaveProperty(k);
    }
    expect(profile).not.toHaveProperty("assets");
    expect(profile.d1_databases).toEqual([
        {
            binding: "REHEARSAL_DB",
            database_name: "lavbe-private-reader-fixtures",
            database_id: "local-only",
            migrations_dir: "migrations",
        },
    ]);
    expect(config("reader-window").services).toEqual([
        { binding: "READER", service: profile.name },
    ]);
});
test("the local window rejects unexpected data before any binding is invoked", async () => {
    const calls: unknown[][] = [];
    const env = {
        READER: {
            async read(...args: unknown[]) {
                calls.push(args);
                return new Response(null);
            },
        },
        ASSETS: {
            async fetch() {
                throw new Error("unexpected asset lookup");
            },
        },
    } as unknown as Parameters<typeof readerWindow.fetch>[1];
    const fixture = "/confession/00000000-0000-4000-8000-000000000001";
    for (const url of [
        "https://outside.invalid/en",
        "ftp://localhost/en",
        "http://user@localhost/en",
        ...[
            "/en#fragment",
            "/en#",
            "/en?",
            "/en/my",
            "/az/write",
            "/en/moderation",
            "/en/unknown",
            "/xx",
            "/pt-BR",
            "/sw.js",
            "/build/assets/script-12345678.js",
            "/favicon.ico?ref=other",
            "/en?sort=weekly&ref=other",
            "/en?page=2&page=2",
            "/en?sort=popular&page=2",
            "/en?sort=new",
            "/en?ref=other",
            "/en/topics/unknown",
            "/en/topics/family/breakup",
            "/en/topics/family%2Fmother",
            "/az" + fixture,
            "/en" + fixture + "?sort=weekly",
            "/en/confession/00000000-0000-4000-8000-999999999999",
        ].map((path) => local + path),
    ]) {
        // Some HTTP runtimes strip fragments and credentials when constructing a Request.
        const request = {
            url,
            method: "GET",
            headers: new Headers(),
        } as Request;
        expect((await readerWindow.fetch(request, env)).status, url).toBe(403);
    }
    expect(calls).toEqual([]);
    const path = "/az?page=2";
    await readerWindow.fetch(
        new Request(local + path, {
            headers: {
                cookie: "session=ignored",
                "x-forwarded-host": "outside.invalid",
            },
        }),
        env,
    );
    expect(calls).toEqual([[local, path]]);
});

test("public HTTP, cookies, cross-site origins, write routes, assets with scripts and redirects cannot open the service", async () => {
    const worker = await mf.getWorker(profile.name);
    for (const url of [local + "/az", "https://outside.invalid/en"]) {
        const res = await worker.fetch(url);
        expect(res.status).toBe(403);
        expect(res.headers.get("X-Robots-Tag")).toContain("noindex");
    }
    for (const path of [
        "/en/my",
        "/az/write",
        "/de/moderation",
        "/en?ref=bad",
        "/az?sort=new",
        "//outside.invalid/az",
        "/sw.js",
        "/az/confession/not-a-fixture",
        "/sitemap.xml",
        "/en?mode=compare",
        "/xx",
    ])
        expect((await get(path)).status, path).toBe(403);
    expect((await mf.dispatchFetch("https://example.invalid/az")).status).toBe(
        403,
    );
    expect(
        (await mf.dispatchFetch(local + "/az", { method: "POST" })).status,
    ).toBe(403);
    expect(
        (
            await mf.dispatchFetch(local + "/az", {
                headers: { Origin: "https://outside.invalid" },
            })
        ).status,
    ).toBe(403);
});
test("all locale feeds and synthetic detail pages render privately from the isolated fixture", async () => {
    for (const [i, l] of languages.entries()) {
        const base = "/" + l.segment;
        const id =
            "00000000-0000-4000-8000-" + String(i * 13 + 1).padStart(12, "0");
        for (const path of [base, base + "/confession/" + id]) {
            const res = await mf.dispatchFetch(local + path, {
                headers: {
                    cookie: "session=ignored",
                    "x-forwarded-host": "outside.invalid",
                },
            });
            expect(res.status, path).toBe(200);
            expect(res.headers.get("cache-control")).toMatch(/no-store/);
            expect(res.headers.get("x-robots-tag")).toContain("noindex");
            expect(res.headers.has("set-cookie")).toBe(false);
            expect(res.headers.has("location")).toBe(false);
            const text = await res.text();
            expect(text).toContain('lang="' + l.code + '"');
            expect(text).not.toContain("outside.invalid");
            if (path === base)
                expect(text).toContain(
                    'href="' + local + base + "/confession/",
                );
            expect(text).not.toContain('href="http://localhost/');
            expect(text).toContain("Fixture");
        }
    }
    expect(external).toBe(0);
}, 60000);
test("categories, paging and local styles stay inside the reader", async () => {
    for (const path of [
        "/az/topics/family",
        "/az/topics/family/mother",
        "/az?page=2",
        "/en?sort=weekly",
        "/de?sort=popular",
    ]) {
        const res = await get(path);
        expect(res.status, path).toBe(200);
        expect(res.headers.has("Set-Cookie")).toBe(false);
    }
    const page = await (await get("/az")).text();
    const css = page.match(/href="(\/build\/assets\/[^"]+\.css)"/)?.[1];
    expect(css).toBeTruthy();
    const style = await get(css!);
    expect(style.status).toBe(200);
    expect(style.headers.get("cache-control")).toContain("no-store");
    expect(external).toBe(0);
});
test("a database without the complete synthetic fixture fails closed", async () => {
    await db.prepare("DELETE FROM stories WHERE id=1").run();
    expect((await get("/az")).status).toBe(403);
});
