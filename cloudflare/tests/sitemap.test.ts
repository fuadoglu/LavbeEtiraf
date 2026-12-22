import { Hono } from "hono";
import { describe, expect, test } from "vitest";
import catalog from "../.generated/catalog.json";
import { languages, type Bindings } from "../src/data";
import { createSitemapRoutes, sitemapPlan } from "../src/sitemap";
import { lab, origin, now } from "./lab";

const locations = (xml: string) =>
    Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/g), (m) => m[1]);
const story = (id: number, locale = "az", subtopic = "mother") => ({
    public_id: "00000000-0000-4000-8000-" + String(id).padStart(12, "0"),
    locale,
    category_key: "family",
    subtopic,
    status: "public",
    title: "Synthetic story " + id,
    body: "Distinct sample " + id,
    published_at: "2026-12-01 00:00:00",
});
const loc = (path: string) => origin + path;

describe("Sitemap protocol and page boundaries", () => {
    test("50,000 including landings, and no silent loss at a boundary", () => {
        const conf = {
            limit: 70_000,
            reserved: 32,
            batch: 500,
            maxBatch: 1000,
        };
        const full = sitemapPlan(49_968, 32, conf);
        expect(full.parts).toBe(1);
        expect(full.slice(1)).toMatchObject({
            offset: 0,
            size: 49_968,
            landingOffset: 0,
            landingSize: 32,
            batch: 500,
        });
        expect(
            Math.ceil(full.slice(1).size / full.slice(1).readSize) + 2,
        ).toBeLessThanOrEqual(50);
        const spill = sitemapPlan(49_968, 33, conf);
        expect(spill.parts).toBe(2);
        expect(spill.slice(2)).toMatchObject({
            offset: 49_968,
            size: 0,
            landingOffset: 32,
            landingSize: 1,
        });
        const next = sitemapPlan(49_969, 85, conf);
        expect(next.parts).toBe(2);
        expect(next.slice(2)).toMatchObject({
            offset: 49_968,
            size: 1,
            landingOffset: 32,
            landingSize: 53,
        });
        expect(sitemapPlan(0, 0).parts).toBe(0);
    });
    test("every URL occupies exactly one slot, even with small limits or too much reserved space", () => {
        for (const limit of [1, 2, 4, 8, 35, 50_000]) {
            for (const reserved of [0, 1, 2, 32, 100]) {
                for (const [stories, landings] of [
                    [0, 0],
                    [1, 1],
                    [6, 8],
                    [36, 3],
                    [7, 85],
                    [102, 55],
                ]) {
                    const plan = sitemapPlan(stories, landings, {
                        limit,
                        reserved,
                        batch: 17,
                        maxBatch: 2,
                    });
                    let found = 0,
                        placed = 0;
                    for (let p = 1; p <= plan.parts; p++) {
                        const v = plan.slice(p);
                        expect(v.batch).toBe(2);
                        expect(v.size + v.landingSize).toBeGreaterThan(0);
                        expect(v.size + v.landingSize).toBeLessThanOrEqual(
                            limit,
                        );
                        expect(v.offset).toBe(found);
                        if (v.landingSize > 0)
                            expect(v.landingOffset).toBe(placed);
                        found += v.size;
                        placed += v.landingSize;
                    }
                    expect([found, placed]).toEqual([stories, landings]);
                }
            }
        }
    });
});

