import {
    analyticsDiagnostic,
    scheduledAnalytics,
} from "../src/analytics-report";
import { request } from "../src/google-read";
import { readSettings } from "../src/ads-check";
import { serviceStatus } from "../src/service-status";
import type { ReaderApp } from "../src/grants";
import { describe, test, expect, afterEach, vi } from "vitest";
import { randomUUID, generateKeyPairSync } from "node:crypto";
import { lab } from "./lab";
import {
    target,
    scheduledSearch,
    inspectionLimit,
    daily,
    property,
    metricRows,
    classify,
} from "../src/search-console";
import {
    searchHealth,
    searchJobsSql,
    searchReport,
} from "../src/search-report";
import {
    authorizeProduction,
    productionOrigin as host,
} from "../src/workspace-runtime";
import type { Bindings } from "../src/data";
import { sqlTime } from "../src/staff-calendar";
import { Hono } from "hono";
import { parseHTML } from "linkedom";
import { markVisit, finishVisit } from "../src/local-counts";

import { languages } from "../src/data";
import catalog from "../.generated/catalog.json";
let site: Awaited<ReturnType<typeof lab>>;
afterEach(async () => {
    await site?.mf.dispose();
});
const uuid = randomUUID();
const base = Date.UTC(2026, 11, 21, 7, 5);
const secret = JSON.stringify({
    type: "service_account",
    client_email: "monitor@example.iam.gserviceaccount.com",
    private_key: generateKeyPairSync("rsa", {
        modulusLength: 2048,
    }).privateKey.export({ type: "pkcs8", format: "pem" }),
});
async function prepare() {
    site = await lab([
        {
            public_id: uuid,
            locale: "en",
            category_key: "family",
            subtopic: null,
            status: "public",
            published_at: sqlTime(base - 86400000),
            title: "Test",
            body: "Synthetic fixture",
        },
    ]);
}
function runtime(offset = 0, analytics = true) {
    const env: Bindings = {
        DB: site.db,
        PRODUCTION: true,
        CLOCK: sqlTime(base + offset * 60000),
        PUBLIC_ANALYTICS: analytics,
        SERVICES: { local: true, gsc: true, indexnow: true, ads: false },
    };
    authorizeProduction(env, host);
    return env;
}
describe("read-only provider bridge", () => {
    test("SC-02: a verified property alone never confirms the three independent reports", () => {
        const l = languages[0]!;
        const now = sqlTime(base);
        const jobs = ["google", "sitemap", "performance", "inspection"].map(
            (service) => ({
                service,
                scope: host + "/",
                attempted_at: now,
                last_success: now,
                next_at: sqlTime(base + 900_000),
                state: "data",
                downloaded: service === "sitemap" ? now : null,
                sampled: service === "inspection" ? 0 : null,
            }),
        );
        const complete = searchHealth(jobs, l, now, true);
        expect(complete.status).toBe(l.telemetry.data);
        expect(
            complete.reports.find((r) => r.key === "inspection")?.status,
        ).toBe(l.growth.inspection_idle);
        const missing = searchHealth(jobs.slice(0, 1), l, now, true);
        expect(missing.status).toBe(l.telemetry.partial);
        expect(missing.sitemap.status).toBe(l.growth.unknown);
        jobs[1]!.scope = "sc-domain:lavbe.com";
        expect(
            searchHealth(jobs, l, now, true).sitemap.current,
        ).toBeUndefined();
        jobs[1]!.state = "upstream";
        expect(searchHealth(jobs, l, now, true).sitemap.status).toBe(
            l.growth.failed,
        );
    });
    test("exact verified property only, no third-party URL or query is persisted", () => {
        const row = (siteUrl: string) => ({
            siteUrl,
            permissionLevel: "siteRestrictedUser",
        });
        expect(property([row(host + "/"), row("sc-domain:lavbe.com")])).toBe(
            "sc-domain:lavbe.com",
        );
        expect(property([row(host + ".invalid/")])).toBeUndefined();
        const domain = row("sc-domain:lavbe.com");
        expect(property([domain], true)).toBeUndefined();
        expect(property([domain, row(host + "/")], true)).toBe(host + "/");
        const s = classify(
            {
                verdict: "FAIL",
                coverageState: "?secret",
                googleCanonical: "https://example.invalid/private",
                userCanonical: host + "/az?x=private",
            },
            "",
        );
        expect(s).toMatchObject({
            diagnosis: "alternate",
            selected: null,
            declared: null,
            coverage: null,
        });
        expect(() =>
            metricRows(
                [
                    {
                        keys: ["2026-12-01", "DESKTOP", "bad?"],
                        impressions: 1,
                        clicks: 0,
                        position: 3,
                    },
                ],
                "2026-12-01",
                "az",
            ),
        ).toThrow();
    });
    test("provider mocked, leases are atomic, coverage and current version survive replays", async () => {
        await prepare();
        let inspections = 0;
        const send = async (input: RequestInfo | URL, init?: RequestInit) => {
            const u = String(input);
            expect(init?.redirect).toBe("manual");
            if (u.endsWith("/token"))
                return Response.json({ access_token: "mock" });
            if (u.endsWith("/sites"))
                return Response.json({
                    siteEntry: [
                        {
                            siteUrl: host + "/",
                            permissionLevel: "siteFullUser",
                        },
                    ],
                });
            if (u.endsWith("/sitemaps"))
                return Response.json({
                    sitemap: [{ path: host + "/sitemap.xml", errors: "0" }],
                });
            if (u.endsWith(":inspect")) {
                inspections++;
                return Response.json({
                    inspectionResult: {
                        indexStatusResult: {
                            verdict: "PASS",
                            lastCrawlTime: "2026-12-21T07:00:00Z",
                        },
                    },
                });
            }
            expect(u.endsWith("/searchAnalytics/query")).toBe(true);
            return Response.json({
                rows: [
                    {
                        keys:
                            JSON.parse(String(init?.body)).dimensions.length ===
                            1
                                ? ["2026-12-17"]
                                : ["2026-12-17", "MOBILE", "azE"],
                        impressions: 20,
                        clicks: 5,
                        position: 1.5,
                    },
                ],
            });
        };
        const env = runtime();
        await scheduledSearch(env, undefined, send);
        await Promise.all([
            scheduledSearch(env, secret, send),
            scheduledSearch(env, secret, send),
        ]);
        expect(
            await site.db
                .prepare("SELECT state FROM search_sync WHERE service='google'")
                .first("state"),
        ).toBe("data");
        expect(inspections).toBe(1);
        expect(
            await site.db
                .prepare(
                    "SELECT state FROM search_sync WHERE service='sitemap'",
                )
                .first("state"),
        ).toBe("partial");
        expect(
            await site.db
                .prepare(
                    "SELECT count(*) n FROM growth_performance WHERE country=''",
                )
                .first("n"),
        ).toBe(1);
        expect(
            await site.db
                .prepare("SELECT country,clicks FROM search_devices")
                .first(),
        ).toEqual({ country: "AZE", clicks: 5 });
        expect(
            await site.db
                .prepare("SELECT window_hours FROM search_samples")
                .first("window_hours"),
        ).toBe(24);
        expect(
            await site.db
                .prepare("SELECT signal FROM growth_inspections")
                .first("signal"),
        ).toBe("indexed");
        await scheduledSearch(
            runtime(15),
            secret,
            async () => new Response(null, { status: 429 }),
        );
        await scheduledSearch(runtime(30), secret, send);
        expect(
            await site.db
                .prepare(
                    "SELECT state,next_at FROM search_sync WHERE service='google'",
                )
                .first(),
        ).toEqual({ state: "quota", next_at: runtime(24 * 60 + 15).CLOCK });
        await scheduledSearch(
            runtime(24 * 60 + 15),
            secret,
            async () => new Response(null, { status: 403 }),
        );
        expect(
            await site.db
                .prepare("SELECT state FROM search_sync WHERE service='google'")
                .first("state"),
        ).toBe("denied");
    });
    test("SC-02: separate sitemap read, partial results and stale evidence from account access", async () => {
        await prepare();
        const language = languages.find((l) => l.code === "az")!;
        const t = language.telemetry;
        const downloaded = "2026-12-20T12:00:00Z";
        let result: Record<string, unknown> = {};
        let calls = 0;
        const send = async (input: RequestInfo | URL) => {
            const u = String(input);
            if (u.endsWith("/token"))
                return Response.json({ access_token: "fixture" });
            if (u.endsWith("/sites"))
                return Response.json({
                    siteEntry: [
                        {
                            siteUrl: host + "/",
                            permissionLevel: "siteFullUser",
                        },
                    ],
                });
            if (u.endsWith("/sitemaps")) {
                calls++;
                if (result.denied) return new Response(null, { status: 401 });
                return Response.json({
                    sitemap: [
                        {
                            path: host + "/sitemap.xml",
                            errors: "0",
                            warnings: "0",
                            ...result,
                        },
                    ],
                });
            }
            return Response.json({});
        };
        const health = async (n: number, enabled = true) =>
            searchHealth(
                (
                    await site.db
                        .prepare(searchJobsSql)
                        .all<Record<string, string | number | null>>()
                ).results,
                language,
                runtime(n).CLOCK!,
                enabled,
            );
        await scheduledSearch(runtime(1), secret, send);
        expect((await health(1)).status).toBe(language.growth.unknown);
        for (const [i, extra] of [
            { lastDownloaded: "invalid" },
            { lastDownloaded: downloaded, isPending: true },
            { lastDownloaded: downloaded, warnings: "2" },
            { lastDownloaded: downloaded, errors: "1" },
            { lastDownloaded: downloaded },
            { denied: true },
        ].entries()) {
            result = extra;
            const at = (i + 1) * 15;
            await scheduledSearch(runtime(at), secret, send);
            const snapshot = await health(at);
            expect(snapshot.google.status).toBe(t.data);
            expect(snapshot.status).toBe(t.partial);
            expect(snapshot.sitemap.status).toBe(
                i < 4 ? t.partial : i === 4 ? t.data : t.denied,
            );
            if (i === 4) {
                expect(snapshot.sitemap.current?.downloaded).toBe(
                    "2026-12-20 12:00:00",
                );
                expect((await health(at + 16)).sitemap.status).toBe(t.delayed);
                expect((await health(at + 16)).sitemap.current).toBeUndefined();
                expect((await health(at, false)).status).toBe(t.disconnected);
                expect(
                    (await health(at, false)).sitemap.current,
                ).toBeUndefined();
            }
            if (i === 5) {
                expect(snapshot.sitemap.job?.last_success).toBe(
                    runtime(at - 15).CLOCK,
                );
                expect(snapshot.sitemap.current).toBeUndefined();
            }
        }
        expect(calls).toBe(6);
    });
    test("ADV-11: UTC delivery totals are filtered by content language, capped globally and separate from opt-in", async () => {
        await prepare();
        const env = runtime();
        env.SERVICES!.delivery = true;
        await site.db
            .prepare(
                "INSERT INTO delivery_daily(day,locale,home,story) VALUES('2026-12-21','az',7,6),('2026-12-21','en',9987,0),('2026-12-20','az',3,0),('2026-11-28','az',87,0)",
            )
            .run();
        const app = new Hono<ReaderApp>();
        app.get("/", async (c) => {
            c.set("now", env.CLOCK!);
            return c.html(
                await serviceStatus(
                    c,
                    languages[0]!,
                    "fixture",
                    await readSettings(c),
                    "2026-12",
                    "az",
                    false,
                    {},
                ),
            );
        });
        const result = await app.fetch(new Request(host), env);
        expect(result.status).toBe(200);
        const report = (await result.text())
            .split("data-delivery-report")[1]
            ?.split("</section>")[0];
        expect(report).toContain("<dd>16</dd>");
        expect(report).toContain("<dd>13</dd>");
        expect(report).toContain(languages[0]!.evidence.limited);
        expect(report).not.toContain("2026-11");
        // The viewing admin may be outside the region approved for collection.
        env.SERVICES!.delivery = false;
        env.SERVICES!.scopes = {
            delivery: ["JP", "TR"],
            advanced: "all",
            ads: null,
        };
        const configured = await (
            await app.fetch(new Request(host), env)
        ).text();
        expect(configured).toContain("data-delivery-report");
        expect(configured).toContain("JP, TR");
        expect(configured).toContain(languages[0]!.growth.all_countries);
        env.SERVICES!.scopes.delivery = null;
        expect(
            await (await app.fetch(new Request(host), env)).text(),
        ).not.toContain("data-delivery-report");
    });
    test("anonymous daily totals require explicit consent and a successful document, with no identity", async () => {
        await prepare();
        const env = runtime();
        const app = new Hono<{
            Bindings: Bindings;
            Variables: { now: string };
        }>();
        app.use("*", async (c, next) => {
            c.set("now", env.CLOCK!);
            await next();
            await finishVisit(c);
            await finishVisit(c);
        });
        app.get("/", (c) => {
            markVisit(c, languages[0]!, "story");
            return c.html("<p>ok</p>", c.req.header("fail") ? 404 : 200);
        });
        const Cookie =
            catalog.languages[0]!.consent.cookies.traffic + "=accepted";
        for (const override of [
            { Cookie: "" },
            { DNT: "1" },
            { "Sec-GPC": "1" },
            { Cookie: Cookie + "; __Host-lavbe-staff=test" },
            { Purpose: "prefetch" },
            { "User-Agent": "Googlebot" },
            { fail: "1" },
            {},
        ]) {
            await app.fetch(
                new Request(host, {
                    headers: { Cookie, ...override } as Record<string, string>,
                }),
                env,
            );
        }
        expect(
            await site.db
                .prepare("SELECT * FROM reader_daily")
                .all()
                .then((r) => r.results),
        ).toEqual([
            {
                day: "2026-12-21",
                locale: languages[0]!.code,
                surface: "story",
                responses: 1,
            },
        ]);
        await site.db.prepare("DROP TABLE reader_daily").run();
        expect(
            (await app.fetch(new Request(host, { headers: { Cookie } }), env))
                .status,
        ).toBe(200);
    });
});

