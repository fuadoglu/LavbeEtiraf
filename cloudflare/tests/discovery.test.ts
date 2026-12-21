import { execFileSync } from "node:child_process";
import { expect, test } from "vitest";
import catalog from "../.generated/catalog.json";
import { discoveryRoutes } from "../src/discovery";
import { lab, origin } from "./lab";

const files = catalog.discovery;
const keyPath = "/" + files.sampleKey + ".txt";
const headings = ["/robots.txt", "/ads.txt", keyPath];
const categories = Object.keys(catalog.languages[0]!.categories);
const paths = [
    ...headings,
    ...categories.map((cat) => "/topic/" + cat),
    "/topic/family?sort=new&page=1",
    "/topic/family?sort=new&page=2",
    "/topic/family?sort=popular&page=2",
    "/topic/family?utm_source=spa%20ce&sort=weekly&page=2&ref=%23one",
    "/topic/not-a-category",
    "/topic/family?page=3",
    "/topic/work?page=2",
    ...[
        "page=0",
        "page=01",
        "page=1&page=2",
        "page%5B%5D=1",
        "page=999999999999999999999999",
        "sort=bad",
        "sort%5B%5D=new",
        "sort=popular&%73ort=new",
        "category=work",
        "comments_page=0",
    ].map((query) => "/topic/family?" + query),
];
function reference() {
    // Laravel and D1 consume exactly the same disposable stories. No live host
    // or credentials are accepted by the fixture bootstrap.
    const source = `
import json,sys
sys.path.insert(0,"scripts")
from fixtures import reference, stories
rows=stories()
requests=[dict(id=p,path=p,method='GET',compare=True) for p in json.load(sys.stdin)]
print(json.dumps(dict(rows=rows,expected=reference(requests,rows))))
`;
    return JSON.parse(
        execFileSync("python3", ["-B", "-c", source], {
            encoding: "utf8",
            input: JSON.stringify(paths),
            maxBuffer: 8 * 1024 * 1024,
        }),
    );
}

test("synthetic PHP HTTP contract for root files and legacy links, including impossible pages", async () => {
    const { rows, expected } = reference();
    const { mf, db } = await lab(rows);
    try {
        for (const path of paths) {
            const answer = expected[path];
            const response = await mf.dispatchFetch(origin + path, {
                redirect: "manual",
            });
            expect(response.status, path).toBe(answer.status);
            expect(response.headers.get("Location"), path).toBe(
                answer.location,
            );
            expect(response.headers.get("X-Robots-Tag"), path).toBe(
                answer.robots,
            );
            expect(response.headers.has("Set-Cookie"), path).toBe(false);
            const body = await response.text();
            if (path === "/robots.txt" || path === "/ads.txt") {
                expect(response.headers.get("Content-Type")).toBe(
                    files.textType,
                );
                expect(response.headers.get("Cache-Control")).toBe(
                    answer.cache,
                );
                expect(body).toBe(answer.body);
            } else if (answer.status === 301) {
                expect(response.headers.get("Cache-Control")).toBe(
                    answer.cache,
                );
                expect(response.headers.get("Vary")).toBe(
                    "Cookie, Accept-Language",
                );
            } else {
                expect(response.status).toBe(404);
                // Laravel emits no-cache. The local harness also forbids storage.
                expect(response.headers.get("Cache-Control")).toContain(
                    "no-store",
                );
                expect(body).not.toContain(files.sampleKey);
            }
        }
        for (const language of catalog.languages) {
            const response = await mf.dispatchFetch(
                origin + "/topic/family?sort=weekly&page=2",
                {
                    method: "HEAD",
                    redirect: "manual",
                    headers: { "Accept-Language": language.code },
                },
            );
            expect(response.status).toBe(301);
            expect(response.headers.get("Location")).toBe(
                origin +
                    "/" +
                    language.segment +
                    "/topics/family?sort=weekly&page=2",
            );
            expect(await response.text()).toBe("");
        }
        const topic = async (headers: Record<string, string>, suffix = "") =>
            mf.dispatchFetch(origin + "/topic/family" + suffix, {
                headers,
                redirect: "manual",
            });
        expect(
            (
                await topic({
                    Cookie: "lavbe_locale=pt-br",
                    "Accept-Language": "ja",
                })
            ).headers.get("Location"),
        ).toBe(origin + "/pt-br/topics/family");
        expect(
            (
                await topic({ "Accept-Language": "ja;q=0, az;q=0.9, en;q=0.4" })
            ).headers.get("Location"),
        ).toBe(origin + "/az/topics/family");
        expect(
            (
                await topic({ "CF-IPCountry": "AZ", "Accept-Language": "*" })
            ).headers.get("Location"),
        ).toBe(origin + "/" + catalog.fallback + "/topics/family");
        await db
            .prepare(
                "UPDATE stories SET published_at='2026-11-02 10:00:00' WHERE locale='az' AND status='public'",
            )
            .run();
        const locale = { "Accept-Language": "az" };
        expect((await topic(locale, "?sort=weekly&page=2")).status).toBe(404);
        expect((await topic(locale, "?sort=popular&page=2")).status).toBe(301);
        await db
            .prepare(
                "UPDATE stories SET status='withdrawn' WHERE locale='az' AND status='public'",
            )
            .run();
        expect((await topic(locale, "?page=2")).status).toBe(404);
    } finally {
        await mf.dispose();
    }
});