describe("Local D1 sitemap HTTP responses", () => {
    test("advertises only canonical parts, with reciprocal localized alternates and the approved lastmod", async () => {
        const minimum = Math.max(catalog.categoryMin, catalog.subMin);
        const fixtures = languages.flatMap(({ code }, i) =>
            Array.from({ length: minimum }, (_, j) =>
                story(1 + i * minimum + j, code),
            ),
        );
        const { db, mf } = await lab(fixtures);
        try {
            await db
                .prepare("UPDATE stories SET public_updated_at=? WHERE id=1")
                .bind(now)
                .run();
            const index = await mf.dispatchFetch(loc("/sitemap.xml"));
            expect(index.status).toBe(200);
            expect(index.headers.get("Cache-Control")).toBe(
                "must-revalidate, no-cache, public",
            );
            expect(index.headers.get("Content-Type")).toBe(
                "application/xml; charset=UTF-8",
            );
            expect(index.headers.has("Set-Cookie")).toBe(false);
            const indexXML = await index.text();
            expect(locations(indexXML)).toEqual(
                languages.map((l) => loc("/sitemap-" + l.segment + "-1.xml")),
            );
            expect(languages).toHaveLength(17);
            for (const [i, l] of languages.entries()) {
                const response = await mf.dispatchFetch(
                    loc("/sitemap-" + l.segment + "-1.xml?utm_source=ignored"),
                );
                expect(response.status).toBe(200);
                expect(response.headers.get("Cache-Control")).toBe(
                    "must-revalidate, no-cache, public",
                );
                expect(response.headers.has("Set-Cookie")).toBe(false);
                const xml = await response.text();
                expect(xml.includes("ignored")).toBe(false);
                const home = loc("/" + l.segment);
                expect(locations(xml)).toEqual([
                    home,
                    home + "/topics/family",
                    home + "/topics/family/mother",
                    ...fixtures
                        .slice(i * minimum, (i + 1) * minimum)
                        .map((v) => home + "/confession/" + v.public_id),
                ]);
                const entries = xml
                    .split("<url>")
                    .slice(1)
                    .map((v) => v.split("</url>")[0]!);
                for (const [n, path] of [
                    "",
                    "/topics/family",
                    "/topics/family/mother",
                ].entries()) {
                    const expectLinks = languages.map((a) => [
                        a.code,
                        loc("/" + a.segment + path),
                    ]);
                    const fallback = languages.find(
                        (a) => a.code === catalog.fallback,
                    )!;
                    expectLinks.push([
                        "x-default",
                        loc("/" + fallback.segment + path),
                    ]);
                    expect(
                        [
                            ...entries[n]!.matchAll(
                                /hreflang="([^"]+)" href="([^"]+)"/g,
                            ),
                        ].map((v) => [v[1], v[2]]),
                    ).toEqual(expectLinks);
                }
                expect(
                    entries.slice(3).every((v) => !v.includes("hreflang")),
                ).toBe(true);
                expect(entries[3]).toContain(
                    i === 0
                        ? "<lastmod>2026-12-16T12:00:00+00:00</lastmod>"
                        : "<lastmod>2026-12-01T00:00:00+00:00</lastmod>",
                );
            }
        } finally {
            await mf.dispose();
        }
    });
    test("withdrawal invalidates alternate links, distinct text gates and legacy empty aliases immediately", async () => {
        const original = story(1);
        const repeated = Array.from(
            { length: catalog.categoryMin },
            (_, i) => ({ ...story(i + 1), body: original.body }),
        );
        const excluded = [
            { ...story(100), status: "hidden" },
            { ...story(101), status: "withdrawn" },
            { ...story(102), status: "unpublished" },
            { ...story(103), status: "deleted" },
            { ...story(104), published_at: "2030-01-01 00:00:00" },
            story(105),
            story(106),
        ];
        const { mf, db } = await lab([...repeated, ...excluded]);
        const get = (path: string) =>
            mf.dispatchFetch(loc(path), { redirect: "manual" });
        try {
            await db.batch([
                db
                    .prepare("UPDATE stories SET approved=0 WHERE public_id=?")
                    .bind(story(105).public_id),
                db
                    .prepare(
                        "UPDATE stories SET deleted_at=? WHERE public_id=?",
                    )
                    .bind(now, story(106).public_id),
            ]);
            const canonical = await (await get("/sitemap-az-1.xml")).text();
            expect(locations(canonical)).toEqual([
                loc("/az"),
                ...repeated.map((v) => loc("/az/confession/" + v.public_id)),
            ]);
            expect(canonical.includes("x-default")).toBe(false);
            for (const path of ["/az/sitemap.xml", "/az/sitemap-1.xml"]) {
                expect(await (await get(path)).text()).toBe(canonical);
            }
            for (const path of [
                "/sitemap-az-0.xml",
                "/sitemap-az-02.xml",
                "/az/sitemap-00.xml",
                "/sitemap-az-2.xml",
                "/az/sitemap-2.xml",
                "/sitemap-pt-br-999999999999999999999999.xml",
                "/sitemap-xx-1.xml",
                "/xx/sitemap.xml",
                "/sitemap-az--1.xml",
            ]) {
                expect((await get(path)).status, path).toBe(404);
            }
            await db
                .prepare("UPDATE stories SET status='withdrawn' WHERE id<=?")
                .bind(repeated.length)
                .run();
            expect(locations(await (await get("/sitemap.xml")).text())).toEqual(
                [],
            );
            expect((await get("/sitemap-az-1.xml")).status).toBe(404);
            for (const path of ["/az/sitemap.xml", "/az/sitemap-1.xml"]) {
                const empty = await get(path);
                expect(empty.status).toBe(200);
                expect(await empty.text()).toContain("></urlset>");
            }
        } finally {
            await mf.dispose();
        }
    });
    test("small actual D1 pages spill landing links in menu order and keep stable story offsets", async () => {
        const family = Object.keys(languages[0]!.categories.family!.subtopics);
        const samples = family
            .slice()
            .reverse()
            .flatMap((key, i) =>
                Array.from({ length: 5 }, (_, j) =>
                    story(i * 5 + j + 1, "az", key),
                ),
            );
        const { mf, db } = await lab(samples);
        const server = new Hono<{
            Bindings: Bindings;
            Variables: { now: string };
        }>();
        server.use("*", async (c, next) => {
            c.set("now", now);
            await next();
        });
        server.route(
            "/",
            createSitemapRoutes({
                limit: 9,
                reserved: 1,
                batch: 2,
                maxBatch: 2,
            }),
        );
        const get = (path: string) => server.request(loc(path), {}, { DB: db });
        try {
            const links = locations(await (await get("/sitemap.xml")).text());
            expect(links).toEqual(
                [1, 2, 3, 4, 5].map((n) => loc("/sitemap-az-" + n + ".xml")),
            );
            const expectedLandings = [
                loc("/az"),
                loc("/az/topics/family"),
                ...family.map((s) => loc("/az/topics/family/" + s)),
            ];
            const landings: string[] = [],
                stories: string[] = [];
            for (let i = 1; i <= links.length; i++) {
                const xml = await (
                    await get("/sitemap-az-" + i + ".xml")
                ).text();
                expect(
                    await (await get("/az/sitemap-" + i + ".xml")).text(),
                ).toBe(xml);
                const batch = locations(xml);
                expect(batch.length).toBeLessThanOrEqual(9);
                landings.push(
                    ...batch.filter((url) => !url.includes("/confession/")),
                );
                stories.push(
                    ...batch.filter((url) => url.includes("/confession/")),
                );
            }
            expect(landings).toEqual(expectedLandings);
            expect(stories).toEqual(
                samples.map((s) => loc("/az/confession/" + s.public_id)),
            );
            expect((await get("/sitemap-az-6.xml")).status).toBe(404);
        } finally {
            await mf.dispose();
        }
    });
    test("more than 1,000 entries and compatibility views with zero-padded BIGINT keys stream without gaps", async () => {
        const { mf, db } = await lab();
        try {
            // Reproduce import/public.sql's text ID representation. Consecutive
            // values exceed the safe JavaScript integer range at both cursors.
            await db
                .prepare("ALTER TABLE stories RENAME TO synthetic_stories")
                .run();
            await db
                .prepare(
                    "CREATE VIEW stories AS SELECT substr('00000000000000000000' || (9007199254740992+id),-20) AS id,public_id,locale,category_key,subtopic,content_hash,status,approved,ever_public,public_revision,title,body,author_display_name,deleted_at,published_at,public_updated_at FROM synthetic_stories",
                )
                .run();
            await db
                .prepare(
                    "WITH RECURSIVE sequence(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM sequence WHERE n<1003) INSERT INTO synthetic_stories(public_id,locale,category_key,status,approved,ever_public,published_at,title,body,folded_title,folded_body,content_hash) SELECT 'test-'||n,'az','family','public',1,1,'2026-12-01 00:00:00','x','x','x','x','same' FROM sequence",
                )
                .run();
            const res = await mf.dispatchFetch(loc("/sitemap-az-1.xml"));
            expect(res.status).toBe(200);
            const list = locations(await res.text());
            expect(list.length).toBe(1004);
            expect(
                list.every(
                    (v, i) =>
                        v === loc(i === 0 ? "/az" : "/az/confession/test-" + i),
                ),
            ).toBe(true);
        } finally {
            await mf.dispose();
        }
    });
});