test("SC-01/03: PT midnight, DST, leap and year boundaries and stored index classifications", async () => {
    const { pacificDate, request } = await import("../src/search-console");
    for (const [at, day] of [
        ["2026-01-01 07:59:59", "2025-12-31"],
        ["2026-01-01 08:00:00", "2026-01-01"],
        ["2026-03-08 09:59:59", "2026-03-08"],
        ["2026-03-08 10:00:00", "2026-03-08"],
        ["2026-07-01 06:59:59", "2026-06-30"],
        ["2026-07-01 07:00:00", "2026-07-01"],
        ["2026-11-01 08:59:59", "2026-11-01"],
        ["2026-11-01 09:00:00", "2026-11-01"],
        ["2024-03-01 00:00:00", "2024-02-29"],
    ] as const)
        expect(pacificDate(at)).toBe(day);
    for (const [raw, expected] of [
        [{ verdict: "PASS" }, "indexed"],
        [{ pageFetchState: "BLOCKED_ROBOTS_TXT" }, "blocked"],
        [{ coverageState: "Discovered - currently not indexed" }, "waiting"],
        [{ coverageState: "Crawled - currently not indexed" }, "crawled"],
        [{ coverageState: "URL is unknown to Google" }, "undiscovered"],
        [{ verdict: "FAIL", coverageState: "Other" }, "unknown"],
        [{ googleCanonical: host + "/ko" }, "alternate"],
    ] as const)
        expect(classify(raw, host + "/en").diagnosis).toBe(expected);
    for (const [status, reason, state] of [
        [400, "", "request"],
        [401, "", "unauthorized"],
        [403, "", "denied"],
        [403, "rateLimitExceeded", "quota"],
        [429, "", "quota"],
        [503, "", "upstream"],
    ] as const) {
        await expect(
            request(
                async () =>
                    new Response(reason, {
                        status,
                        headers: { "Retry-After": "3600" },
                    }),
                "https://example.invalid",
                {},
            ),
        ).rejects.toMatchObject({ state, wait: 3600 });
    }
    await expect(
        request(
            async () => {
                throw new DOMException("timeout", "TimeoutError");
            },
            host,
            {},
        ),
    ).rejects.toMatchObject({ state: "timeout" });
});

test("SC-01: Worker accepts the Google request policy and never follows a redirect", async () => {
    const { Miniflare, convertV4MiniflareOptions } = await import("miniflare");
    const { request } = await import("../src/search-console");
    const calls: string[] = [];
    const runtime = new Miniflare(
        convertV4MiniflareOptions({
            modules: true,
            compatibilityDate: "2026-05-01",
            compatibilityFlags: ["nodejs_als"],
            script: `export default {
                fetch(req) {
                    const u = new URL(req.url);
                    return fetch("https://provider.invalid" + u.pathname, {
                        redirect: u.searchParams.get("redirect"),
                        signal: AbortSignal.timeout(7000)
                    });
                }
            }`,
            outboundService: (req) => {
                const path = new URL(req.url).pathname;
                calls.push(path);
                return path === "/ok"
                    ? Response.json({ ok: true })
                    : Response.redirect(
                          "https://elsewhere.invalid/blocked",
                          307,
                      );
            },
        }),
    );
    try {
        const send: typeof fetch = async (input, init) =>
            runtime.dispatchFetch(
                String(input) + "?redirect=" + init?.redirect,
                { redirect: "manual" },
            ) as unknown as Promise<Response>;
        await expect(request(send, host + "/ok", {})).resolves.toEqual({
            ok: true,
        });
        await expect(request(send, host + "/moved", {})).rejects.toMatchObject({
            state: "request",
        });
        expect(calls).toEqual(["/ok", "/moved"]);
    } finally {
        await runtime.dispose();
    }
});