test("root discovery is private by default despite spoofed browser flags", async () => {
    const { mf } = await lab([], true, undefined, "private");
    try {
        for (const path of headings) {
            const r = await mf.dispatchFetch(
                origin +
                    path +
                    "?INDEX_HEADER_MODE=compare&DISCOVERY_SAMPLE=both",
                {
                    headers: {
                        Cookie: "DISCOVERY_SAMPLE=both",
                        INDEX_HEADER_MODE: "compare",
                        DISCOVERY_SAMPLE: "both",
                    },
                },
            );
            expect(r.status).toBe(path === "/robots.txt" ? 200 : 403);
            expect(r.headers.get("Cache-Control")).toContain("no-store");
            expect(r.headers.get("X-Robots-Tag")).toContain("noindex");
            expect(r.headers.has("Set-Cookie")).toBe(false);
            expect(await r.text()).toBe(
                path === "/robots.txt" ? "User-agent: *\nDisallow: /\n" : "",
            );
        }
    } finally {
        await mf.dispose();
    }
});

test("only exact synthetic verification files are independently selectable in comparison mode", async () => {
    for (const sample of ["key", "ads", "both"] as const) {
        const bindings = {
            LAB: "synthetic",
            INDEX_HEADER_MODE: "compare",
            DISCOVERY_SAMPLE: sample,
        };
        for (const [path, enabled, body, cache] of [
            [
                "/ads.txt",
                sample !== "key",
                "google.com, pub-" +
                    "0".repeat(16) +
                    ", DIRECT, f08c47fec0942fa0\n",
                "no-store, private",
            ],
            [
                keyPath,
                sample !== "ads",
                files.sampleKey,
                "max-age=" + files.keySeconds + ", public",
            ],
        ] as const) {
            const r = await discoveryRoutes.request(
                origin + path,
                {},
                bindings,
            );
            expect(r.status).toBe(enabled ? 200 : 404);
            if (enabled) {
                expect(await r.text()).toBe(body);
                expect(r.headers.get("Content-Type")).toBe(files.textType);
                expect(r.headers.get("X-Content-Type-Options")).toBe("nosniff");
                expect(r.headers.get("Cache-Control")).toBe(cache);
                expect(r.headers.has("Set-Cookie")).toBe(false);
                const head = await discoveryRoutes.request(
                    origin + path,
                    { method: "HEAD" },
                    bindings,
                );
                expect(head.status).toBe(200);
                expect(await head.text()).toBe("");
            }
            expect(
                (
                    await discoveryRoutes.request(
                        "https://example.invalid" + path,
                        {},
                        bindings,
                    )
                ).status,
            ).toBe(403);
            expect(
                (
                    await discoveryRoutes.request(
                        origin + path,
                        {},
                        { ...bindings, LAB: undefined },
                    )
                ).status,
            ).toBe(403);
            expect(
                (
                    await discoveryRoutes.request(
                        origin + path,
                        {},
                        { ...bindings, INDEX_HEADER_MODE: undefined },
                    )
                ).status,
            ).toBe(403);
        }
        for (const wrong of [
            "/different-key.txt",
            keyPath.toUpperCase(),
            keyPath + ".txt",
            "/az" + keyPath,
        ]) {
            expect(
                (await discoveryRoutes.request(origin + wrong, {}, bindings))
                    .status,
            ).toBe(404);
        }
    }
});