test("locale probes preserve distinct hashes, reciprocal alternates and immediate withdrawal with sparse keys", async () => {
    const rows = ["az", "en"].flatMap((l, i) =>
        Array.from({ length: catalog.subMin }, (_, j) =>
            story(i * 100 + j + 1, l),
        ),
    );
    const { db, mf } = await lab(rows);
    try {
        const load = async (path: string) => {
            const response = await mf.dispatchFetch(origin + path);
            expect(response.status).toBe(200);
            return response.text();
        };
        const shard = "/sitemap-az-1.xml";
        // A high key forces the exact-count fallback without adding a
        // second shard. Foreign keys stay valid on this flat fixture.
        await db.prepare("UPDATE stories SET id=1000000 WHERE id=1").run();
        const expected = origin + "/en/topics/family/mother";
        expect(await load(shard)).toContain(expected);
        await db
            .prepare(
                "UPDATE stories SET content_hash=(SELECT content_hash FROM stories WHERE public_id=?) WHERE public_id=?",
            )
            .bind(story(101).public_id, story(102).public_id)
            .run();
        const changed = await load(shard);
        expect(changed).not.toContain(expected);
        expect(changed).toContain(origin + "/az/topics/family/mother");
        await db
            .prepare("UPDATE stories SET status='withdrawn' WHERE locale='en'")
            .run();
        expect(await load("/sitemap.xml")).not.toContain("/sitemap-en-1.xml");
        expect(await load(shard)).not.toContain('hreflang="en"');
    } finally {
        await mf.dispose();
    }
});