test("SC-02: isolate partial scope coverage and preserve the last import on malformed envelopes", async () => {
    await prepare();
    const cycle = languages.length * 15;
    const scope = "sc-domain:lavbe.com";
    const date = (i: number) => sqlTime(base - (3 + i) * 86400000).slice(0, 10);
    const metric = (i: number, device?: string) => ({
        keys: device ? [date(i), device, "usa"] : [date(i)],
        clicks: 0,
        impressions: i === 11 ? 0 : 2,
        position: 1,
    });
    let calls = 0;
    let details: unknown = {
        rows: [metric(0, "DESKTOP"), metric(0, "MOBILE")],
    };
    let complete = false;
    const send: typeof fetch = async (input, init) => {
        const url = String(input);
        if (url.endsWith("/token"))
            return Response.json({ access_token: "fixture" });
        if (url.endsWith("/sites"))
            return Response.json({
                siteEntry: [
                    { siteUrl: scope, permissionLevel: "siteFullUser" },
                ],
            });
        if (!url.endsWith("/searchAnalytics/query")) return Response.json({});
        if (JSON.parse(String(init?.body)).type === "discover")
            return Response.json({});
        const stage = ++calls;
        const dims = JSON.parse(String(init?.body)).dimensions;
        if (stage === 4) {
            expect(dims).toEqual(["date", "device", "country"]);
            return Response.json(details);
        }
        expect(dims).toEqual(["date"]);
        const length = complete ? 28 : [15, 14, 12][stage - 1]!;
        return Response.json({
            rows: Array.from({ length }, (_, i) => metric(i)),
        });
    };
    const sync = async (tick: number) => {
        calls = 0;
        await scheduledSearch(runtime(tick * cycle), secret, send);
        expect(calls).toBe(4);
        return (
            await site.db
                .prepare(searchJobsSql)
                .all<Record<string, string | number | null>>()
        ).results;
    };
    const jobs = await sync(0);
    const performance = jobs.find((r) => r.service === "performance")!;
    expect(performance).toMatchObject({
        state: "partial",
        days: 15,
        hostDays: 14,
        localeDays: 12,
        impressionDays: 11,
        coveredDays: 1,
        missingDetails: 10,
        breakdownRows: 2,
    });
    const panel = async (rows: typeof jobs, at: number, l = languages[0]!) => {
        const env = runtime(at * cycle);
        const app = new Hono<ReaderApp>();
        app.get("/", async (c) => {
            c.set("now", env.CLOCK!);
            return c.html(
                await searchReport(
                    c,
                    l,
                    "2026-12",
                    {},
                    searchHealth(rows, l, env.CLOCK!, true),
                ),
            );
        });
        const html = await (await app.fetch(new Request(host), env)).text();
        const node = parseHTML(html).document.querySelector(
            '[data-search-job="performance"]',
        )!;
        return new Map(
            [...node.querySelectorAll("dt")].map((dt) => [
                dt.textContent,
                dt.nextElementSibling?.textContent,
            ]),
        );
    };
    for (const l of languages) {
        const labels = await panel(jobs, 0, l);
        const g = l.growth,
            group = l.telemetry.device + " / " + g.country;
        expect(labels.get(g.search_property_days)).toBe("15 / 28");
        expect(labels.get(g.search_host_days)).toBe("14 / 28");
        expect(labels.get(g.search_days + " · " + l.evidence.locale)).toBe(
            "12 / 28",
        );
        expect(labels.get(g.search_impression_days)).toBe("11");
        expect(labels.get(g.search_days + " · " + group)).toBe("1 / 12");
        expect(labels.get(g.search_missing_details)).toBe("10");
        expect(labels.get(g.search_rows + " · " + group)).toBe("2");
    }
    const old = jobs.map((r) => ({
        ...r,
        coveredDays: null,
        missingDetails: null,
        impressionDays: null,
    }));
    const g = languages[0]!.growth;
    expect((await panel(old, 0)).get(g.search_impression_days)).toBe(g.unknown);
    const other = jobs.map((r) =>
        r === performance ? { ...r, scope: host + "/" } : r,
    );
    expect((await panel(other, 0)).has(g.search_missing_details)).toBe(false);
    const saved = async () =>
        await site.db
            .prepare(
                "SELECT count(*) n,max(updated_at) imported FROM search_devices",
            )
            .first();
    const before = await saved();
    details = "invalid payload";
    const invalid = await sync(1);
    expect(invalid.find((r) => r.service === "performance")).toMatchObject({
        state: "partial",
        last_success: runtime().CLOCK,
        attempted_at: runtime(cycle).CLOCK,
        breakdownRows: 2,
    });
    expect((await panel(invalid, 1)).has(g.search_missing_details)).toBe(false);
    expect(await saved()).toEqual(before);

    for (const [index, malformed] of [
        null,
        false,
        42,
        [],
        { rows: "bad" },
        { error: { code: 500 }, rows: [] },
        { rows: null },
    ].entries()) {
        let n = 0;
        await expect(
            daily(
                site.db,
                runtime(cycle).CLOCK!,
                "https://example.invalid",
                async <T>() => {
                    return (
                        ++n === (index % 4) + 1
                            ? malformed
                            : { rows: [metric(0)] }
                    ) as T;
                },
            ),
        ).rejects.toMatchObject({ state: "partial" });
    }
    expect(
        await site.db
            .prepare("SELECT max(updated_at) FROM search_daily")
            .first("max(updated_at)"),
    ).toBe(runtime().CLOCK);
    for (const [index, empty] of [{}, { rows: [] }].entries()) {
        details = empty;
        const response = (await sync(2 + index)).find(
            (r) => r.service === "performance",
        );
        expect(response).toMatchObject({
            state: "partial",
            last_success: runtime((2 + index) * cycle).CLOCK,
            localeDays: 12,
            impressionDays: 11,
            coveredDays: 0,
            missingDetails: 11,
            breakdownRows: 0,
        });
        expect(await saved()).toEqual(before);
    }
    complete = true;
    details = {
        rows: Array.from({ length: 28 }, (_, i) => metric(i, "TABLET")),
    };
    expect(
        (await sync(4)).find((r) => r.service === "performance"),
    ).toMatchObject({
        state: "data",
        days: 28,
        hostDays: 28,
        localeDays: 28,
        impressionDays: 27,
        coveredDays: 28,
        missingDetails: 0,
        breakdownRows: 28,
    });
});

test("SC-02: final 28-day scope, paginated data, weighted metrics, lease and partial failures", async () => {
    await prepare();
    const { summary } = await import("../src/search-report");
    expect(summary([{ impressions: 0, clicks: 0, position: 1 }])).toMatchObject(
        { ctr: null, position: null },
    );
    expect(
        summary([
            { impressions: 1, clicks: 1, position: 1 },
            { impressions: 9, clicks: 1, position: 3 },
        ]),
    ).toMatchObject({ ctr: 20, position: 2.8 });
    const pt = languages.findIndex((l) => l.code === "pt-BR");
    const shift =
        ((pt +
            languages.length -
            (Math.floor(base / 900000) % languages.length)) %
            languages.length) *
        15;
    let mode = "full",
        inspections = 0;
    const starts: number[] = [];
    const send = async (input: RequestInfo | URL, init?: RequestInit) => {
        const u = String(input);
        if (u.endsWith("/token"))
            return Response.json({ access_token: "fixture" });
        if (u.endsWith("/sites"))
            return Response.json({
                siteEntry: [
                    {
                        siteUrl: "sc-domain:lavbe.com",
                        permissionLevel: "siteRestrictedUser",
                    },
                ],
            });
        if (u.endsWith("/sitemaps"))
            return Response.json({
                sitemap: [
                    { path: host + "/sitemap.xml", errors: "0", warnings: "2" },
                ],
            });
        if (u.endsWith(":inspect")) {
            inspections++;
            return new Response("PRIVATE", { status: 403 });
        }
        const q = JSON.parse(String(init?.body)),
            page = q.dimensionFilterGroups?.[0]?.filters[0].expression;
        if (q.type === "discover") return Response.json({});
        expect(q.type).toBe("web");
        expect(q.dataState).toBe("final");
        const day = "2026-12-17";
        if (!page)
            return Response.json({
                rows: [
                    { keys: [day], clicks: 1, impressions: 10, position: 4 },
                ],
            });
        expect(q.startDate).toBe("2026-11-20");
        expect(q.endDate).toBe(day);
        if (q.dimensions.length === 1)
            return Response.json({
                rows: [{ keys: [day], clicks: 0, impressions: 7, position: 3 }],
            });
        expect(page).toContain("/pt-br(/|$)");
        starts.push(q.startRow);
        if (mode === "error" && q.startRow)
            return Response.json({ error: { code: 500 } });
        if (mode === "short" && q.startRow)
            return new Response("PRIVATE", {
                status: 503,
                headers: { "Retry-After": "2400" },
            });
        if (mode === "empty") return Response.json({});
        const rows = Array.from({ length: q.startRow ? 1 : 1000 }, (_, i) => {
            const x = i + q.startRow;
            const country = String.fromCharCode(
                65 + Math.floor(x / 676),
                65 + (Math.floor(x / 26) % 26),
                65 + (x % 26),
            );
            return {
                keys: [day, "MOBILE", country],
                clicks: mode === "short" || mode === "error" ? 1 : 0,
                impressions: 2,
                position: 1,
            };
        });
        return Response.json({ rows });
    };
    const job = (service: string) =>
        site.db
            .prepare("SELECT * FROM search_sync WHERE service=?")
            .bind(service)
            .first();
    const count = () =>
        site.db
            .prepare(
                "SELECT count(*) n,sum(clicks) clicks FROM search_devices WHERE locale='pt-BR'",
            )
            .first();
    await scheduledSearch(runtime(shift), secret, send);
    expect(starts).toEqual([0, 1000]);
    expect(inspections).toBe(1);
    expect(await job("inspection")).toMatchObject({
        state: "denied",
        last_success: null,
    });
    expect(await job("sitemap")).toMatchObject({ state: "partial" });
    expect(await count()).toMatchObject({ n: 1001, clicks: 0 });
    const success = await job("performance");
    expect(success?.last_success).toBe(runtime(shift).CLOCK);
    // An HTTP 200 error on page two must not commit the first 1000 changed
    // rows, discard the last row or mark the previous snapshot as fresh.
    mode = "error";
    const cycle = languages.length * 15;
    await scheduledSearch(runtime(shift + cycle), secret, send);
    expect(starts.slice(2)).toEqual([0, 1000]);
    expect(await job("performance")).toMatchObject({
        state: "partial",
        last_success: success?.last_success,
        evidence: success?.evidence,
    });
    expect(await count()).toEqual({ n: 1001, clicks: 0 });
    mode = "short";
    const later = shift + 2 * cycle;
    await scheduledSearch(runtime(later), secret, send);
    expect(await job("performance")).toMatchObject({
        state: "upstream",
        last_success: success?.last_success,
        next_at: runtime(later + 40).CLOCK,
    });
    expect(JSON.stringify(await job("performance"))).not.toContain("PRIVATE");
    expect(await count()).toEqual({ n: 1001, clicks: 0 });
    mode = "empty";
    await scheduledSearch(runtime(later + 17 * 15), secret, send);
    expect(await count()).toEqual({ n: 1001, clicks: 0 });
    expect(await job("performance")).toMatchObject({ state: "partial" });
    mode = "full";
    await scheduledSearch(runtime(later + 34 * 15), secret, send);
    expect(await count()).toEqual({ n: 1001, clicks: 0 });
    expect(
        await site.db
            .prepare("SELECT count(*) n FROM search_daily WHERE scope='pt-BR'")
            .first("n"),
    ).toBe(1);
}, 60000);

