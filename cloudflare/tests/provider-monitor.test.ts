import { describe, test, expect, afterEach } from "vitest";
import { randomUUID, generateKeyPairSync } from "node:crypto";
import { lab } from "./lab";
import {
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
function runtime(offset = 0) {
    const env: Bindings = {
        DB: site.db,
        PRODUCTION: true,
        CLOCK: sqlTime(base + offset * 60000),
        PUBLIC_ANALYTICS: true,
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
            expect(init?.redirect).toBe("error");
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
                        keys: ["2026-12-17", "MOBILE", "azE"],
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
                .prepare("SELECT state FROM search_sync")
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
                .prepare("SELECT state FROM search_sync")
                .first("state"),
        ).toBe("quota");
        await scheduledSearch(
            runtime(24 * 60 + 15),
            secret,
            async () => new Response(null, { status: 403 }),
        );
        expect(
            await site.db
                .prepare("SELECT state FROM search_sync")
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
