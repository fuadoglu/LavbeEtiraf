import { expect, test } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { lab, now, origin } from "./lab";
import { languages } from "../src/data";
const run = promisify(execFile);
const stories = languages.flatMap((l) =>
    Array.from({ length: 6 }, (_, i) => ({
        public_id: randomUUID(),
        title: "Sample " + i,
        body: "Synthetic release assertion " + i,
        locale: l.code,
        category_key: "family",
        subtopic: "mother",
        published_at: now,
        status: "public",
    })),
);
test(
    "the existing release verifier checks all languages and distinguishes an empty locale",
    { timeout: 120000 },
    async () => {
        const { mf, db } = await lab(stories);
        try {
            const base = await mf.ready;
            expect(base.hostname).toBe("127.0.0.1");
            const check = async (empty: boolean) => {
                const result = await run(
                    "python3",
                    [
                        "-B",
                        "../scripts/check_seo_release.py",
                        base.origin,
                        ...(empty ? ["--allow-empty"] : []),
                    ],
                    {
                        env: {
                            PATH: process.env.PATH,
                            NO_PROXY: "*",
                            PYTHONDONTWRITEBYTECODE: "1",
                        },
                        timeout: 55000,
                    },
                );
                expect(result.stdout).toContain("SEO locales passed: 17/17");
                expect(result.stdout).toContain(
                    "Reader feeds with published stories: " +
                        (empty ? 16 : 17) +
                        "/17",
                );
            };
            await check(false);
            await db
                .prepare("UPDATE stories SET status='hidden' WHERE locale=?")
                .bind(languages[0]!.code)
                .run();
            await check(true);
        } finally {
            await mf.dispose();
        }
    },
);
test("private preview is locked on HTML, redirects, manifests, XML, static and errors regardless of request flags", async () => {
    const { mf } = await lab(stories, true, undefined, "private");
    try {
        for (const path of [
            "/",
            "/robots.txt",
            "/az",
            "/sitemap.xml",
            "/sitemap-az-1.xml",
            "/az/topics/family",
            "/az/write",
            "/az/my",
            "/az/manifest.webmanifest",
            "/icons/lavbe-feather.svg",
            "/az/confession/absent",
            "/az?preview=0&INDEX_HEADER_MODE=compare",
        ]) {
            const r = await mf.dispatchFetch(origin + path, {
                redirect: "manual",
                headers: {
                    INDEX_HEADER_MODE: "compare",
                    "X-Robots-Tag": "index, follow",
                    Cookie: "INDEX_HEADER_MODE=compare",
                },
            });
            expect(r.headers.get("x-robots-tag"), path).toContain("noindex");
            expect(r.headers.get("cache-control"), path).toContain("private");
            expect(r.headers.get("cache-control"), path).toContain("no-store");
            if (path === "/robots.txt")
                expect(await r.text()).toContain("Disallow: /");
            if (path === "/az") expect(r.status).toBe(200);
        }
        const remote = await mf.dispatchFetch("https://example.invalid/az", {
            redirect: "manual",
        });
        expect(remote.status).toBe(403);
        expect(remote.headers.get("x-robots-tag")).toContain("noindex");
    } finally {
        await mf.dispose();
    }
});