test("SC-03: a superseded tick cannot attach evidence to a changed revision", async () => {
    await prepare();
    const send = async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.endsWith("/token"))
            return Response.json({ access_token: "fixture" });
        if (u.endsWith("/sites"))
            return Response.json({
                siteEntry: [
                    {
                        siteUrl: host + "/",
                        permissionLevel: "siteRestrictedUser",
                    },
                ],
            });
        if (u.endsWith(":inspect")) {
            await site.db
                .prepare(
                    "UPDATE stories SET visibility_version=visibility_version+1",
                )
                .run();
            await site.db
                .prepare(
                    "UPDATE search_sync SET attempted_at=? WHERE service='google'",
                )
                .bind(runtime(15).CLOCK)
                .run();
            return Response.json({
                inspectionResult: { indexStatusResult: { verdict: "PASS" } },
            });
        }
        return Response.json({});
    };
    await scheduledSearch(runtime(), secret, send);
    for (const table of [
        "search_samples",
        "growth_inspections",
        "search_daily",
    ])
        expect(
            await site.db.prepare("SELECT count(*) n FROM " + table).first("n"),
        ).toBe(0);
    expect(
        await site.db.prepare("SELECT count(*) n FROM search_sync").first("n"),
    ).toBe(1);
});

test("SC-02: a late final date still gives the prefix its entire four-week window", async () => {
    await prepare();
    const unfiltered: string[][] = [];
    await scheduledSearch(
        runtime(),
        secret,
        async (input, init) => {
            const url = String(input);
            if (url.endsWith("/token"))
                return Response.json({ access_token: "fixture" });
            if (url.endsWith("/sites"))
                return Response.json({
                    siteEntry: [
                        { siteUrl: host + "/", permissionLevel: "siteOwner" },
                    ],
                });
            if (!url.endsWith("/searchAnalytics/query"))
                return Response.json({});
            const q = JSON.parse(String(init?.body));
            if (q.type === "discover" || q.dimensionFilterGroups)
                return Response.json({});
            unfiltered.push([q.startDate, q.endDate]);
            const rows = Array.from({ length: 28 }, (_, i) => ({
                keys: [sqlTime(Date.UTC(2026, 10, 9 + i)).slice(0, 10)],
                clicks: 1,
                impressions: 2,
                position: 3,
            })).filter((r) => r.keys[0]! >= q.startDate);
            return Response.json({ rows });
        },
        true,
    );
    expect(unfiltered).toHaveLength(2);
    expect(unfiltered[1]).toEqual(["2026-11-09", "2026-12-06"]);
    expect(
        await site.db
            .prepare(
                "SELECT count(*) n,min(day) first,max(day) last FROM search_daily WHERE scope=?",
            )
            .bind(host + "/")
            .first(),
    ).toEqual({ n: 28, first: "2026-11-09", last: "2026-12-06" });
});

