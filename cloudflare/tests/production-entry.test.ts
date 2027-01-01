import { runInNewContext } from "node:vm";
import { execFileSync } from "node:child_process";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { parseHTML } from "linkedom";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { afterAll, beforeAll, expect, test } from "vitest";
import catalog from "../.generated/catalog.json";
import { assets } from "./static";
import { migrateLab, insert, values } from "./lab";
import { codeFor } from "./staff-fixture";

// dispatchFetch targets the in-process Worker. Every external connection
// is denied and counted, including any unexpected provider call.
const origin = "https://lavbe.com";
const host = new URL(origin).hostname;
const key = () => "base64:" + randomBytes(32).toString("base64");
const token = randomBytes(16).toString("hex");
const googleFile = "google" + randomBytes(8).toString("hex") + ".html";
const seal = randomBytes(32).toString("hex");
const operator = randomUUID() + "@operator.invalid";
const appKey = key();
const id = randomUUID();
const path = "/az/confession/" + id;
let outbound = 0;
let mf: Miniflare;
let db: D1Database;
async function sandbox(
    readonly = false,
    advanced = false,
    approvals: Record<string, string> = {},
) {
    const session = new Miniflare(
        convertV4MiniflareOptions({
            modules: true,
            scriptPath: ".generated/production-entry/production.js",
            compatibilityDate: "2026-05-01",
            compatibilityFlags: ["nodejs_als"],
            serviceBindings: { ASSETS: assets },
            d1Databases: ["DB"],
            bindings: {
                PRODUCTION_MODE: readonly ? "readonly-v1" : "public-v1",
                ...(advanced
                    ? {
                          APPROVED_DELIVERY_COUNTS: "v1",
                          APPROVED_GA4_ADVANCED: "v1",
                      }
                    : {}),
                ...approvals,
                PRODUCTION_HOST: host,
                GOOGLE_SITE_FILE: googleFile,
                DATABASE_SEAL: seal,
                APP_KEY: appKey,
                MFA_KEY: key(),
                OPERATOR_EMAIL: operator,
                OPERATOR_NAME: "Synthetic",
                PRIVACY_EMAIL: "privacy@example.invalid",
                OPERATOR_NOTICES: Object.fromEntries(
                    catalog.languages.map((l) => [
                        l.code,
                        "Fixture notice " + l.code,
                    ]),
                ),
                INDEXNOW_KEY: readonly ? catalog.discovery.sampleKey : token,
                ADS_TXT_PUBLISHER: readonly
                    ? "pub-0000000000000000"
                    : "pub-1234567890123456",
                // These values must not reach the internal app.
                LAB: "synthetic",
                WORKSPACE: true,
                INDEX_HEADER_MODE: "compare",
                TEST_TAGS: "both",
                TEST_TRAFFIC: "aggregate",
                AUTOMATION_LAB: "synthetic",
                TEST_RETENTION: { rejected: 1, resolved: 1, deleted: 1 },
                CLOCK: "2000-01-01 00:00:00",
                DISCOVERY_SAMPLE: "both",
            },
            outboundService: () => {
                outbound++;
                return new Response(null, { status: 403 });
            },
        }),
    );
    try {
        const storage = await session.getD1Database("DB");
        await migrateLab(storage);
        await storage
            .prepare(readFileSync("scripts/workspace-identity.sql", "utf8"))
            .run();
        await storage
            .prepare("INSERT INTO workspace_identity VALUES(?,?,1)")
            .bind(host, seal)
            .run();
        await storage
            .prepare(insert)
            .bind(
                ...values({
                    public_id: id,
                    locale: "az",
                    category_key: "family",
                    subtopic: "mother",
                    status: "public",
                    published_at: "2020-01-01 00:00:00",
                    title: "Synthetic public example",
                    body: "Synthetic visible body",
                    author_alias: "Lavbe #10203040",
                }),
            )
            .run();
        return { session, storage };
    } catch (error) {
        await session.dispose();
        throw error;
    }
}
beforeAll(async () => {
    execFileSync(
        "node_modules/.bin/wrangler",
        [
            "deploy",
            "src/production.ts",
            "--dry-run",
            "--minify",
            "--outdir",
            ".generated/production-entry",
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
    const site = await sandbox();
    mf = site.session;
    db = site.storage;
}, 90000);
afterAll(async () => {
    await mf?.dispose();
    expect(outbound).toBe(0);
});
const visit = (url: string, method = "GET") =>
    mf.dispatchFetch(url, { method, redirect: "manual" });
const get = (p: string) => visit(origin + p);
function client(worker = mf, initial: Record<string, string> = {}) {
    const jar: Record<string, string> = { ...initial };
    return async (
        p: string,
        data?: Record<string, string>,
        source = origin,
    ) => {
        const r = await worker.dispatchFetch(origin + p, {
            method: data ? "POST" : "GET",
            redirect: "manual",
            headers: {
                Origin: source,
                "CF-Connecting-IP": "192.0.2.42",
                Cookie: Object.entries(jar)
                    .map(([k, v]) => k + "=" + v)
                    .join("; "),
                ...(data
                    ? { "Content-Type": "application/x-www-form-urlencoded" }
                    : {}),
            },
            body: data
                ? new URLSearchParams({
                      _token: jar["__Host-lavbe-csrf"] ?? "",
                      ...data,
                  }).toString()
                : undefined,
        });
        for (const header of r.headers.getSetCookie()) {
            const [name, value] = header.split(";")[0]!.split("=");
            if (value) jar[name!] = value;
            else delete jar[name!];
        }
        expect(r.headers.get("Cache-Control")).toContain("no-store");
        if (data || p !== "/az")
            expect(r.headers.get("X-Robots-Tag")).toContain("noindex");
        return r;
    };
}
test("canonical HTTPS redirects only safe methods and rejects unrelated origins", async () => {
    for (const url of [
        "https://www.lavbe.com",
        "http://www.lavbe.com",
        "http://lavbe.com",
    ]) {
        const r = await visit(url + "/az?page=2");
        expect(r.status).toBe(308);
        expect(r.headers.get("Location")).toBe(origin + "/az?page=2");
        expect((await visit(url + "/az/write", "POST")).status).toBe(403);
    }
    for (const url of [
        "https://test.demo.workers.dev",
        "https://lavbe.com.invalid",
        "https://lavbe.com:4444",
        "http://localhost",
    ])
        expect((await visit(url + "/az")).status).toBe(403);
    for (const p of [
        "/_ui/admin-preview",
        "/enter",
        "/storage/hidden",
        "/en/my/transfer",
        "/az/moderation/setup",
        "/az/my/transfer/select",
        "/az/moderation/%73etup",
        "//invalid",
    ])
        expect((await get(p)).status).toBe(404);
    expect((await visit(origin + "/az/write", "PUT")).status).toBe(405);
});
test("Google verification is confined to the exact public HTTPS file", async () => {
    const url = origin + "/" + googleFile;
    const res = await visit(url);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    expect(res.headers.get("X-Robots-Tag")).toContain("noindex");
    expect(res.headers.has("Set-Cookie")).toBe(false);
    expect(await res.text()).toBe("google-site-verification: " + googleFile);
    const head = await visit(url, "HEAD");
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
    expect((await visit(url, "POST")).status).toBe(405);
    for (const other of [
        url + "?other",
        url.replace("https:", "http:"),
        url.replace("://", "://www."),
        origin + "/google" + token.slice(0, 16) + ".html",
    ]) {
        const denied = await visit(other);
        expect(denied.status).toBe(404);
        expect(denied.headers.has("Location")).toBe(false);
    }
});

test("the selected D1 must be the only admitted database identity", async () => {
    expect((await get("/ready")).status).toBe(200);
    try {
        await db
            .prepare(
                "INSERT INTO workspace_identity VALUES('private.invalid','test',1)",
            )
            .run();
        expect((await get("/az")).status).toBe(503);
        await db.prepare("UPDATE workspace_identity SET active=0").run();
        const down = await get("/sitemap.xml");
        expect(down.status).toBe(503);
        expect(down.headers.get("Retry-After")).toBe("60");
        await db
            .prepare(
                "UPDATE workspace_identity SET active=1,seal='wrong' WHERE host=?",
            )
            .bind(host)
            .run();
        expect((await get("/az/moderation/login")).status).toBe(503);
    } finally {
        await db
            .prepare(
                "UPDATE workspace_identity SET active=1,seal=? WHERE host=?",
            )
            .bind(seal, host)
            .run();
    }
});
test("public editions, static files and discovery are live while private views stay private", async () => {
    for (const p of [
        "/az",
        path,
        "/sitemap.xml",
        "/sitemap-az-1.xml",
        "/robots.txt",
        "/az/manifest.webmanifest",
        "/icons/lavbe-feather.svg",
    ]) {
        const r = await get(p);
        expect(r.status, p).toBe(200);
        expect(r.headers.get("X-Robots-Tag") ?? "").not.toContain("noindex");
        expect(r.headers.get("X-Content-Type-Options")).toBe("nosniff");
        const body = await r.text();
        if ([path, "/sitemap-az-1.xml"].includes(p))
            expect(body.includes(origin + path)).toBe(true);
        if (p === path) {
            expect(body.includes("Synthetic visible body")).toBe(true);
            expect(r.headers.get("Content-Security-Policy")).toContain(
                "frame-ancestors 'none'",
            );
            expect(r.headers.get("Cache-Control")).toContain("no-store");
        }
        if (p === "/robots.txt")
            expect(body).toBe(
                catalog.discovery.robots.replace("{origin}", origin),
            );
    }
    expect(await (await get("/" + token + ".txt")).text()).toBe(token);
    expect((await get("/" + catalog.discovery.sampleKey + ".txt")).status).toBe(
        404,
    );
    expect(await (await get("/ads.txt")).text()).toBe(
        "google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0\n",
    );
    const guest = client();
    for (const p of [
        "/az/my",
        "/az/write",
        "/az/search",
        "/az/supported",
        "/az/moderation/login",
        "/az/moderation",
        "/az/legal/privacy",
        "/ready",
    ])
        expect([200, 302]).toContain((await guest(p)).status);
});
test("guest submissions require same-origin CSRF and remain unpublished", async () => {
    const request = client();
    const page = await request("/az/write");
    const form = parseHTML(await page.text()).document;
    const fields = {
        idempotency_key: form
            .querySelector('input[name="idempotency_key"]')!
            .getAttribute("value")!,
        title: "Synthetic private example",
        body: "Synthetic private snowflake",
        content_locale: "az",
        category_key: "family",
        subtopic_key: "mother",
        reviews_open: "1",
        age_confirmed: "1",
    };
    expect(
        (await request("/az/write", fields, "https://other.invalid")).status,
    ).toBe(403);
    expect((await request("/az/write", { ...fields, _token: "" })).status).toBe(
        403,
    );
    expect((await request("/az/write", fields)).status).toBe(201);
    const pending = await db
        .prepare(
            "SELECT public_id FROM stories WHERE status='unpublished' AND approved=0",
        )
        .first<string>("public_id");
    expect(!!pending).toBe(true);
    expect((await get("/az/confession/" + pending)).status).toBe(404);
    expect(
        (await (await get("/sitemap-az-1.xml")).text()).includes(pending!),
    ).toBe(false);
});
test("the admin requires password and MFA and can reach the panel under the production wrapper", async () => {
    const pass = randomBytes(32).toString("base64url");
    const verifier =
        "workspace-v1$" +
        createHmac("sha256", appKey)
            .update("workspace-password:v1:1:" + pass)
            .digest("hex");
    await db
        .prepare(
            "INSERT INTO staff_users(id,name,email,password_hash,verified_at,activated_at) VALUES('1','Synthetic staff','owner@example.invalid',?,unixepoch(),unixepoch())",
        )
        .bind(verifier)
        .run();
    await db
        .prepare(
            "INSERT INTO staff_grants(user_id,role,locale,reason) VALUES('1','admin','*','Test')",
        )
        .run();
    const request = client(),
        root = "/az/moderation";
    expect((await request(root)).headers.get("location")).toBe(root + "/login");
    await request(root + "/login");
    const login = await request(root + "/login", {
        email: operator,
        password: pass,
    });
    expect(login.headers.get("location")).toBe(root + "/mfa/enroll");
    expect((await request(root)).headers.get("location")).toBe(
        root + "/mfa/enroll",
    );
    const enrollment = await request(root + "/mfa/enroll");
    const seed = parseHTML(await enrollment.text()).document.querySelector(
        ".moderation-setup-manual code",
    )?.textContent;
    if (!seed) throw Error("Missing disposable MFA enrollment");
    expect(
        (await request(root + "/mfa/confirm", { code: codeFor(seed) })).status,
    ).toBe(200);
    for (const route of [
        "",
        "/profile",
        "/write",
        "/bulk-write",
        "/settings",
        "/calendar",
        "/reports",
        "/participation",
        "/appeals",
        "/audit",
        "/automation",
        "/growth",
        "/grants",
    ]) {
        const page = await request(root + route);
        expect(page.status, route).toBe(200);
        const body = await page.text();
        expect(
            body.includes(operator) ||
                body.includes(appKey) ||
                body.includes(pass),
        ).toBe(false);
    }
    await request(root + "/logout", {});
    expect((await request(root)).headers.get("location")).toBe(root + "/login");
    const back = client();
    await back(root + "/login");
    const again = await back(root + "/login", {
        email: operator,
        password: pass,
    });
    expect(again.headers.get("location")).toBe(root + "/mfa/challenge");
    expect((await back(root)).headers.get("location")).toBe(
        root + "/mfa/challenge",
    );
    const challenge = await back(root + "/mfa/verify", {
        code: codeFor(seed, 1),
    });
    expect(challenge.headers.get("location")).toBe(root);
    expect((await back(root)).status).toBe(200);
    await back(root + "/logout", {});
});
test("only production maintenance and the monotonic heartbeat run on cron", async () => {
    const worker = await mf.getWorker(),
        time = Date.now();
    for (const t of [time, time - 60000])
        await worker.scheduled({
            scheduledTime: new Date(t),
            cron: "* * * * *",
        });
    expect(await db.prepare("SELECT tick FROM job_clock").first("tick")).toBe(
        Math.floor(time / 60000) * 60,
    );
    expect((await get("/scheduler-health")).status).toBe(204);
    expect(
        await db.prepare("SELECT count(*) n FROM job_queue").first("n"),
    ).toBe(0);
});
for (const readonly of [false, true]) {
    test(`OPS-07: check public read dependencies before traffic (readonly=${readonly})`, async () => {
        const { session, storage } = await sandbox(readonly);
        const check = async (status: number) => {
            const response = await session.dispatchFetch(origin + "/ready");
            expect(response.status).toBe(status);
            expect(response.headers.get("Cache-Control")).toContain("no-store");
            expect(await response.json()).toEqual({
                status: status === 200 ? "ready" : "unavailable",
            });
        };
        try {
            await check(200);
            for (const [remove, restore] of [
                [
                    "ALTER TABLE stories RENAME COLUMN author_display_name TO missing_author",
                    "ALTER TABLE stories RENAME COLUMN missing_author TO author_display_name",
                ],
                [
                    "ALTER TABLE reader_continuations RENAME TO missing_continuations",
                    "ALTER TABLE missing_continuations RENAME TO reader_continuations",
                ],
            ] as const) {
                await storage.prepare(remove).run();
                await check(503);
                await storage.prepare(restore).run();
                await check(200);
                for (const path of [
                    "/az",
                    "/sitemap.xml",
                    "/az/confession/" + id,
                ]) {
                    const response = await session.dispatchFetch(origin + path);
                    expect(response.status, path).toBe(200);
                    expect((await response.text()).length).toBeGreaterThan(0);
                }
            }
        } finally {
            await session.dispose();
        }
    });
}

test("OPS-07: readiness includes the delivery schema even when only retention runs", async () => {
    const { session, storage } = await sandbox();
    const ready = () => session.dispatchFetch(origin + "/ready");
    try {
        await storage
            .prepare("ALTER TABLE delivery_daily RENAME TO prior_delivery")
            .run();
        expect((await ready()).status).toBe(503);
        await storage
            .prepare("ALTER TABLE prior_delivery RENAME TO delivery_daily")
            .run();
        await storage
            .prepare(
                "ALTER TABLE delivery_daily RENAME COLUMN subtopic TO missing_count",
            )
            .run();
        const bad = await ready();
        expect(bad.status).toBe(503);
        expect(await bad.json()).toEqual({ status: "unavailable" });
        await storage
            .prepare(
                "ALTER TABLE delivery_daily RENAME COLUMN missing_count TO subtopic",
            )
            .run();
        expect((await ready()).status).toBe(200);
        await storage
            .prepare(
                "INSERT INTO delivery_daily(day,locale,home) VALUES('2026-01-01','en',1)",
            )
            .run();
        const at = Date.parse("2026-04-01T00:01:00Z");
        await (
            await session.getWorker()
        ).scheduled({ scheduledTime: new Date(at), cron: "* * * * *" });
        expect(
            await storage
                .prepare("SELECT count(*) n FROM delivery_daily")
                .first("n"),
        ).toBe(0);
        expect(
            await storage.prepare("SELECT tick FROM job_clock").first("tick"),
        ).toBe(at / 1000);
    } finally {
        await session.dispose();
    }
});
test("cutover read-only mode suppresses write requests, state cookies, scheduling and synthetic files", async () => {
    const { session, storage } = await sandbox(true);
    try {
        const a = await session.dispatchFetch(origin + path, {
            headers: {
                Cookie:
                    catalog.languages[0]!.consent.cookies.reads + "=accepted",
            },
        });
        expect(a.status).toBe(200);
        expect(a.headers.has("Set-Cookie")).toBe(false);
        for (const file of [
            "/ads.txt",
            "/" + catalog.discovery.sampleKey + ".txt",
            "/" + googleFile,
        ])
            expect((await session.dispatchFetch(origin + file)).status).toBe(
                404,
            );
        expect(
            (
                await session.dispatchFetch(origin + "/az/write", {
                    method: "POST",
                })
            ).status,
        ).toBe(503);
        await (
            await session.getWorker()
        ).scheduled({ scheduledTime: new Date(), cron: "* * * * *" });
        expect(
            await storage
                .prepare("SELECT count(*) n FROM job_clock")
                .first("n"),
        ).toBe(0);
        expect(
            await storage
                .prepare("SELECT count(*) n FROM reader_uniques")
                .first("n"),
        ).toBe(0);
    } finally {
        await session.dispose();
    }
});

test.each(["disabled", "enabled", "read-only"])(
    "ADV-11/CF-12: daily counter retention with collection %s",
    async (mode) => {
        const readonly = mode === "read-only";
        const { session, storage } = await sandbox(
            readonly,
            false,
            mode === "disabled"
                ? {}
                : {
                      APPROVED_LOCAL_COUNTS: "v1",
                      APPROVED_DELIVERY_COUNTS: "v1",
                  },
        );
        try {
            // Ages at 00:01 UTC on April 1 are 91, 90, 89 and 0 days.
            const rows = [
                ["2025-12-31", 1],
                ["2026-01-01", 2],
                ["2026-01-02", 3],
                ["2026-04-01", 4],
            ] as const;
            await storage.batch(
                rows.flatMap(([day, n]) => [
                    storage
                        .prepare(
                            "INSERT INTO reader_daily(day,locale,surface,responses) VALUES(?,'az','home',?)",
                        )
                        .bind(day, n),
                    storage
                        .prepare(
                            "INSERT INTO delivery_daily(day,locale,home) VALUES(?,'az',?)",
                        )
                        .bind(day, n),
                ]),
            );
            const worker = await session.getWorker();
            const expected = readonly ? rows : rows.slice(2);
            for (let pass = 0; pass < 2; pass++) {
                await worker.scheduled({
                    scheduledTime: new Date("2026-04-01T00:01:00Z"),
                    cron: "* * * * *",
                });
                expect(
                    await storage
                        .prepare(
                            "SELECT day,responses FROM reader_daily ORDER BY day",
                        )
                        .raw(),
                ).toEqual(expected);
                expect(
                    await storage
                        .prepare(
                            "SELECT day,home FROM delivery_daily ORDER BY day",
                        )
                        .raw(),
                ).toEqual(expected);
            }
        } finally {
            await session.dispose();
        }
    },
);

test("retention at 03:17 UTC applies 30/90/30 days, respects holds and skips unresolved cases", async () => {
    const { session, storage } = await sandbox();
    try {
        const tick = Date.UTC(2026, 10, 4, 3, 17);
        function daysAgo(days: number) {
            return new Date(tick - 86400000 * days)
                .toISOString()
                .slice(0, 19)
                .replace("T", " ");
        }
        const clock = await session.getWorker();
        async function scheduled(time: number) {
            await clock.scheduled({
                scheduledTime: new Date(time),
                cron: "* * * * *",
            });
        }
        const count = (sql: string) => storage.prepare(sql).first<number>("n");
        await storage
            .prepare(
                "INSERT INTO staff_users(id,name,email,verified_at,activated_at) VALUES('1','Synthetic staff','owner@example.invalid',unixepoch(),unixepoch())",
            )
            .run();
        for (const [story, age] of [
            [11, 30],
            [12, 29],
            [13, 31],
            [14, 90],
            [15, 89],
            [16, 100],
        ] as const) {
            const stamp = daysAgo(age);
            await storage
                .prepare(
                    "INSERT INTO stories(id,public_id,locale,category_key,status,deleted_at,title,body,folded_title,folded_body,content_hash) VALUES(?,?,'az','family','deleted',?,'','','','','test')",
                )
                .bind(story, randomUUID(), stamp)
                .run();
            await storage
                .prepare(
                    "INSERT INTO reader_comments(id,story,public_id,author_alias,status,body) VALUES(?,?,?,'fixture','hidden','private')",
                )
                .bind(story, story, randomUUID())
                .run();
            if (story >= 14) {
                await storage
                    .prepare(
                        "INSERT INTO reader_report_submissions(target_type,target_id,story,channel,reporter_hash,idempotency_hash,payload_fingerprint,reason_code,encrypted_details,created_at) VALUES('confession',?,?,'community',?,?,?,'safety',X'01',?)",
                    )
                    .bind(
                        story,
                        story,
                        randomUUID(),
                        randomUUID(),
                        randomUUID(),
                        stamp,
                    )
                    .run();
                if (story !== 16)
                    await storage
                        .prepare(
                            "UPDATE reader_report_groups SET status='resolved',resolved_at=? WHERE story=?",
                        )
                        .bind(stamp, story)
                        .run();
            }
            if (story === 13)
                await storage
                    .prepare(
                        "INSERT INTO retention_hold(story,held) VALUES(13,1)",
                    )
                    .run();
        }
        for (const [story, age] of [
            [21, 30],
            [22, 29],
            [23, 31],
        ] as const) {
            const stamp = daysAgo(age);
            await storage
                .prepare(
                    "INSERT INTO stories(id,public_id,locale,category_key,status,title,body,folded_title,folded_body,content_hash) VALUES(?,?,'az','family','unpublished','','','','','test')",
                )
                .bind(story, randomUUID())
                .run();
            await storage
                .prepare(
                    "INSERT INTO write_revisions(story,revision,title,body,reviews_open,status,submitted_at,age_confirmed_at,submission_key_hash,payload_fingerprint) VALUES(?,1,'fixture','private',0,'rejected',?,?,?,?)",
                )
                .bind(story, stamp, stamp, randomUUID(), randomUUID())
                .run();
            await storage
                .prepare(
                    "INSERT INTO staff_story_commands(command,fingerprint,nonce,actor,story,revision,source_locale,destination_locale,expected,decision,reason,previous_state,result_state,created_at) VALUES(?,?,?,'1',?,1,'az','az',1,'reject','fixture','pending','rejected',?)",
                )
                .bind(randomUUID(), randomUUID(), randomUUID(), story, stamp)
                .run();
            if (story === 23)
                await storage
                    .prepare(
                        "INSERT INTO retention_hold(story,held) VALUES(23,1)",
                    )
                    .run();
        }
        await scheduled(tick - 60000);
        expect(
            await count("SELECT COUNT(*) n FROM reader_comments WHERE body=''"),
        ).toBe(0);
        await scheduled(tick);
        await scheduled(tick);
        expect(
            await count("SELECT COUNT(*) n FROM reader_comments WHERE body=''"),
        ).toBe(3);
        expect(
            await count(
                "SELECT COUNT(*) n FROM reader_comments WHERE body='private' AND story IN (12,13,16)",
            ),
        ).toBe(3);
        expect(
            await count(
                "SELECT COUNT(*) n FROM reader_report_submissions WHERE typeof(encrypted_details)='text' AND encrypted_details LIKE 'expired:v1:%'",
            ),
        ).toBe(1);
        expect(
            await count(
                "SELECT COUNT(*) n FROM reader_report_submissions WHERE story=14 AND typeof(encrypted_details)='text' AND encrypted_details LIKE 'expired:v1:%'",
            ),
        ).toBe(1);
        expect(
            await count(
                "SELECT COUNT(*) n FROM write_revisions WHERE body='…' AND story=21",
            ),
        ).toBe(1);
        expect(
            await count(
                "SELECT COUNT(*) n FROM write_revisions WHERE body='private' AND story IN (22,23)",
            ),
        ).toBe(2);
    } finally {
        await session.dispose();
    }
});

const analyticsCookie =
    catalog.languages[0]!.consent.cookies.analytics + "=accepted";
const measurement = "G-EXAMPLE1";
const analyticsPublisher = "pub-9988776655443322";
async function analyticsFixture(readonly = false, advanced = false) {
    const site = await sandbox(readonly, advanced);
    await site.storage.batch([
        site.storage.prepare(
            "INSERT INTO staff_users(id,name,email,verified_at,activated_at) VALUES('42','Synthetic','settings@example.invalid',unixepoch(),unixepoch())",
        ),
        site.storage
            .prepare(
                "INSERT INTO staff_settings(id,lock_version,updated_by,ga4_enabled,ga4_measurement_id,ads_enabled,ads_txt_enabled,adsense_client_id) VALUES(1,7,'42',1,?,0,1,?)",
            )
            .bind(measurement, "ca-" + analyticsPublisher),
    ]);
    const read = (p: string, headers: Record<string, string> = {}) =>
        site.session.dispatchFetch(origin + p, {
            redirect: "manual",
            headers: { Cookie: analyticsCookie, ...headers },
        });
    return { ...site, read };
}
test("measurement alias only admits an isolated, cookieless HTTPS frame", async () => {
    const url = "https://www.lavbe.com/az/external-consent/frame";
    const headers = {
        "Sec-Fetch-Site": "same-site",
        "Sec-Fetch-Dest": "iframe",
    };
    const res = await mf.dispatchFetch(url, { headers, redirect: "manual" });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Security-Policy")).toContain(
        "frame-ancestors " + origin + ";",
    );
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    expect(res.headers.has("Set-Cookie")).toBe(false);
    expect(await res.text()).toContain(
        'data-frame-origin="https://www.lavbe.com"',
    );
    for (const extra of [
        { DNT: "1" },
        { "Sec-GPC": "1" },
        { "Sec-Fetch-Site": "cross-site" },
        { "Sec-Fetch-Dest": "document" },
        { Cookie: analyticsCookie },
    ] as Record<string, string>[]) {
        const result = await mf.dispatchFetch(url, {
            headers: { ...headers, ...extra },
            redirect: "manual",
        });
        expect(result.status).toBe(404);
    }
    for (const other of [url + "?x", url.replace("https:", "http:")]) {
        const result = await mf.dispatchFetch(other, {
            headers,
            redirect: "manual",
        });
        expect(result.status).toBe(404);
    }
});

test("ad verification follows staff settings independently of delivery, and read-only suppresses analytics", async () => {
    const { session, storage, read } = await analyticsFixture(true);
    try {
        expect(await (await read("/ads.txt")).text()).toBe(
            "google.com, " +
                analyticsPublisher +
                ", DIRECT, f08c47fec0942fa0\n",
        );
        await storage
            .prepare("UPDATE staff_settings SET ads_txt_enabled=0")
            .run();
        expect((await read("/ads.txt")).status).toBe(404);
        await storage
            .prepare(
                "UPDATE staff_settings SET ads_txt_enabled=1,adsense_client_id='bad'",
            )
            .run();
        expect((await read("/ads.txt")).status).toBe(404);
        expect(await (await read("/az/external-consent/check")).json()).toEqual(
            { analytics: false, ads: false },
        );
        expect((await (await read("/az")).text()).includes(measurement)).toBe(
            false,
        );
    } finally {
        await session.dispose();
    }
});
test("ADV-11: with delivery disabled, only an approved voluntary count can be enabled", async () => {
    for (const local of [false, true]) {
        const { session, storage } = await sandbox(
            false,
            false,
            local ? { APPROVED_LOCAL_COUNTS: "v1" } : {},
        );
        try {
            const request = client(session);
            const settings = await request("/az/legal/cookies");
            const doc = parseHTML(await settings.text()).document;
            expect(
                doc.querySelector('[data-external-consent="delivery"]'),
            ).toBeNull();
            expect(
                !!doc.querySelector('[data-external-consent="traffic"]'),
            ).toBe(local);
            const choose = (purpose: string, choice: string) =>
                request("/az/external-consent", { purpose, choice });
            expect((await choose("delivery", "accept")).status).toBe(404);
            expect((await choose("traffic", "accept")).status).toBe(
                local ? 303 : 404,
            );
            await request("/az");
            expect((await choose("traffic", "decline")).status).toBe(303);
            await request("/az");
            expect(
                await storage
                    .prepare(
                        "SELECT coalesce(sum(responses),0) n FROM reader_daily",
                    )
                    .first("n"),
            ).toBe(local ? 1 : 0);
            expect(
                await storage
                    .prepare("SELECT count(*) n FROM delivery_daily")
                    .first("n"),
            ).toBe(0);
        } finally {
            await session.dispose();
        }
    }
});
test("ADV-11: a visitor can opt out of delivery alone and reverse it without opting into other services", async () => {
    const { session, storage } = await sandbox(false, false, {
        APPROVED_DELIVERY_COUNTS: "v1",
    });
    const settings = "/az/legal/cookies";
    const request = client(session);
    const choice = async (value: string) => {
        const res = await request("/az/external-consent", {
            purpose: "delivery",
            choice: value,
        });
        expect(res.status).toBe(303);
        const saved = res.headers.getSetCookie();
        expect(saved).toHaveLength(1);
        expect(saved[0]).toMatch(/^__Host-lavbe-delivery=(accepted|declined);/);
        expect(saved[0]).toMatch(/HttpOnly/);
        expect(saved[0]).toMatch(/Secure/);
    };
    const total = async () => {
        await request("/az");
        return storage
            .prepare("SELECT sum(home) n FROM delivery_daily")
            .first("n");
    };
    try {
        const form = async () =>
            parseHTML(
                await (await request(settings)).text(),
            ).document.querySelector('[data-external-consent="delivery"]')!;
        const first = await form();
        expect(first.querySelectorAll("button")).toHaveLength(2);
        expect(first.querySelector('[aria-pressed="true"]')).toBeNull();
        expect(await total()).toBe(1);
        await choice("decline");
        expect(
            (await form())
                .querySelector('[value="decline"]')
                ?.getAttribute("aria-pressed"),
        ).toBe("true");
        expect(await total()).toBe(1);
        await choice("accept");
        expect(
            (await form())
                .querySelector('[value="accept"]')
                ?.getAttribute("aria-pressed"),
        ).toBe("true");
        expect(await total()).toBe(2);
        await request("/az/reader-consent", {
            choice: "decline_all",
            return_to: settings,
        });
        expect(await total()).toBe(2);
        await choice("accept");
        expect(await total()).toBe(3);
        const doc = parseHTML(await (await request(settings)).text()).document;
        for (const key of ["analytics", "ads", "traffic", "suggestions"])
            expect(
                doc
                    .querySelector('[data-external-consent="' + key + '"]')
                    ?.getAttribute("data-declined"),
            ).toBe("1");
        expect(
            await storage
                .prepare("SELECT count(*) n FROM reader_daily")
                .first("n"),
        ).toBe(0);
    } finally {
        await session.dispose();
    }
});
test("ADV-11: a legacy traffic refusal survives voluntary opt-in, and overrides remain independent", async () => {
    const { session, storage } = await sandbox(false, false, {
        APPROVED_LOCAL_COUNTS: "v1",
        APPROVED_DELIVERY_COUNTS: "v1",
    });
    const request = client(session, {
        [catalog.languages[0]!.consent.cookies.traffic]: "declined",
    });
    try {
        const count = async () => {
            await request("/az");
            return storage
                .prepare(
                    "SELECT (SELECT coalesce(sum(home),0) FROM delivery_daily) AS delivery, (SELECT coalesce(sum(responses),0) FROM reader_daily) AS voluntary",
                )
                .first();
        };
        expect(await count()).toEqual({ delivery: 0, voluntary: 0 });
        for (const [purpose, choice, delivery, voluntary] of [
            ["traffic", "accept", 0, 1],
            ["delivery", "accept", 1, 2],
            ["traffic", "decline", 2, 2],
            ["delivery", "decline", 2, 2],
        ] as const) {
            expect(
                (await request("/az/external-consent", { purpose, choice }))
                    .status,
            ).toBe(303);
            expect(await count()).toEqual({ delivery, voluntary });
        }
    } finally {
        await session.dispose();
    }
});
test("ADV-11/09: each regional approval uses Worker metadata alone and never grants ads", async () => {
    const { session, storage } = await sandbox(false, false, {
        APPROVED_DELIVERY_COUNTS: "v1:JP",
        APPROVED_GA4_ADVANCED: "v1:TR,GB",
        APPROVED_GOOGLE_ADS: "certified-v1:GB",
    });
    try {
        await storage
            .prepare(
                "INSERT INTO staff_users(id,name,email,verified_at,activated_at) VALUES('42','Synthetic','settings@example.invalid',unixepoch(),unixepoch())",
            )
            .run();
        await storage
            .prepare(
                "INSERT INTO staff_settings(id,lock_version,updated_by,ga4_enabled,ga4_measurement_id) VALUES(1,7,'42',1,?)",
            )
            .bind(measurement)
            .run();
        const regions = ["TR", "GB", "JP", "T1", "DE"] as const;
        const read = (
            p: string,
            country: (typeof regions)[number],
            Cookie = "",
        ) =>
            session.dispatchFetch(origin + p, {
                cf: { country },
                headers: {
                    Cookie,
                    "CF-IPCountry": "GB",
                    "Accept-Language": "tr",
                },
            });
        const check = "/az/external-consent/check?version=7";
        for (const country of regions) {
            const advanced = ["TR", "GB"].includes(country);
            const initial = await read(check, country);
            expect(await initial.json()).toEqual({
                analytics: false,
                ads: false,
                ...(advanced ? { cookieless: true } : {}),
            });
            const page = parseHTML(
                await (await read("/az", country)).text(),
            ).document;
            expect(!!page.querySelector("script[data-mode=limited]")).toBe(
                advanced,
            );
            const doc = parseHTML(
                await (await read("/az/legal/cookies", country)).text(),
            ).document;
            expect(
                !!doc.querySelector('[data-external-consent="delivery"]'),
            ).toBe(country === "JP");
        }
        expect(await (await read(check, "DE", analyticsCookie)).json()).toEqual(
            { analytics: true, ads: false },
        );
        expect(
            await storage
                .prepare("SELECT sum(home) AS n FROM delivery_daily")
                .first("n"),
        ).toBe(1);
    } finally {
        await session.dispose();
    }
});
test("ADV-11: enabled production counts independent successful responses and respects privacy across all languages", async () => {
    const { read, session, storage } = await analyticsFixture(false, true);
    try {
        const check = "/az/external-consent/check?version=7";
        const first = { Cookie: "" };
        const decision = async (headers: Record<string, string>) =>
            (await read(check, headers)).json();
        expect(await decision(first)).toEqual({
            analytics: false,
            cookieless: true,
            ads: false,
        });
        expect(await decision({ Cookie: analyticsCookie })).toEqual({
            analytics: true,
            ads: false,
        });
        for (const h of [
            { Cookie: analyticsCookie.replace("accepted", "declined") },
            { Cookie: analyticsCookie.replace("accepted", "invalid") },
            { Cookie: "__Host-lavbe-staff-trust=1" },
            { Cookie: "", DNT: "1" },
            { Cookie: "", "Sec-GPC": "1" },
        ] as Record<string, string>[]) {
            expect(await decision(h)).toEqual({ analytics: false, ads: false });
        }
        for (const l of catalog.languages) {
            const res = await read("/" + l.segment, first);
            expect(res.status).toBe(200);
            const doc = parseHTML(await res.text()).document;
            expect(
                doc.querySelector("script[data-mode=limited]")?.dataset.surface,
            ).toBe("home");
            expect(
                doc.querySelector("[data-cookie-notice]")?.textContent,
            ).toContain(l.telemetry.advanced);
            const legal = parseHTML(
                await (
                    await read("/" + l.segment + "/legal/cookies", first)
                ).text(),
            ).document;
            expect(legal.body.textContent).toContain(l.telemetry.delivery_note);
            const delivery = legal.querySelector(
                '[data-external-consent="delivery"]',
            )!;
            expect(
                delivery.querySelector('[value="accept"]')?.textContent,
            ).toBe(l.telemetry.delivery_enable);
            expect(
                delivery.querySelector('[value="decline"]')?.textContent,
            ).toBe(l.telemetry.delivery_disable);
            expect(delivery.querySelector('[aria-pressed="true"]')).toBeNull();
            expect(
                legal.querySelector('[data-external-consent="analytics"]')
                    ?.textContent,
            ).toContain(l.telemetry.advanced);
            expect(legal.body.textContent).toContain(l.telemetry.advanced_note);
            expect(
                legal.querySelector('[data-external-consent="delivery"]')
                    ?.textContent,
            ).toContain(l.telemetry.delivery_default);
            expect(
                doc.querySelector("[data-cookie-notice]")?.textContent,
            ).toContain(l.telemetry.delivery_short);
        }
        const total = () =>
            storage
                .prepare(
                    "SELECT sum(home+topic+subtopic+story) AS n FROM delivery_daily",
                )
                .first<number>("n");
        expect(await total()).toBe(17);
        for (const h of [
            { "Sec-GPC": "1" },
            { DNT: "1" },
            { "User-Agent": "Googlebot" },
            { Purpose: "prefetch" },
            { Cookie: "__Host-lavbe-staff=1" },
            { Cookie: "__Host-lavbe-delivery=invalid" },
            {
                Cookie:
                    catalog.languages[0]!.consent.cookies.traffic + "=declined",
            },
        ] as Record<string, string>[])
            await read("/az", { ...first, ...h });
        for (const p of [
            "/az/write",
            "/az/search",
            "/az?utm_source=private",
            "/az/unknown",
        ])
            expect(await (await read(p, first)).text()).not.toContain(
                measurement,
            );
        expect(await total()).toBe(17);
        for (const p of [path, "/az/topics/family", "/az/topics/family/mother"])
            await read(p, first);
        expect(await total()).toBe(20);
        expect(
            await storage
                .prepare("SELECT count(*) AS n FROM reader_daily")
                .first("n"),
        ).toBe(0);
        await storage
            .prepare(
                "UPDATE delivery_daily SET home=home+9980 WHERE locale='az'",
            )
            .run();
        await read("/az", first);
        expect(await total()).toBe(10000);
        await storage
            .prepare(
                "INSERT INTO delivery_daily(day,locale,home) VALUES('2026-01-01','en',1),('2026-01-02','en',2)",
            )
            .run();
        await (
            await session.getWorker()
        ).scheduled({
            scheduledTime: new Date("2026-04-01T00:01:00Z"),
            cron: "* * * * *",
        });
        expect(
            await storage
                .prepare(
                    "SELECT sum(home) AS n FROM delivery_daily WHERE day LIKE '2026-01-%'",
                )
                .first("n"),
        ).toBe(2);
        await storage.prepare("UPDATE staff_settings SET ga4_enabled=0").run();
        expect(await decision(first)).toEqual({ analytics: false, ads: false });
        expect(await (await read(path, first)).text()).not.toContain(
            measurement,
        );
    } finally {
        await session.dispose();
    }
}, 90000);

test("GA4 requires consent, eligible anonymous pages, and a matching active setting", async () => {
    const { session, storage, read } = await analyticsFixture();
    try {
        const check = "/az/external-consent/check?version=7";
        expect(await (await read(check)).json()).toEqual({
            analytics: true,
            ads: false,
        });
        expect(await (await read(check.replace("=7", "=8"))).json()).toEqual({
            analytics: false,
            ads: false,
        });
        async function noTag(p: string, options: Record<string, string> = {}) {
            const result = await read(p, options);
            expect(result.headers.has("X-Lab-Analytics")).toBe(false);
            expect(
                result.headers.get("Content-Security-Policy") || "",
            ).not.toContain("google-analytics.com");
            const html = await result.text();
            expect(
                html.includes(measurement) ||
                    html.includes("googletagmanager.com"),
                p,
            ).toBe(false);
        }
        for (const headers of [
            { Cookie: "" },
            { Cookie: analyticsCookie.replace("accepted", "declined") },
            { Cookie: analyticsCookie + "; __Host-lavbe-staff=present" },
            { Purpose: "prefetch" },
            { "Sec-Purpose": "prerender" },
            { "User-Agent": "Googlebot" },
            { DNT: "1" },
            { "Sec-GPC": "1" },
        ] as Record<string, string>[])
            await noTag("/az", headers);
        for (const p of [
            "/az/search",
            "/az/write",
            "/az/my",
            "/az/moderation/login",
            "/az/supported",
            "/az/legal/cookies",
            "/az?utm_source=google",
            "/az?gclid=1",
            "/az?fbclid=2",
            path + "?comments_page=1",
        ])
            await noTag(p);
        await noTag(path, {
            Cookie: analyticsCookie + "; __Host-lavbe-staff-trust=1",
        });
        const open = await read(path);
        expect((await open.text()).includes('data-surface="confession"')).toBe(
            true,
        );
        const frame = await read("/az/external-consent/frame", {
            "Sec-Fetch-Dest": "iframe",
            "Sec-Fetch-Site": "same-origin",
        });
        expect(frame.status).toBe(200);
        const policy = frame.headers.get("Content-Security-Policy");
        expect(policy).toContain("sandbox allow-scripts;");
        expect(policy).not.toContain("allow-same-origin");
        const isolated = parseHTML(await frame.text()).document.querySelector(
            "script",
        )!;
        expect((await read("/az/external-consent/frame")).status).toBe(404);
        await storage.prepare("UPDATE stories SET reviews_open=0").run();
        await noTag(path + "?comments_page=1");
        for (const [route, surface, masked] of [
            ["/az?sort=popular", "home", "/az/"],
            ["/az/topics/family", "topic", "/az/topics"],
            ["/az/topics/family/mother", "subtopic", "/az/subtopic"],
            [path, "confession", "/az/confession"],
        ] as const) {
            const res = await read(route);
            expect(res.status).toBe(200);
            expect(res.headers.has("X-Lab-Analytics")).toBe(false);
            const doc = parseHTML(await res.text()).document;
            const script = doc.querySelector("script[data-surface]")!;
            expect(script?.getAttribute("data-surface")).toBe(surface);
            expect(script?.getAttribute("data-id")).toBe(measurement);
            expect(res.headers.get("Content-Security-Policy")).toContain(
                "'nonce-" + script.getAttribute("nonce") + "'",
            );
            const source = script.textContent!;
            expect(
                source.includes(id) ||
                    source.includes("Synthetic visible body") ||
                    source.includes("Synthetic public example"),
            ).toBe(false);
            // The JS runs in a detached harness. The fake loader never connects to a provider.
            const appended: Record<string, string>[] = [];
            const handlers = new Map<
                string,
                (event: Record<string, unknown>) => void
            >();
            const listen = (
                event: string,
                fn: (arg: Record<string, unknown>) => void,
            ) => handlers.set(event, fn);
            let now = 0,
                focused = true;
            let tick: () => void;
            const browser = {
                addEventListener: listen,
                setInterval(callback: () => void) {
                    tick = callback;
                    return 1;
                },
                dataLayer: [] as unknown[][],
            };
            let accepted = false;
            const document = {
                hasFocus: () => focused,
                visibilityState: "visible",
                currentScript: {
                    dataset: script.dataset,
                    nonce: script.getAttribute("nonce"),
                },
                head: {
                    appendChild: (node: Record<string, string>) =>
                        appended.push(node),
                },
                createElement: () => ({ remove() {} }),
                addEventListener: listen,
            };
            const childConsole = {
                dataLayer: [] as unknown[][],
                addEventListener: listen,
                removeEventListener() {},
            };
            const parent = {};
            runInNewContext(isolated.textContent!, {
                window: childConsole,
                parent,
                document: {
                    currentScript: {
                        dataset: isolated.dataset,
                        nonce: "frame",
                    },
                    head: document.head,
                    createElement: document.createElement,
                },
            });
            const receive = handlers.get("message")!;
            const channel = {
                onmessage: undefined as undefined | ((e: unknown) => void),
            };
            class Pipe {
                port2 = channel;
                port1 = {
                    postMessage: (data: unknown) =>
                        channel.onmessage?.({ data }),
                    close() {},
                };
            }
            Object.assign(document, {
                body: {
                    appendChild(node: {
                        src: string;
                        onload?: (event: Event) => void;
                    }) {
                        expect(node.src).toBe("/az/external-consent/frame");
                        node.onload?.({} as Event);
                    },
                },
                createElement: () => ({
                    setAttribute(k: string, v: string) {
                        expect([k, v].join(":")).toMatch(
                            /^(sandbox:allow-scripts|aria-hidden:true)$/,
                        );
                    },
                    contentWindow: {
                        postMessage(
                            data: string,
                            _target: string,
                            ports: unknown[],
                        ) {
                            receive({ data, source: parent, origin, ports });
                        },
                    },
                    remove() {},
                }),
            });
            const refresh = () =>
                new Promise((resolve) => setTimeout(resolve, 0));
            document.visibilityState = "hidden";
            const tracked: string[] = [];
            runInNewContext(source, {
                window: browser,
                document,
                performance: { now: () => now },
                navigator: { onLine: true },
                clearTimeout,
                clearInterval,
                setTimeout: () => 0,
                location: { hash: "", search: "" },
                MessageChannel: Pipe,
                fetch: async (url: string) => {
                    tracked.push(url);
                    return {
                        ok: accepted,
                        json: async () => ({ analytics: accepted }),
                    };
                },
            });
            await refresh();
            expect(tracked).toEqual([]);
            document.visibilityState = "visible";
            handlers.get("visibilitychange")!({});
            await refresh();
            expect(appended).toHaveLength(0);
            accepted = true;
            handlers.get("online")!({});
            await refresh();
            expect(tracked).toEqual([check, check]);
            expect(appended).toHaveLength(1);
            expect(appended[0]?.src).toBe(
                "https://www.googletagmanager.com/gtag/js?id=" + measurement,
            );
            expect(appended[0]?.referrerPolicy).toBe("no-referrer");
            const consent = childConsole.dataLayer.filter(
                (entry) => entry[0] === "consent",
            );
            expect(consent).toHaveLength(1);
            expect(consent[0]?.[1]).toBe("default");
            expect(consent[0]?.[2]).toEqual({
                analytics_storage: "denied",
                ad_storage: "denied",
                ad_user_data: "denied",
                ad_personalization: "denied",
            });
            const events = childConsole.dataLayer.filter(
                (entry) => entry[0] === "event",
            );
            expect(events).toHaveLength(1);
            expect(events[0]?.[1]).toBe("page_view");
            expect(events[0]?.[2]).toEqual({
                content_locale: "az",
                page_type: surface,
                page_location: origin + masked,
                page_title: catalog.site,
                page_referrer: "",
            });
            const reads = () =>
                childConsole.dataLayer.filter(
                    (entry) =>
                        entry[0] === "event" && entry[1] === "active_read_15s",
                );
            if (surface === "confession") {
                const key = (isTrusted = true) =>
                    handlers.get("keydown")!({ isTrusted });
                const advance = (ms: number) => {
                    now += ms;
                    tick();
                };
                key(false);
                for (let i = 0; i < 16; i++) advance(1000);
                key();
                advance(30000);
                key();
                advance(-1000);
                key();
                focused = false;
                advance(500);
                focused = true;
                for (let i = 0; i < 16; i++) advance(1000);
                key();
                handlers.get("blur")!({});
                advance(1000);
                key();
                handlers.get("offline")!({});
                advance(1000);
                handlers.get("online")!({});
                await refresh();
                advance(1000);

                // One gesture suffices even when callbacks alternate between
                // slightly more and slightly less than one second.
                key();
                for (let i = 0; i < 7; i++) {
                    advance(1010);
                    advance(990);
                }
                advance(999);
                expect(reads()).toHaveLength(0);
                advance(1);
                expect(reads()).toHaveLength(1);
                key();
                advance(1000);
                expect(reads()).toHaveLength(1);
            } else {
                expect(handlers.has("keydown")).toBe(false);
            }
            handlers.get("storage")!({
                key: "lavbe-consent-revoked",
                newValue: "analytics",
            });
            handlers.get("online")!({});
            await refresh();
            expect(browser.dataLayer).toHaveLength(0);
            expect(
                childConsole.dataLayer.filter((x) => x[0] === "event"),
            ).toHaveLength(surface === "confession" ? 2 : 1);
            expect(appended).toHaveLength(1);
        }
        await storage
            .prepare(
                "INSERT INTO reader_comments(story,public_id,author_alias,status,approved,body,published_at) SELECT id,?,'Test','public',1,'Sample response','2020-01-01 00:01:00' FROM stories",
            )
            .bind(randomUUID())
            .run();
        expect(
            (await (await read(path)).text()).includes(
                'data-surface="confession"',
            ),
        ).toBe(true);
        await storage.prepare("UPDATE staff_settings SET ga4_enabled=0").run();
        await noTag("/az");
        expect(await (await read(check)).json()).toEqual({
            analytics: false,
            ads: false,
        });
        await storage
            .prepare(
                "UPDATE staff_settings SET ga4_enabled=1,ga4_measurement_id='invalid'",
            )
            .run();
        await noTag("/az");
    } finally {
        await session.dispose();
    }
});

test("both origins collapse only verified public slash routes in one hop with standards-mode HTML", async () => {
    for (const l of catalog.languages) {
        const p = "/" + l.segment;
        for (const root of [origin, "https://www.lavbe.com"]) {
            for (const method of ["GET", "HEAD"]) {
                const response = await visit(
                    root + p + "/?page=1&sort=new",
                    method,
                );
                expect(response.status).toBe(308);
                expect(response.headers.get("location")).toBe(origin + p);
                expect(response.headers.has("Set-Cookie")).toBe(false);
                expect(await response.text()).toBe("");
            }
        }
        const text = await (await get(p)).text();
        expect(text).toMatch(/^<!doctype html><html/i);
        expect(text.match(/<!doctype/gi)).toHaveLength(1);
        const doc = parseHTML(text).document;
        expect(doc.querySelector("[data-language-empty]")?.textContent).toBe(
            "",
        );
        expect(
            doc
                .querySelector("[data-language-empty]")
                ?.getAttribute("data-empty-message"),
        ).toBe(l.noLanguage);
        expect(doc.title).toContain(l.telemetry.title);
    }
    for (const p of ["/az/topics/family", "/az/topics/family/mother", path]) {
        const r = await visit("http://www.lavbe.com" + p + "/?utm_source=test");
        expect(r.status).toBe(308);
        expect(r.headers.get("Location")).toBe(origin + p + "?utm_source=test");
    }
    for (const p of [
        "/az/unknown/",
        "/az/topics/not-real/",
        "/az/?page=80",
        "/az/?page=0",
        "/az/?token=private",
        "/az/moderation/",
        "/az/confession/" + randomUUID() + "/",
        "/xx/",
    ]) {
        const r = await get(p);
        expect(r.status).toBe(404);
        expect(r.headers.has("Location")).toBe(false);
    }
    for (const p of [
        path,
        "/az/moderation/login",
        "/az/write",
        "/az/legal/cookies",
    ]) {
        const b = await (await get(p)).text();
        expect(b).toMatch(/^<!doctype html><html/i);
    }
    expect(await (await visit(origin + "/az", "HEAD")).text()).toBe("");
    for (const p of [
        "/sitemap.xml",
        "/az/manifest.webmanifest",
        "/robots.txt",
    ]) {
        expect((await (await get(p)).text()).toLowerCase()).not.toContain(
            "<!doctype",
        );
    }
}, 90000);

test("GA-01: production markup for 17 locales and four surfaces, with and without discussion", async () => {
    const { session, read, storage } = await analyticsFixture();
    try {
        for (const l of catalog.languages) {
            const root = "/" + l.segment;
            const story = randomUUID();
            await storage
                .prepare(insert)
                .bind(
                    ...values({
                        public_id: story,
                        locale: l.code,
                        category_key: "family",
                        subtopic: "mother",
                        status: "public",
                        published_at: "2020-01-02 00:00:00",
                        title: "Synthetic browser example",
                        body: "Synthetic testing only",
                        author_alias: "Lavbe #" + story.slice(0, 8),
                    }),
                )
                .run();
            const detail = root + "/confession/" + story;
            const check = async (url: string, kind: string) => {
                const res = await read(url);
                expect(res.status, url).toBe(200);
                const doc = parseHTML(await res.text()).document;
                const scripts = doc.querySelectorAll("script[data-surface]");
                expect(scripts.length, url).toBe(1);
                expect(scripts[0]?.getAttribute("data-surface")).toBe(kind);
                expect(scripts[0]?.getAttribute("data-code")).toBe(l.code);
                expect(res.headers.get("Cache-Control")).toContain("no-store");
            };
            await check(root, "home");
            await check(root + "/topics/family", "topic");
            await check(root + "/topics/family/mother", "subtopic");
            await check(detail, "confession");
            for (let i = 0; i < 2; i++)
                await storage
                    .prepare(
                        "INSERT INTO reader_comments(story,public_id,author_alias,status,approved,body,published_at) SELECT id,?,'Test','public',1,'Sample response','2020-01-03 00:01:00' FROM stories WHERE public_id=?",
                    )
                    .bind(randomUUID(), story)
                    .run();
            await check(detail, "confession");
            await storage
                .prepare("UPDATE stories SET reviews_open=0 WHERE public_id=?")
                .bind(story)
                .run();
            await check(detail, "confession");
        }
    } finally {
        await session.dispose();
    }
}, 90000);

test("GA-02/03/04: isolated browser traffic, real interaction, revalidation and cross-tab withdrawal", async () => {
    const { chromium } = await import("@playwright/test");
    const { session, read, storage } = await analyticsFixture();
    const advancedSite = await analyticsFixture(false, true);
    let limitedRun = false;
    let refused = false;
    const chrome =
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    const browser = await chromium.launch({
        executablePath: existsSync(chrome) ? chrome : undefined,
        args: ["--host-resolver-rules=MAP * ~NOTFOUND"],
    });
    const ctx = await browser.newContext({ serviceWorkers: "block" });
    const page = await ctx.newPage();
    const next = randomUUID();
    const events: {
        name: string;
        fields: Record<string, string>;
        hidden: boolean;
        manual: boolean;
        ignore: boolean;
    }[] = [];
    const unexpected: string[] = [];
    let granted = false,
        fail = false,
        loaders = 0;
    const collector = "https://www.google-analytics.com/g/collect";
    // No passthrough. The substitute attempts a forbidden DOM read before sending its synthetic batch.
    const fake = String.raw`
 let hidden=false;
 try{parent.document.body.innerText}catch(e){hidden=e.name==='SecurityError'}
 // A real tag reads document.cookie during initialization. In an opaque
 // frame the native getter throws, and a tag expecting storage drops the hit.
 if(document.cookie !== '') throw Error('Cookies exposed');
 document.cookie='OTHER=CANARY; path=/';
 if(document.cookie !== '') throw Error('Unexpected cookie accepted');
 document.cookie='_ga=CANARY; path=/';
 if(window.dataLayer[0][0]!=='consent'||window.dataLayer[0][1]!=='default'||Object.values(window.dataLayer[0][2]).some(v=>v!=='denied'))throw Error('Expected denied defaults first');
 if(!window.dataLayer.some(e=>e[0]==='consent' && e[2].analytics_storage==='granted') && window.credentialless){
   if(document.cookie !== '' || window.dataLayer.some(e=>e[0]==='consent'&&e[1]==='update'))throw Error('Unexpected escalation');
 } else if(window.credentialless) {
   if(window.origin !== 'https://www.lavbe.com' || document.cookie !== '_ga=CANARY') throw Error('Invalid isolated state');
   if(!window.dataLayer.some(e=>e[0]==='consent' && e[2].analytics_storage==='granted')) throw Error('Missing grant');
 } else {
   if(document.cookie !== '') throw Error('Cookie persisted');
   let isolatedStorage = false;
   try { localStorage.getItem('CANARY'); } catch(e) { isolatedStorage = e.name==='SecurityError'; }
   if(!isolatedStorage) throw Error('Storage accessible');
 }
 const queue=window.dataLayer, config=queue.find(r=>r[0]==='config')[2];
 function batch(items){
 const data=items.filter(r=>r[0]==='event').map(r=>({name:r[1],fields:r[2],hidden,manual:config.send_page_view===false,ignore:config.ignore_referrer}));
 if(data.length)fetch('https://www.google-analytics.com/g/collect',{method:'POST',body:JSON.stringify(data),mode:'no-cors'});
 }
 batch(queue);queue.push=(...items)=>batch(items);
 `;
    try {
        await ctx.route("**/*", async (route) => {
            const request = route.request(),
                url = new URL(request.url());
            const remote =
                url.origin === "https://www.lavbe.com" &&
                url.pathname.endsWith("/external-consent/frame");
            if (url.origin === origin || remote) {
                if (fail && url.pathname.endsWith("/check"))
                    return route.abort();
                const h = await request.allHeaders();
                if (url.href === origin + "/az/reader-consent") {
                    const saved = await (
                        limitedRun ? advancedSite.session : session
                    ).dispatchFetch(url.href, {
                        method: request.method(),
                        redirect: "manual",
                        headers: {
                            "CF-Connecting-IP": "192.0.2.42",
                            "Content-Type": h["content-type"] ?? "",
                            "Sec-Fetch-Site":
                                h["sec-fetch-site"] ?? "same-origin",
                            Origin: h.origin ?? origin,
                            Cookie: h.cookie ?? "",
                        },
                        body: request.postData(),
                    });
                    // Chromium follows redirects outside Playwright routing.
                    // Resolve only this verified 303 in the in-process Worker.
                    if (
                        limitedRun &&
                        !request.isNavigationRequest() &&
                        saved.status === 303
                    ) {
                        refused = saved.headers
                            .getSetCookie()
                            .some((v) =>
                                v.startsWith(
                                    analyticsCookie.replace(
                                        "accepted",
                                        "declined",
                                    ) + ";",
                                ),
                            );
                        return route.fulfill({ status: 204 });
                    }
                    if (
                        !request.isNavigationRequest() ||
                        saved.status !== 303 ||
                        saved.headers.get("location") !== path
                    ) {
                        unexpected.push("failed first-visit navigation");
                        return route.abort();
                    }
                    granted = saved.headers
                        .getSetCookie()
                        .some((v) => v.startsWith(analyticsCookie + ";"));
                    url.pathname = path;
                }
                const response = remote
                    ? await session.dispatchFetch(url.href, {
                          redirect: "manual",
                          headers: {
                              "Sec-Fetch-Site":
                                  h["sec-fetch-site"] ?? "same-site",
                              "Sec-Fetch-Dest": h["sec-fetch-dest"] ?? "iframe",
                              ...(h.cookie ? { Cookie: h.cookie } : {}),
                          },
                      })
                    : await (limitedRun ? advancedSite.read : read)(
                          url.pathname + url.search,
                          {
                              // Keep the same synthetic CSRF cookie when a second tab opens.
                              Cookie: [h.cookie, granted && analyticsCookie]
                                  .filter(Boolean)
                                  .join("; "),
                              "Sec-Fetch-Dest":
                                  h["sec-fetch-dest"] ??
                                  (url.pathname.endsWith("/frame")
                                      ? "iframe"
                                      : "document"),
                              "Sec-Fetch-Site":
                                  h["sec-fetch-site"] ?? "same-origin",
                          },
                      );
                const headers = Object.fromEntries(response.headers);
                for (const k of [
                    "content-length",
                    "content-encoding",
                    "set-cookie",
                    "transfer-encoding",
                ])
                    delete headers[k];
                const proof = response.headers
                    .getSetCookie()
                    .find((v) => v.startsWith("__Host-lavbe-csrf="));
                if (proof) headers["set-cookie"] = proof;
                return route.fulfill({
                    status: response.status,
                    headers,
                    body: Buffer.from(await response.arrayBuffer()),
                });
            }
            const payload = decodeURIComponent(
                [
                    request.url(),
                    JSON.stringify(await request.allHeaders()),
                    request.postData() || "",
                ].join(" "),
            );
            if (
                [
                    id,
                    next,
                    "Synthetic",
                    "CANARY",
                    "@example.invalid",
                    "mother",
                    "family",
                    "q=",
                    "token=",
                ].some((k) => payload.includes(k))
            )
                unexpected.push("leak");
            if (
                url.href ===
                "https://www.googletagmanager.com/gtag/js?id=" + measurement
            ) {
                loaders++;
                return route.fulfill({
                    contentType: "application/javascript",
                    body: fake,
                });
            }
            if (url.href === collector) {
                events.push(...JSON.parse(request.postData()!));
                return route.fulfill({ status: 204 });
            }
            unexpected.push("unexpected origin");
            return route.abort();
        });
        const load = (suffix: string, referer?: string) =>
            page.goto(origin + suffix, { referer, waitUntil: "networkidle" });
        limitedRun = true;
        try {
            await load(path, "https://www.google.com/");
            expect(loaders).toBe(1);
            expect(events).toMatchObject([
                {
                    name: "page_view",
                    hidden: true,
                    fields: {
                        page_referrer: "",
                        page_location: origin + "/az/confession",
                    },
                },
            ]);
            expect(events).toHaveLength(1);
            await page.locator(".confession-stats").scrollIntoViewIfNeeded();
            await page.keyboard.press("Shift");
            await page.waitForTimeout(2150);
            expect(events).toHaveLength(1);
            expect(
                (await ctx.cookies()).filter((c) => c.name.startsWith("_ga")),
            ).toEqual([]);
            const frame = page.locator("iframe[sandbox]");
            expect(await frame.count()).toBe(1);
            await page.evaluate(`Object.defineProperty(document, "visibilityState", {configurable:true,value:"hidden"});
                document.dispatchEvent(new Event("visibilitychange"))`);
            await frame.waitFor({ state: "detached", timeout: 2000 });
            await page.evaluate(
                `delete document.visibilityState; document.dispatchEvent(new Event("visibilitychange"))`,
            );
            await page.waitForTimeout(150);
            expect(await frame.count()).toBe(0);
            expect(events).toHaveLength(1);
            const receiver = await ctx.newPage();
            await receiver.goto(origin + "/az/legal/cookies");
            await receiver.evaluate(`window.signals=[]; window.bus=new BroadcastChannel("lavbe-consent-revoked");
                bus.onmessage=e=>signals.push(e.data)`);
            await page.bringToFront();
            await page.locator("[data-cookie-notice] summary").click();
            await page
                .locator("[data-cookie-notice] [value=decline_all]")
                .click();
            await receiver.waitForFunction(
                'signals.includes("analytics") && signals.includes("ads")',
                undefined,
                { timeout: 3000 },
            );
            await page
                .locator("[data-cookie-notice]")
                .waitFor({ state: "detached", timeout: 3000 });
            expect(refused).toBe(true);
            await receiver.close();
            expect(unexpected).toEqual([]);
        } finally {
            await advancedSite.session.dispose();
        }
        // Start a fresh first-visit scenario for the basic-mode fixture.
        await page.evaluate(() =>
            localStorage.removeItem("lavbe-cookie-notice-until"),
        );
        limitedRun = false;
        events.length = 0;
        loaders = 0;
        await load(path);
        const notice = page.locator("[data-cookie-notice]");
        const accept = notice.locator("[value=accept_all]");
        expect(await page.locator("#comment-body-new").inputValue()).toBe("");
        expect(await accept.isVisible()).toBe(false);
        expect(loaders).toBe(0);
        await notice.locator("details.reader-notice-options > summary").click();
        expect(await accept.isVisible()).toBe(true);
        expect(loaders).toBe(0);
        expect(events).toEqual([]);
        await Promise.all([
            page.waitForResponse(collector, { timeout: 8000 }),
            accept.click(),
        ]);
        await page.waitForLoadState("networkidle");
        expect(loaders).toBe(1);
        expect(events.filter((e) => e.name === "page_view")).toMatchObject([
            { fields: { page_location: origin + "/az/confession" } },
        ]);
        expect(await notice.count()).toBe(0);
        events.length = 0;
        loaders = 0;
        fail = true;
        await load(path);
        fail = false;
        for (const bad of [
            "?utm_source=google&gclid=CANARY",
            "?fbclid=CANARY",
            "#CANARY",
        ])
            await load(path + bad);
        expect(loaders).toBe(0);
        await load("/az", "https://www.google.com.evil.invalid/");
        expect(events.map((e) => e.fields.page_referrer)).toEqual([""]);
        await load(path, "https://www.google.com/");
        await page.evaluate(
            "document.querySelector('textarea').value='CANARY@example.invalid';history.pushState({},'',location.pathname+'#CANARY');dispatchEvent(new Event('offline'));dispatchEvent(new Event('online'));dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}))",
        );
        await page
            .locator(".confession-detail .confession-stats")
            .first()
            .scrollIntoViewIfNeeded();
        await Promise.all([
            page.waitForResponse(
                (response) =>
                    response.url() === collector &&
                    !!response
                        .request()
                        .postData()
                        ?.includes("active_read_15s"),
                { timeout: 20000 },
            ),
            page.keyboard.press("Shift"),
        ]);
        expect(events.filter((e) => e.name === "page_view")).toHaveLength(2);
        expect(events.filter((e) => e.name === "active_read_15s")).toHaveLength(
            1,
        );
        expect(
            events.filter((e) => e.name === "story_end_visible"),
        ).toHaveLength(1);
        expect(events[1]).toMatchObject({
            name: "page_view",
            ignore: false,
            fields: {
                page_location: origin + "/az/confession",
                page_title: catalog.site,
                page_referrer: "https://www.google.com/",
            },
        });
        expect(events.every((e) => e.manual && e.hidden)).toBe(true);
        const tab = await ctx.newPage();
        await tab.goto(origin + "/az/legal/cookies");
        await tab.evaluate(
            "new BroadcastChannel('lavbe-consent-revoked').postMessage('analytics')",
        );
        await page.bringToFront();
        await page
            .locator("iframe[sandbox]")
            .waitFor({ state: "detached", timeout: 3000 });
        await page.evaluate("dispatchEvent(new Event('online'))");
        await page.waitForTimeout(250);
        expect(loaders).toBe(2);
        await load(path, origin + "/az");
        expect(events.at(-1)).toMatchObject({
            name: "page_view",
            ignore: true,
            fields: { page_referrer: "" },
        });
        expect(loaders).toBe(3);
        // A consent version change must invalidate a previously active document.
        await storage
            .prepare("UPDATE staff_settings SET lock_version=lock_version+1")
            .run();
        await page.evaluate("dispatchEvent(new Event('online'))");
        await page
            .locator("iframe[sandbox]")
            .waitFor({ state: "detached", timeout: 3000 });
        expect(events.filter((e) => e.name === "page_view")).toHaveLength(3);
        await load("/az/topics/family/mother");
        expect(events.at(-1)).toMatchObject({
            name: "page_view",
            fields: {
                page_location: origin + "/az/subtopic",
                page_type: "subtopic",
            },
        });
        await load("/az/topics/family");
        expect(events.at(-1)).toMatchObject({
            name: "page_view",
            fields: {
                page_location: origin + "/az/topics",
                page_type: "topic",
            },
        });
        expect(loaders).toBe(5);
        expect(
            (await ctx.cookies()).some((c) => c.name.startsWith("_ga")),
        ).toBe(false);
        expect(events.filter((e) => e.name === "page_view")).toHaveLength(5);

        await storage
            .prepare(insert)
            .bind(
                ...values({
                    public_id: next,
                    locale: "az",
                    category_key: "friends",
                    subtopic: null,
                    status: "public",
                    published_at: "2020-01-02 00:00:00",
                    title: "Synthetic recommendation",
                    body: "Synthetic second story",
                }),
            )
            .run();
        await load(path);
        const link = page.locator("a.recommended-story-link");
        await link.evaluate((node) =>
            node.dispatchEvent(new Event("click", { bubbles: true })),
        );
        expect(events.some((e) => e.name === "next_confession")).toBe(false);
        await link.click();
        await page.waitForURL(origin + "/az/confession/" + next);
        await page.waitForLoadState("networkidle");
        const clicks = events.filter((e) => e.name === "next_confession");
        expect(clicks).toHaveLength(1);
        expect(clicks[0]?.fields).toEqual({
            content_locale: "az",
            page_type: "confession",
            page_location: origin + "/az/confession",
            page_title: catalog.site,
            page_referrer: "",
        });
        expect(unexpected).toEqual([]);
    } finally {
        await browser.close();
        await session.dispose();
    }
}, 90000);

test("SEO-01: dry-run the verified public inventory without touching mail or redirecting unmatched content", async () => {
    const legacy = (await import("../.generated/legacy.json")).default;
    for (const entry of legacy) {
        const old = new URL(entry.old_url);
        const reply = await visit(old.href);
        if (old.hostname.startsWith("mail.")) {
            expect(reply.status).toBe(403);
            expect(reply.headers.get("location")).toBeNull();
            continue;
        }
        let result = reply;
        if ([301, 308].includes(reply.status)) {
            const redirect = new URL(reply.headers.get("location")!);
            expect(redirect.origin).toBe(origin);
            expect(redirect.href).toBe(
                entry.target_url || origin + old.pathname,
            );
            result = await visit(redirect.href);
        }
        expect(String(result.status), old.pathname).toBe(entry.final_status);
        if (entry.target_url) {
            const doc = parseHTML(await result.text()).document;
            expect(
                doc
                    .querySelector('link[rel="canonical"]')
                    ?.getAttribute("href"),
            ).toBe(entry.target_url);
            expect(
                doc.documentElement.getAttribute("lang")?.toLowerCase(),
            ).toBe(entry.language.toLowerCase());
        } else expect(result.status).toBe(404);
    }
    for (const l of catalog.languages) {
        const root = "/" + l.segment;
        for (const [suffix, target] of [
            ["/fiction", ""],
            ["/fiction/family", "/topics/family"],
            ["?sort=new", ""],
            ["?page=1", ""],
            ["?category=family", "/topics/family"],
        ] as const) {
            const res = await visit(
                "http://www.lavbe.com" + root + suffix,
                "HEAD",
            );
            expect(res.status).toBe(308);
            expect(res.headers.get("location")).toBe(origin + root + target);
        }
    }
    for (const p of [
        "/az/fiction/invalid",
        "/az?category=https://outside.invalid",
        "/az?category=family&category=work",
        "/az/fiction?token=private",
    ]) {
        const r = await visit("https://www.lavbe.com" + p);
        expect(r.status).toBe(404);
        expect(r.headers.get("location")).toBeNull();
    }
    for (const p of ["/az/fiction", "/az?category=family", "/az/write"])
        expect((await visit("https://www.lavbe.com" + p, "POST")).status).toBe(
            403,
        );
}, 90000);

test("SEO-02: localized menu and consent messages stay out of snippets in Chromium", async () => {
    const { chromium } = await import("@playwright/test");
    const chrome =
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    const browser = await chromium.launch({
        executablePath: existsSync(chrome) ? chrome : undefined,
        args: ["--host-resolver-rules=MAP * ~NOTFOUND"],
    });
    try {
        const page = await browser.newPage({ serviceWorkers: "block" });
        await page.addInitScript("localStorage.clear()");
        await page.route("**/*", async (route) => {
            const url = new URL(route.request().url());
            if (url.origin !== origin) return route.abort();
            const r = await visit(url.href);
            return route.fulfill({
                status: r.status,
                headers: {
                    "content-type":
                        r.headers.get("content-type") || "text/plain",
                },
                body: Buffer.from(await r.arrayBuffer()),
            });
        });
        for (const l of catalog.languages) {
            const u = origin + "/" + l.segment;
            await page.goto(u);
            expect(await page.title()).toContain(l.telemetry.title);
            expect(
                (
                    await page
                        .locator('meta[name="description"]')
                        .getAttribute("content")
                )?.length,
            ).toBeGreaterThan(5);
            expect(
                await page.locator("link[rel=canonical]").getAttribute("href"),
            ).toBe(u);
            expect(await page.locator("h1").first().isVisible()).toBe(true);
            expect(
                await page
                    .locator("[data-cookie-notice][data-nosnippet]")
                    .count(),
            ).toBe(1);
            const empty = page.locator(
                "div[data-nosnippet] [data-language-empty]",
            );
            expect(await empty.textContent()).toBe("");
            await page.locator(".language-button").click();
            await page
                .locator("[data-language-search]")
                .fill("zzzzz-no-language");
            expect(await empty.textContent()).toBe(l.noLanguage);
            expect(await empty.isVisible()).toBe(true);
        }
    } finally {
        await browser.close();
    }
}, 90000);