test(
    "real 50,000 URL first part plus tail over 50,100 visible stories and every landing",
    { timeout: 180000 },
    async () => {
        const { mf, db } = await lab();
        try {
            const l = languages.find((l) => l.code === "az")!;
            const topics = Object.entries(l.categories).flatMap(([cat, data]) =>
                Object.keys(data.subtopics).map((sub) => [cat, sub]),
            );
            const count = 50100,
                routes = new Set([origin + "/az"]);
            for (const [cat, sub] of topics) {
                routes.add(origin + "/az/topics/" + cat);
                routes.add(origin + "/az/topics/" + cat + "/" + sub);
            }
            expect(routes.size).toBe(85);
            const uid = (id: number) =>
                "00000000-0000-4000-8000-" + String(id).padStart(12, "0");
            for (let i = 1; i <= count; i++)
                routes.add(origin + "/az/confession/" + uid(i));
            // Generate all rows inside this test's in-memory D1. Keep batches below
            // statement and bind-size limits, never enumerate any user data.
            const sql = db.prepare(
                "WITH RECURSIVE nums(n) AS (SELECT ? UNION ALL SELECT n+1 FROM nums WHERE n<?), pairs AS MATERIALIZED (SELECT key AS k,json_extract(value,'$[0]') cat,json_extract(value,'$[1]') sub FROM json_each(?)) " +
                    "INSERT INTO stories(id,public_id,locale,category_key,subtopic,status,ever_public,approved,published_at,title,body,folded_title,folded_body,content_hash) " +
                    "SELECT n,printf('00000000-0000-4000-8000-%012d',n),'az',cat,sub,'public',1,1,?,'Synthetic','Body '||n,'synthetic','body '||n,printf('%064x',n) FROM nums JOIN pairs ON pairs.k=(n-1)%?",
            );
            for (let n = 1; n <= count; n += 500)
                await sql
                    .bind(
                        n,
                        Math.min(count, n + 499),
                        JSON.stringify(topics),
                        now,
                        topics.length,
                    )
                    .run();
            const xml = async (path: string) => {
                const r = await mf.dispatchFetch(origin + path, {
                    redirect: "manual",
                });
                expect(r.status).toBe(200);
                const raw = await r.arrayBuffer();
                expect(raw.byteLength).toBeLessThan(50 * 1024 * 1024);
                return new TextDecoder().decode(raw);
            };
            const locations = (s: string) =>
                Array.from(s.matchAll(/<loc>([^<]+)<\/loc>/g), (m) => m[1]);
            expect(locations(await xml("/sitemap.xml"))).toEqual([
                origin + "/sitemap-az-1.xml",
                origin + "/sitemap-az-2.xml",
            ]);
            for (const [part, total] of [
                [1, 50000],
                [2, 185],
            ]) {
                const body = await xml("/sitemap-az-" + part + ".xml");
                expect(body.endsWith("</urlset>")).toBe(true);
                const urls = locations(body);
                expect(urls.length).toBe(total);
                expect(urls.every((url) => routes.delete(url))).toBe(true);
            }
            expect(routes.size).toBe(0);
            expect(
                (await mf.dispatchFetch(origin + "/sitemap-az-3.xml")).status,
            ).toBe(404);
        } finally {
            await mf.dispose();
        }
    },
);

test("new approval and subsequent withdrawal invalidate the old excerpt, search, lastmod and detail together", async () => {
    const sample = stories[0]!,
        base = "/" + languages[0]!.segment,
        detail = base + "/confession/" + sample.public_id;
    const { db, mf } = await lab([
        {
            ...sample,
            body: "BeforeChange",
            published_at: "2026-12-02 11:00:00",
        },
    ]);
    const part = "/sitemap-" + languages[0]!.segment + "-1.xml";
    const token = "t".repeat(43);
    const search = (q: string) =>
        mf.dispatchFetch(origin + base + "/search", {
            method: "POST",
            headers: {
                "Content-Type": "application/x-www-form-urlencoded",
                Origin: origin,
                Cookie: "__Host-lavbe-csrf=" + token,
            },
            body: new URLSearchParams({ q, _token: token }).toString(),
        });
    try {
        expect(await (await mf.dispatchFetch(origin + part)).text()).toContain(
            "<lastmod>2026-12-02T11:00:00+00:00</lastmod>",
        );
        expect(await (await search("BeforeChange")).text()).toContain(detail);
        await db
            .prepare(
                "UPDATE stories SET version=version+1,public_updated_at=?,body='AfterChange',folded_body='afterchange',content_hash='new' WHERE id=1",
            )
            .bind(now)
            .run();
        const page = await (await mf.dispatchFetch(origin + detail)).text();
        expect(page).toContain("AfterChange");
        expect(page).not.toContain("BeforeChange");
        expect(page).toContain("2026-12-02T11:00:00+00:00");
        expect(page).toContain("2026-12-16T12:00:00+00:00");
        expect(await (await mf.dispatchFetch(origin + part)).text()).toContain(
            "<lastmod>2026-12-16T12:00:00+00:00</lastmod>",
        );
        expect(await (await search("BeforeChange")).text()).not.toContain(
            detail,
        );
        expect(await (await search("AfterChange")).text()).toContain(detail);
        await db
            .prepare(
                "UPDATE stories SET status='withdrawn',version=version+1 WHERE id=1",
            )
            .run();
        for (const path of [detail, part])
            expect((await mf.dispatchFetch(origin + path)).status).toBe(404);
        expect(await (await search("AfterChange")).text()).not.toContain(
            detail,
        );
    } finally {
        await mf.dispose();
    }
});