describe("GA4 Realtime aggregate delivery", () => {
    const config = JSON.stringify({
        property: "10001",
        stream: "20002",
        measurement: "G-EXAMPLE1",
    });
    const headers = {
        dimensionHeaders: [{ name: "eventName" }],
        metricHeaders: [{ name: "eventCount" }],
    };
    const row = (name = "page_view", value = "7") => ({
        dimensionValues: [{ value: name }],
        metricValues: [{ value }],
    });
    const read = () =>
        site.db.prepare("SELECT * FROM search_sync WHERE service='ga4'").first<{
            state: string;
            last_success: string | null;
            next_at: string;
            attempts: number;
            evidence: string;
        }>();
    afterEach(() => {
        vi.restoreAllMocks();
    });
    const at = (n: number, delayMs = 0) =>
        vi.spyOn(Date, "now").mockReturnValue(base + n * 60_000 + delayMs);
    const ga = (n: number, analytics = true) => {
        const env = runtime(n, analytics);
        env.SERVICES!.ga4Report = true;
        return env;
    };
    async function start() {
        await prepare();
        await site.db.batch([
            site.db.prepare(
                "INSERT INTO staff_users(id,name,email,verified_at,activated_at) VALUES('42','Synthetic','settings@example.invalid',unixepoch(),unixepoch())",
            ),
            site.db.prepare(
                "INSERT INTO staff_settings(id,lock_version,updated_by,ga4_enabled,ga4_measurement_id,ads_enabled,ads_txt_enabled) VALUES(1,7,'42',1,'G-EXAMPLE1',0,0)",
            ),
        ]);
    }
    const attempt = async (n: number, response: Response, oauth = false) =>
        scheduledAnalytics(ga(n), secret, config, async (input) =>
            String(input).endsWith("/token") && !oauth
                ? Response.json({ access_token: "private-token" })
                : response,
        );
    const quota = (after?: string) =>
        new Response("PRIVATE", {
            status: 429,
            headers: after ? { "Retry-After": after } : {},
        });
    test("ADV-02: only consecutive Realtime 429s back off hourly, then a valid window restores the normal lease", async () => {
        await start();
        let n = 2;
        for (const hours of [1, 2, 4, 8, 16, 24, 24]) {
            const next = n + hours * 60;
            at(n);
            await Promise.all([attempt(n, quota()), attempt(n, quota())]);
            await attempt(next - 5, Response.json(headers));
            expect(await read()).toMatchObject({
                state: "quota",
                last_success: null,
                next_at: ga(next).CLOCK,
            });
            n = next;
        }
        await attempt(n, Response.json(headers));
        const restored = (await read())!;
        expect(restored).toMatchObject({
            state: "empty",
            last_success: ga(n).CLOCK,
            next_at: ga(n + 5).CLOCK,
        });
        expect(restored.evidence).not.toMatch(/failures|diagnostic/i);
        n += 5;
        at(n);
        await attempt(n, quota());
        expect((await read())?.next_at).toBe(ga(n + 60).CLOCK);

        n += 60;
        await attempt(n, quota(), true);
        expect((await read())?.next_at).toBe(ga(n + 1440).CLOCK);
        n += 1440;
        at(n);
        await attempt(n, quota());
        expect((await read())?.next_at).toBe(ga(n + 60).CLOCK);
    });
    test("ADV-02: Retry-After seconds and HTTP dates respect receipt time and the next eligible slot", async () => {
        await start();
        const clock = vi.spyOn(Date, "now");
        try {
            let n = 2;
            clock.mockReturnValue(base + n * 60_000 + 1000);
            await attempt(n, quota(String(25 * 3600)));
            n += 25 * 60 + 5;
            expect((await read())?.next_at).toBe(ga(n).CLOCK);

            clock.mockReturnValue(base + n * 60_000);
            const due = new Date(base + (n + 121) * 60_000).toUTCString();
            await attempt(n, quota(due));
            n += 125;
            expect((await read())?.next_at).toBe(ga(n).CLOCK);

            clock.mockReturnValue(base + n * 60_000);
            await attempt(n, quota("300"));
            expect((await read())?.next_at).toBe(ga(n + 240).CLOCK);
        } finally {
            clock.mockRestore();
        }
    });
    const panel = async (n: number) => {
        const app = new Hono<ReaderApp>();
        app.get("/", async (c) => {
            c.set("now", c.env.CLOCK!);
            return c.html(
                await serviceStatus(
                    c,
                    languages[0]!,
                    "fixture",
                    await readSettings(c),
                    "2026-12",
                    "",
                    false,
                    {},
                ),
            );
        });
        const res = await app.fetch(new Request(host), ga(n));
        expect(res.status).toBe(200);
        return res.text();
    };
    const info = {
        "@type": "type.googleapis.com/google.rpc.ErrorInfo",
        reason: "RATE_LIMIT_EXCEEDED",
        metadata: {
            consumer: "PRIVATE",
            quota_limit: "tokensPerProjectPerHour",
        },
    };
    const failure429 = (details: unknown[]) =>
        Response.json(
            {
                error: {
                    code: 429,
                    status: "RESOURCE_EXHAUSTED",
                    message: "PRIVATE: tokensPerDay",
                    details,
                },
            },
            { status: 429 },
        );

    test("ADV-02: structured Realtime limits stay separate from the last successful balance", async () => {
        await start();
        const previous = { tokensPerHour: { consumed: 2, remaining: 17 } };
        await attempt(
            2,
            Response.json({ ...headers, propertyQuota: previous }),
        );
        at(7);
        await attempt(7, failure429([info]));
        const failed = (await read())!;
        expect(failed).toMatchObject({
            state: "quota",
            last_success: ga(2).CLOCK,
            next_at: ga(67).CLOCK,
        });
        expect(JSON.parse(failed.evidence)).toMatchObject({
            quota: previous,
            quotaFailures: 1,
            diagnostic: {
                stage: "realtime",
                http: 429,
                code: "RATE_LIMIT_EXCEEDED",
                quotaLimit: "tokensPerProjectPerHour",
            },
        });
        const html = await panel(7);
        expect(html).toContain(
            "HTTP 429 · RATE_LIMIT_EXCEEDED · tokensPerProjectPerHour",
        );
        expect(html).not.toContain("page_view ·");
        expect(failed.evidence + html).not.toMatch(
            /PRIVATE|private-token|tokensPerDay|consumer/,
        );

        await site.db
            .prepare(
                "UPDATE search_sync SET evidence=json_set(evidence,'$.diagnostic.code','PRIVATE','$.diagnostic.quotaLimit','PRIVATE') WHERE service='ga4'",
            )
            .run();
        expect(await panel(7)).not.toContain("PRIVATE");
        await attempt(67, Response.json(headers));
        const restored = (await read())!;
        expect(restored).toMatchObject({
            state: "empty",
            next_at: ga(72).CLOCK,
        });
        expect(restored.evidence).not.toMatch(/quota|diagnostic|PRIVATE/i);

        const oauth = failure429([info]);
        await attempt(72, oauth, true);
        const token = (await read())!;
        expect(oauth.bodyUsed).toBe(false);
        expect(token.next_at).toBe(ga(72 + 1440).CLOCK);
        expect(JSON.parse(token.evidence).diagnostic).toEqual({
            stage: "oauth",
            http: 429,
            code: null,
        });
        expect(await panel(72)).not.toMatch(
            /RATE_LIMIT_EXCEEDED|tokensPerProjectPerHour/,
        );
    });

    test("ADV-02: only unambiguous typed quota fields can describe a 429", async () => {
        const quotaFailure = {
            "@type": "type.googleapis.com/google.rpc.QuotaFailure",
            violations: [
                {
                    quotaId: "concurrentRequests",
                    subject: "PRIVATE",
                    description: "tokensPerDay",
                },
            ],
        };
        const problem = (r: Response) =>
            request(async () => r, "https://fixture.invalid", {}, "realtime");
        await expect(problem(failure429([quotaFailure]))).rejects.toMatchObject(
            {
                state: "quota",
                http: 429,
                code: "RESOURCE_EXHAUSTED",
                quotaLimit: "concurrentRequests",
            },
        );
        await expect(
            problem(failure429([info, quotaFailure])),
        ).rejects.toMatchObject({
            code: "RATE_LIMIT_EXCEEDED",
            quotaLimit: undefined,
        });
        await expect(
            problem(
                failure429([
                    {
                        ...info,
                        reason: "QUOTA_EXCEEDED",
                        metadata: { quota_limit: "PRIVATE/tokensPerDay" },
                    },
                ]),
            ),
        ).rejects.toMatchObject({
            code: "QUOTA_EXCEEDED",
            quotaLimit: undefined,
        });
        for (const response of [
            new Response("RATE_LIMIT_EXCEEDED PRIVATE", { status: 429 }),
            Response.json(
                { error: { details: [{ ...info, "@type": "PRIVATE" }] } },
                { status: 429 },
            ),
            Response.json(
                { error: { status: "PERMISSION_DENIED", details: [info] } },
                { status: 429 },
            ),
            Response.json(
                { error: { details: [info], message: "x".repeat(17000) } },
                { status: 429 },
            ),
            new Response(
                new ReadableStream({
                    start(c) {
                        c.error(Error("PRIVATE"));
                    },
                }),
                { status: 429 },
            ),
        ])
            await expect(problem(response)).rejects.toMatchObject({
                state: "quota",
                http: 429,
                code: null,
                quotaLimit: undefined,
            });
        const other = failure429([info]);
        await expect(
            request(async () => other, "https://fixture.invalid", {}),
        ).rejects.toMatchObject({
            http: 429,
            code: null,
            quotaLimit: undefined,
        });
        expect(other.bodyUsed).toBe(false);
    });

    test("ADV-02: a stalled 429 body cannot erase Retry-After or stall cancellation", async () => {
        vi.useFakeTimers();
        try {
            const cancel = vi.fn(() => new Promise<void>(() => {}));
            const response = new Response(new ReadableStream({ cancel }), {
                status: 429,
                headers: { "Retry-After": "90000" },
            });
            const expected = Date.now() + 90_000_000;
            const check = expect(
                request(
                    async () => response,
                    "https://fixture.invalid",
                    {},
                    "realtime",
                ),
            ).rejects.toMatchObject({
                http: 429,
                state: "quota",
                code: null,
                retryAt: expected,
            });
            await vi.advanceTimersByTimeAsync(250);
            await check;
            expect(cancel).toHaveBeenCalledOnce();
        } finally {
            vi.useRealTimers();
        }
    });
    test("GA4 separates OAuth from report failures and exposes only approved diagnostics for the same settings", async () => {
        await start();
        const denied = (reason: string) =>
            Response.json(
                {
                    error: {
                        status: "PERMISSION_DENIED",
                        message: "PRIVATE SERVICE_DISABLED",
                        details: [
                            {
                                "@type":
                                    "type.googleapis.com/google.rpc.ErrorInfo",
                                reason,
                                metadata: { consumer: "PRIVATE" },
                            },
                        ],
                    },
                },
                { status: 403 },
            );
        const diagnostic = async () => {
            const { evidence } = (await read())!;
            expect(evidence).not.toMatch(/PRIVATE|private-token/);
            return JSON.parse(evidence).diagnostic;
        };
        await attempt(2, new Response("PRIVATE", { status: 400 }), true);
        expect(await diagnostic()).toEqual({
            stage: "oauth",
            http: 400,
            code: null,
        });
        expect(await panel(2)).toContain("OAuth 2.0 · HTTP 400");
        for (const reason of [
            "SERVICE_DISABLED",
            "ACCESS_TOKEN_SCOPE_INSUFFICIENT",
            "PRIVATE",
            null,
        ]) {
            await site.db
                .prepare("DELETE FROM search_sync WHERE service='ga4'")
                .run();
            await attempt(
                2,
                reason
                    ? denied(reason)
                    : new Response("PRIVATE SERVICE_DISABLED", { status: 403 }),
            );
            const code = reason === "PRIVATE" ? "PERMISSION_DENIED" : reason;
            expect(await diagnostic()).toEqual({
                stage: "realtime",
                http: 403,
                code,
            });
            const html = await panel(2);
            expect(html).toContain(
                "Analytics Data API · runRealtimeReport · HTTP 403",
            );
            expect(html).not.toContain("PRIVATE");
            if (code) expect(html).toContain(code);
            else
                expect(html).not.toMatch(
                    /PERMISSION_DENIED|SERVICE_DISABLED|ACCESS_TOKEN_SCOPE_INSUFFICIENT/,
                );
        }
        expect(
            analyticsDiagnostic("PRIVATE", 403, "SERVICE_DISABLED"),
        ).toBeNull();
        expect(
            analyticsDiagnostic("realtime", 403, "PRIVATE")?.code,
        ).toBeNull();
        await attempt(362, Response.json(headers));
        expect((await read())?.state).toBe("empty");
        expect(await diagnostic()).toBeUndefined();
        expect(await panel(362)).not.toContain("runRealtimeReport");
        at(367);
        await attempt(367, quota());
        const limited = await panel(367);
        expect(limited).toContain(
            "Analytics Data API · runRealtimeReport · HTTP 429",
        );
        expect(limited).not.toContain("page_view ·");
        expect(limited).toContain(ga(427).CLOCK);
        expect(await diagnostic()).toEqual({
            stage: "realtime",
            http: 429,
            code: null,
        });
        await attempt(427, denied("SERVICE_DISABLED"));
        await site.db.prepare("UPDATE staff_settings SET lock_version=8").run();
        expect(await panel(427)).not.toContain("SERVICE_DISABLED");
    });
    test("only the approved stream and events use a separate read scope, with atomic retries and empty windows", async () => {
        await start();
        let result = Response.json({
            ...headers,
            rowCount: 2,
            rows: [row(), row("story_end_visible", "1")],
            propertyQuota: {
                tokensPerHour: {
                    consumed: 4,
                    remaining: 123,
                    private: "PRIVATE",
                },
                tokensPerDay: { consumed: 5, remaining: "PRIVATE" },
                tokensPerProjectPerHour: { consumed: -1, remaining: 50 },
                other: { consumed: 1, remaining: 4 },
            },
            private: "ignored",
        });
        const calls: string[] = [],
            scopes: string[] = [],
            redirects: string[] = [],
            bodies: unknown[] = [];
        const send: typeof fetch = async (input, init) => {
            const url = String(input);
            calls.push(url);
            redirects.push(init?.redirect ?? "");
            if (url.endsWith("/token")) {
                const assertion = (init!.body as URLSearchParams).get(
                    "assertion",
                )!;
                scopes.push(
                    JSON.parse(
                        Buffer.from(
                            assertion.split(".")[1]!,
                            "base64url",
                        ).toString(),
                    ).scope,
                );
                return Response.json({ access_token: "mock" });
            }
            bodies.push(JSON.parse(String(init!.body)));
            return result;
        };
        await scheduledAnalytics(ga(2), undefined, config, send);
        await scheduledAnalytics(ga(2), secret, undefined, send);
        await scheduledAnalytics(
            ga(2),
            secret,
            config.replace("10001", "10001/evil"),
            send,
        );
        await scheduledAnalytics(
            ga(2),
            secret,
            config.replace("EXAMPLE1", "EXAMPLE2"),
            send,
        );
        await scheduledAnalytics(ga(1), secret, config, send);
        await scheduledAnalytics(runtime(2), secret, config, send);
        const off = ga(2, false);
        await scheduledAnalytics(off, secret, config, send);
        expect(calls).toEqual([]);
        expect(await read()).toBeNull();
        const run = (n: number) =>
            scheduledAnalytics(ga(n), secret, config, send);
        await Promise.all([run(2), run(2)]);
        expect(calls).toEqual([
            "https://oauth2.googleapis.com/token",
            "https://analyticsdata.googleapis.com/v1beta/properties/10001:runRealtimeReport",
        ]);
        expect(redirects).toEqual(["manual", "manual"]);
        expect(scopes).toEqual([
            "https://www.googleapis.com/auth/analytics.readonly",
        ]);
        expect(bodies).toEqual([
            {
                returnPropertyQuota: true,
                dimensions: [{ name: "eventName" }],
                metrics: [{ name: "eventCount" }],
                minuteRanges: [{ startMinutesAgo: 29, endMinutesAgo: 0 }],
                dimensionFilter: {
                    andGroup: {
                        expressions: [
                            {
                                filter: {
                                    fieldName: "streamId",
                                    stringFilter: {
                                        matchType: "EXACT",
                                        value: "20002",
                                    },
                                },
                            },
                            {
                                filter: {
                                    fieldName: "eventName",
                                    inListFilter: {
                                        values: [
                                            "page_view",
                                            "active_read_15s",
                                            "story_end_visible",
                                            "next_confession",
                                            "locale_change",
                                        ],
                                        caseSensitive: true,
                                    },
                                },
                            },
                        ],
                    },
                },
            },
        ]);
        const first = (await read())!;
        expect(first).toMatchObject({
            state: "data",
            attempts: 1,
            last_success: ga(2).CLOCK,
        });
        expect(JSON.parse(first.evidence)).toEqual({
            version: 7,
            positive: ga(2).CLOCK,
            quota: { tokensPerHour: { consumed: 4, remaining: 123 } },
            counts: {
                page_view: 7,
                active_read_15s: 0,
                story_end_visible: 1,
                next_confession: 0,
                locale_change: 0,
            },
        });
        result = Response.json(headers);
        await run(7);
        const empty = (await read())!;
        expect(empty).toMatchObject({
            state: "empty",
            last_success: ga(7).CLOCK,
        });
        expect(JSON.parse(empty.evidence).quota).toBeUndefined();
        expect(JSON.parse(empty.evidence)).toMatchObject({
            positive: ga(2).CLOCK,
            counts: { page_view: 0, story_end_visible: 0 },
        });
        result = new Response("private", { status: 403 });
        await run(12);
        await run(17);
        expect(await read()).toMatchObject({
            state: "denied",
            last_success: ga(7).CLOCK,
            attempts: 3,
            next_at: ga(372).CLOCK,
        });
        await site.db
            .prepare("UPDATE search_sync SET attempts=288 WHERE service='ga4'")
            .run();
        await run(372);
        expect(calls).toHaveLength(6);
        expect(JSON.stringify(await read())).not.toContain("private");
    });
    test("ADV-02: the real receipt clock bounds a late dispatch even without Retry-After", async () => {
        await start();
        const grid = 5 * 60_000;
        const scheduled = base + 2 * 60_000;
        const offset = Math.floor((Date.now() - scheduled) / grid) - 2;
        const before = Date.now();
        await attempt(2 + offset * 5, quota());
        const after = Date.now();
        const due = Date.parse((await read())!.next_at.replace(" ", "T") + "Z");
        expect(due).toBeGreaterThanOrEqual(before + 3600000);
        expect(due).toBeLessThan(after + 3600000 + grid);
        expect((due - scheduled) % grid).toBe(0);
    });

    test("ADV-02: an in-flight settings change cannot publish stale success or transfer a 429 to a replacement ID", async () => {
        await start();
        at(2);
        await attempt(2, quota());
        const change = (n: number, measurement: string, result: Response) =>
            scheduledAnalytics(ga(n), secret, config, async (input) => {
                if (String(input).endsWith("/token"))
                    return Response.json({ access_token: "mock" });
                await site.db
                    .prepare(
                        "UPDATE staff_settings SET lock_version=lock_version+1,ga4_measurement_id=? WHERE id=1",
                    )
                    .bind(measurement)
                    .run();
                return result;
            });
        at(62);
        await change(
            62,
            "G-EXAMPLE1",
            Response.json({ ...headers, rowCount: 1, rows: [row()] }),
        );
        const stale = (await read())!;
        expect(stale).toMatchObject({
            state: "partial",
            last_success: null,
            next_at: ga(67).CLOCK,
        });
        expect(stale.evidence).not.toMatch(/quota|positive|diagnostic|counts/);
        at(67);
        await attempt(67, quota());
        expect((await read())?.next_at).toBe(ga(127).CLOCK);
        at(127);
        await change(127, "G-EXAMPLE2", failure429([info]));
        const replacement = (await read())!;
        expect(replacement).toMatchObject({
            state: "partial",
            next_at: ga(132).CLOCK,
        });
        expect(replacement.evidence).not.toMatch(
            /diagnostic|RATE_LIMIT_EXCEEDED/,
        );
    });

    test("ADV-02: a delayed cron slot always waits the full interval from receipt", async () => {
        await start();
        let n = 2;
        for (const hours of [1, 2, 4, 8, 16, 24, 24]) {
            // First 429 arrives four minutes after the cron timestamp.
            // Later ones are one millisecond late, including across midnight.
            const delay = n === 2 ? 4 * 60_000 : 1;
            at(n, delay);
            await attempt(n, quota());
            const due = n + hours * 60 + 5;
            const record = await read();
            expect(record?.next_at).toBe(ga(due).CLOCK);
            await attempt(due - 5, Response.json(headers));
            expect(await read()).toEqual(record);
            n = due;
        }
        await attempt(n, Response.json(headers));
        at(n + 5);
        await attempt(n + 5, quota());
        expect((await read())?.next_at).toBe(ga(n + 65).CLOCK);
    });

    test("ADV-02: a settings save while rate limited preserves only the same measurement's cooldown", async () => {
        await start();
        await attempt(
            2,
            Response.json({ ...headers, rowCount: 1, rows: [row()] }),
        );
        const save = async (changes: string) =>
            site.db
                .prepare(
                    "UPDATE staff_settings SET lock_version=lock_version+1," +
                        changes +
                        " WHERE id=1",
                )
                .run();
        const during = async (
            n: number,
            changes: string,
            response: Response,
        ) => {
            at(n);
            await scheduledAnalytics(ga(n), secret, config, async (input) => {
                if (String(input).endsWith("/token"))
                    return Response.json({ access_token: "mock" });
                await save(changes);
                return response;
            });
        };
        await during(7, "ads_txt_enabled=0", failure429([info]));
        const first = (await read())!;
        expect(first).toMatchObject({ next_at: ga(67).CLOCK, attempts: 2 });
        expect(JSON.parse(first.evidence).quotaFailures).toBe(1);
        expect(first.evidence).not.toMatch(
            /PRIVATE|G-EXAMPLE1|diagnostic|consumer/,
        );
        expect(await panel(7)).not.toMatch(/RATE_LIMIT_EXCEEDED|page_view ·/);
        await attempt(12, Response.json(headers));
        expect(await read()).toEqual(first);
        at(67);
        await attempt(67, quota());
        const second = (await read())!;
        expect(second).toMatchObject({
            last_success: null,
            next_at: ga(187).CLOCK,
        });
        expect(JSON.parse(second.evidence)).toMatchObject({
            version: 8,
            quotaFailures: 2,
        });
        expect(second.evidence).not.toMatch(/counts|positive|G-EXAMPLE1/);

        await save("ads_txt_enabled=1");
        await attempt(182, Response.json(headers));
        expect(await read()).toEqual(second);
        at(187);
        await attempt(187, quota());
        expect((await read())?.next_at).toBe(ga(427).CLOCK);
        expect(JSON.parse((await read())!.evidence)).toMatchObject({
            version: 9,
            quotaFailures: 3,
        });
        await during(427, "ga4_enabled=0", quota());
        const disabled = (await read())!;
        expect(disabled.next_at).toBe(ga(907).CLOCK);
        const send = vi.fn(async () => quota());
        await scheduledAnalytics(ga(907), secret, config, send);
        await save("ga4_enabled=1,ga4_measurement_id='G-EXAMPLE2'");
        await scheduledAnalytics(ga(907), secret, config, send);
        expect(send).not.toHaveBeenCalled();
        expect(await read()).toEqual(disabled);

        at(907);
        await scheduledAnalytics(
            ga(907),
            secret,
            config.replace("EXAMPLE1", "EXAMPLE2"),
            async (input) =>
                String(input).endsWith("/token")
                    ? Response.json({ access_token: "mock" })
                    : quota(),
        );
        expect((await read())?.next_at).toBe(ga(967).CLOCK);
        expect(JSON.parse((await read())!.evidence)).toMatchObject({
            quotaFailures: 1,
        });
    });

    test("ADV-02: an older 429 cannot replace a newer successful lease", async () => {
        await start();
        at(2);
        await scheduledAnalytics(ga(2), secret, config, async (input) => {
            if (String(input).endsWith("/token"))
                return Response.json({ access_token: "mock" });
            await attempt(7, Response.json(headers));
            return failure429([info]);
        });
        const latest = (await read())!;
        expect(latest).toMatchObject({
            state: "empty",
            last_success: ga(7).CLOCK,
            next_at: ga(12).CLOCK,
            attempts: 2,
        });
        expect(latest.evidence).not.toMatch(
            /diagnostic|quotaFailures|quotaScope/,
        );
    });
    test("malformed data, version changes and disabled collection cannot confirm delivery", async () => {
        await start();
        let payload: unknown = {},
            change = false;
        const send: typeof fetch = async (url) => {
            if (String(url).endsWith("/token"))
                return Response.json({ access_token: "mock" });
            if (change)
                await site.db
                    .prepare(
                        "UPDATE staff_settings SET lock_version=8,ga4_enabled=0",
                    )
                    .run();
            return Response.json(payload);
        };
        for (payload of [
            {},
            { ...headers, rowCount: 1, rows: [row("unwanted")] },
            { ...headers, rowCount: 2, rows: [row(), row()] },
            { ...headers, rowCount: 1, rows: [row("page_view", "-1")] },
            { ...headers, rowCount: 1 },
        ]) {
            await site.db
                .prepare("DELETE FROM search_sync WHERE service='ga4'")
                .run();
            await scheduledAnalytics(ga(2), secret, config, send);
            expect(await read()).toMatchObject({
                state: "partial",
                last_success: null,
                next_at: ga(17).CLOCK,
            });
        }
        change = true;
        payload = { ...headers, rowCount: 1, rows: [row()] };
        await scheduledAnalytics(ga(17), secret, config, send);
        await scheduledAnalytics(ga(22), secret, config, send);
        expect(await read()).toMatchObject({ last_success: null, attempts: 2 });
    });
});

