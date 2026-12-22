import { scheduledAnalytics } from "../src/analytics-report";
import { describe, test, expect, afterEach } from "vitest";
import { randomUUID, generateKeyPairSync } from "node:crypto";
import { lab } from "./lab";
import {
    target,
    scheduledSearch,
    property,
    metricRows,
    classify,
} from "../src/search-console";
import {
    authorizeProduction,
    productionOrigin as host,
} from "../src/workspace-runtime";
import type { Bindings } from "../src/data";
import { sqlTime } from "../src/staff-calendar";
import { Hono } from "hono";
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
                .prepare("SELECT count(*) n FROM growth_performance")
                .first("n"),
        ).toBe(2);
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
                .prepare("SELECT state FROM search_sync WHERE service='google'")
                .first("state"),
        ).toBe("quota");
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
                clicks: mode === "short" ? 1 : 0,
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
    mode = "short";
    const later = shift + 17 * 15;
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
            if (q.dimensionFilterGroups) return Response.json({});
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
    test("only the approved stream and events use a separate read scope, with atomic retries and empty windows", async () => {
        await start();
        let result = Response.json({
            ...headers,
            rowCount: 2,
            rows: [row(), row("story_end_visible", "1")],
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
        expect(calls).toHaveLength(6);
        expect(JSON.stringify(await read())).not.toContain("private");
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