test("fair inspection prefers the selected locale, then falls back when its last publication is hidden", async () => {
    const t = "2026-12-16 12:15:00";
    const turn = Math.floor(Date.parse(t.replace(" ", "T") + "Z") / 900000);
    expect(turn % 2).toBe(1);
    const index = Math.floor(turn / 2) % languages.length;
    const preferred = languages[index]!.code,
        other = languages[(index + 1) % languages.length]!.code;
    site = await lab(
        [other, preferred].map((locale, i) => ({
            locale,
            category_key: "family",
            subtopic: null,
            public_id: randomUUID(),
            title: "Example",
            body: "Sample " + i,
            status: "public",
            published_at: "2026-12-14 00:00:00",
        })),
    );
    expect((await target(site.db, t))?.locale).toBe(preferred);
    await site.db
        .prepare("UPDATE stories SET status='hidden' WHERE locale=?")
        .bind(preferred)
        .run();
    expect((await target(site.db, t))?.locale).toBe(other);
});

test("SC-03: the real quarter-hour cadence reaches all 36 priority pairs and all 17 fair locales", async () => {
    const categories = Object.keys(languages[0]!.categories);
    const priority = ["ko", "ja", "en"];
    const rows = languages.flatMap(({ code }) =>
        categories.map((category_key) => ({
            locale: code,
            category_key,
            subtopic: null,
            public_id: randomUUID(),
            title: "Example",
            body: code + " " + category_key,
            status: "public",
            published_at: "2026-12-01 00:00:00",
        })),
    );
    site = await lab(rows);
    expect(inspectionLimit).toBe(
        Math.min(catalog.discoveryJobs.inspectionLimit, 96),
    );
    const pairs = new Set<string>(),
        fair = new Set<string>();
    // Start at :05 and hold the eligible population fixed. A schedule based
    // on the unhalved clock visits only 18 priority pairs before repeating.
    for (let tick = 0; tick < 2 * categories.length * priority.length; tick++) {
        const selected = await target(
            site.db,
            sqlTime(base + tick * 15 * 60_000),
        );
        const row = rows.find((r) => r.public_id === selected?.public_id)!;
        if (tick % 2) fair.add(row.locale);
        else {
            expect(priority).toContain(row.locale);
            pairs.add(row.locale + "/" + row.category_key);
        }
    }
    expect(fair.size).toBe(languages.length);
    expect(pairs.size).toBe(36);
});

test("SC-03: only the URL Inspection POST has a longer deadline and a timeout never spends a second attempt", async () => {
    await prepare();
    const url =
        "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";
    const prev = runtime(-15).CLOCK!;
    await site.db
        .prepare(
            "INSERT INTO search_sync VALUES('inspection',?,?,'data',?,?,0,?)",
        )
        .bind(prev, prev, runtime().CLOCK!, prev.slice(0, 10), '{"sampled":1}')
        .run();
    const inspection = () =>
        site.db
            .prepare(
                "SELECT state,attempts,last_success,next_at,evidence FROM search_sync WHERE service='inspection'",
            )
            .first();
    const limits = new WeakMap<AbortSignal, number>();
    const native = AbortSignal.timeout.bind(AbortSignal);
    const spy = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
        const signal = native(ms);
        limits.set(signal, ms);
        return signal;
    });
    const deadlines: number[] = [],
        other: number[] = [];
    const send = async (input: RequestInfo | URL, init?: RequestInit) => {
        const address = String(input);
        const limit = limits.get(init!.signal!)!;
        if (address === url && init?.method === "POST") {
            deadlines.push(limit);
            if (deadlines.length === 1)
                throw new DOMException("synthetic", "TimeoutError");
            return Response.json({
                inspectionResult: { indexStatusResult: { verdict: "PASS" } },
            });
        }
        other.push(limit);
        if (address.endsWith("/token"))
            return Response.json({ access_token: "mock" });
        if (address.endsWith("/sites"))
            return Response.json({
                siteEntry: [
                    { siteUrl: host + "/", permissionLevel: "siteFullUser" },
                ],
            });
        if (address.endsWith("/sitemaps"))
            return Response.json({
                sitemap: [
                    {
                        path: host + "/sitemap.xml",
                        lastDownloaded: prev.replace(" ", "T") + "Z",
                        errors: "0",
                    },
                ],
            });
        return Response.json({});
    };
    try {
        await scheduledSearch(runtime(), secret, send);
        await scheduledSearch(runtime(), secret, send);
        expect(deadlines).toEqual([15000]);
        expect(await inspection()).toMatchObject({
            state: "timeout",
            attempts: 1,
            last_success: prev,
            next_at: runtime(15).CLOCK,
            evidence: '{"sampled":1}',
        });
        expect(
            await site.db
                .prepare(
                    "SELECT last_success FROM search_sync WHERE service='sitemap'",
                )
                .first("last_success"),
        ).toBe(runtime().CLOCK);
        await scheduledSearch(runtime(15), secret, send);
        expect(deadlines).toEqual([15000, 15000]);
        expect(await inspection()).toMatchObject({
            state: "data",
            attempts: 0,
            last_success: runtime(15).CLOCK,
        });
        await request(send, url, { method: "GET" });
        await request(send, url + "?unexpected", { method: "POST" });
        await request(
            send,
            "https://analyticsdata.googleapis.com/v1beta/properties/1:runRealtimeReport",
            { method: "POST" },
            "realtime",
        );
        expect(other.length).toBeGreaterThan(6);
        expect(new Set(other)).toEqual(new Set([7000]));
    } finally {
        spy.mockRestore();
    }
});

test("SEO-23: independent Pacific Discover window, daily lease, empty and suppressed days, privacy and quotas", async () => {
    await prepare();
    const first = {
        keys: ["2026-12-18"],
        clicks: 1,
        impressions: 2,
        extra: "PRIVATE",
    };
    const second = { keys: ["2026-12-19"], clicks: 2, impressions: 10 };
    let payload: unknown = { rows: [first, second] };
    let scope = host + "/";
    const seen: unknown[] = [];
    const send: typeof fetch = async (input, init) => {
        const url = String(input);
        if (url.endsWith("/token"))
            return Response.json({ access_token: "fixture" });
        if (url.endsWith("/sites"))
            return Response.json({
                siteEntry: [{ siteUrl: scope, permissionLevel: "siteOwner" }],
            });
        if (!url.endsWith("/searchAnalytics/query")) return Response.json({});
        const q = JSON.parse(String(init?.body));
        if (q.type === "web") return Response.json({});
        seen.push(q);
        if (payload === "quota")
            return new Response("PRIVATE", {
                status: 429,
                headers: { "retry-after": "86400" },
            });
        return Response.json(payload);
    };
    const jobs = async () =>
        (
            await site.db
                .prepare(searchJobsSql)
                .all<Record<string, string | number | null>>()
        ).results;
    const panel = async (n: number, l = languages[0]!, connected = true) => {
        const env = runtime(n);
        const app = new Hono<ReaderApp>();
        app.get("/", async (c) => {
            c.set("now", env.CLOCK!);
            return c.html(
                await searchReport(
                    c,
                    l,
                    "2025-01",
                    { language: "de", device: "MOBILE", country: "DEU" },
                    searchHealth(await jobs(), l, env.CLOCK!, connected),
                ),
            );
        });
        const html = await (await app.fetch(new Request(host), env)).text();
        const doc = parseHTML(html).document;
        expect(
            doc.querySelector("[data-search-series]")?.textContent,
        ).not.toContain("25.00%");
        return doc.querySelector("[data-discover-report]")!.textContent!;
    };
    const run = (n: number) => scheduledSearch(runtime(n), secret, send);
    const saved = async () =>
        (await site.db.prepare("SELECT * FROM search_daily ORDER BY day").all())
            .results;
    const g = languages[0]!.growth;
    expect(await panel(0)).toContain(g.discover_off);
    await Promise.all([run(0), run(0)]);
    await run(15);
    expect(seen).toEqual([
        {
            startDate: "2026-11-22",
            endDate: "2026-12-19",
            type: "discover",
            dimensions: ["date"],
            dataState: "final",
            rowLimit: 28,
        },
    ]);
    expect(await saved()).toMatchObject([
        { day: first.keys[0], scope: "discover:" + scope, position: null },
        { day: second.keys[0], scope: "discover:" + scope, position: null },
    ]);
    for (const l of languages) {
        const text = await panel(15, l);
        for (const token of [
            l.growth.discover_scope,
            l.growth.discover_partial,
            "2 / 28",
            "25.00%",
            "50.00%",
            "20.00%",
            "2026-11-22",
            "2026-12-19",
        ])
            expect(text).toContain(token);
        expect(text).not.toContain(l.evidence.position);
        expect(text).not.toContain("PRIVATE");
    }
    expect(await panel(15, languages[0], false)).not.toContain("25.00%");
    const before = await saved();
    payload = "quota";
    const clock = vi.spyOn(Date, "now").mockReturnValue(base + 60 * 60_000);
    try {
        await run(60);
    } finally {
        clock.mockRestore();
    }
    expect((await jobs()).find((r) => r.service === "discover")).toMatchObject({
        state: "quota",
        last_success: runtime().CLOCK,
    });
    expect((await jobs()).find((r) => r.service === "google")?.state).toBe(
        "data",
    );
    expect(await panel(60)).toContain(g.discover_unavailable);
    expect(await panel(60)).toContain("25.00%");
    await run(75);
    expect(seen).toHaveLength(2);
    const day = 1440;
    for (const [i, bad] of [
        null,
        [],
        { error: { message: "PRIVATE" } },
        { rows: null },
        { rows: [first, first] },
        { rows: [{ ...first, keys: ["2026-11-31"] }] },
        { rows: [{ ...first, keys: ["2026-12-18", "PRIVATE"] }] },
        { rows: [{ ...first, clicks: -1 }] },
        { rows: [{ ...first, impressions: 1.5 }] },
    ].entries()) {
        const at = 60 + (i + 1) * day;
        payload = bad;
        await run(at);
        const job = (await jobs()).find((r) => r.service === "discover");
        expect(job).toMatchObject({
            state: "partial",
            attempted_at: runtime(at).CLOCK,
            last_success: runtime().CLOCK,
        });
        expect(await saved()).toEqual(before);
    }
    const at = 60 + 10 * day;
    payload = {};
    await run(at);
    expect(await saved()).toEqual(before);
    expect(await panel(at)).toContain(g.discover_empty);
    expect(await panel(at)).not.toContain("25.00%");
    payload = { rows: [{ ...first, clicks: 0, impressions: 0 }] };
    await run(at + day);
    const zero = await panel(at + day);
    expect(zero).toContain("1 / 28");
    expect(zero).toContain(g.unknown);
    expect(zero).not.toContain("0.00%");
    expect(zero).not.toContain(second.keys[0]);
    scope = "sc-domain:lavbe.com";
    await run(at + day + 15);
    expect(await panel(at + day + 15)).not.toContain(first.keys[0]);
    expect(await panel(at + day + 15)).toContain(g.discover_unavailable);
    expect(
        await site.db
            .prepare("SELECT count(*) n FROM growth_performance")
            .first("n"),
    ).toBe(0);
});

test.each([
    { label: "24 hours", after: "86400", delay: 0, minutes: 1440 },
    { label: "48 hours", after: "172800", delay: 0, minutes: 2880 },
    {
        label: "24 hours from a late response",
        after: "86400",
        delay: 1000,
        minutes: 1455,
    },
    {
        label: "an HTTP date between ticks",
        after: new Date(base + (60 + 2881) * 60_000).toUTCString(),
        delay: 0,
        minutes: 2895,
    },
])(
    "SEO-23: Discover respects Retry-After for $label while the Google account check continues",
    async ({ after, delay, minutes }) => {
        await prepare();
        const clock = vi.spyOn(Date, "now");
        // 08:05 UTC in December is the first scheduled slot of the Pacific day.
        const start = 60;
        const due = start + minutes;
        const calls: string[] = [];
        const read = () =>
            site.db
                .prepare(
                    "SELECT attempted_at,last_success,state,next_at FROM search_sync WHERE service='discover'",
                )
                .first();
        const run = async (n: number) => {
            const env = runtime(n);
            const tick = base + n * 60_000;
            clock.mockReturnValue(tick);
            await scheduledSearch(env, secret, async (input, init) => {
                const url = String(input);
                if (url.endsWith("/token"))
                    return Response.json({ access_token: "fixture" });
                if (url.endsWith("/sites"))
                    return Response.json({
                        siteEntry: [
                            {
                                siteUrl: host + "/",
                                permissionLevel: "siteOwner",
                            },
                        ],
                    });
                if (
                    !url.endsWith("/searchAnalytics/query") ||
                    JSON.parse(String(init?.body)).type !== "discover"
                )
                    return Response.json({});
                calls.push(env.CLOCK!);
                if (calls.length > 1) return Response.json({ rows: [] });
                clock.mockReturnValue(tick + delay);
                return new Response(null, {
                    status: 429,
                    headers: { "Retry-After": after },
                });
            });
        };
        try {
            await run(start);
            const limited = await read();
            expect(limited).toMatchObject({
                attempted_at: runtime(start).CLOCK,
                state: "quota",
                last_success: null,
            });
            // Prove an early tick actually ran, but did not replace the Discover job.
            await run(due - 15);
            expect(
                await site.db
                    .prepare(
                        "SELECT last_success FROM search_sync WHERE service='google'",
                    )
                    .first("last_success"),
            ).toBe(runtime(due - 15).CLOCK);
            expect(calls).toEqual([runtime(start).CLOCK]);
            expect(await read()).toEqual(limited);
            await run(due);
            expect(calls).toEqual([runtime(start).CLOCK, runtime(due).CLOCK]);
            expect(await read()).toMatchObject({
                state: "data",
                attempted_at: runtime(due).CLOCK,
                last_success: runtime(due).CLOCK,
            });
        } finally {
            clock.mockRestore();
        }
    },
);
