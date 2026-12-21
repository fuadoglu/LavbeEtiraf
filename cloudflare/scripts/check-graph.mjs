// Explicit, cookie-free release verification. Never follow a discovered URL directly.
import { parseHTML, DOMParser } from "linkedom";
import { readFileSync } from "node:fs";
import { setTimeout as pause } from "node:timers/promises";
const { languages } = JSON.parse(
    readFileSync(new URL("../.generated/catalog.json", import.meta.url)),
);
const origin = process.argv[2];
if (
    !/^https:\/\/[a-z0-9.-]+$/.test(origin ?? "") ||
    new URL(origin).origin !== origin
) {
    console.error(
        "Provide the exact HTTPS origin for an authorized release check",
    );
    process.exit(2);
}
let requests = 0,
    last = 0;
const ok = (condition, code) => {
    if (!condition) throw new Error(code);
};
async function get(path) {
    ok(++requests <= 2500, "request ceiling");
    await pause(Math.max(0, last + 333 - Date.now()));
    last = Date.now();
    const r = await fetch(origin + path, {
        redirect: "manual",
        credentials: "omit",
        signal: AbortSignal.timeout(15000),
        headers: {
            "User-Agent": "Lavbe release verification bot",
            "Sec-Purpose": "prefetch",
            DNT: "1",
        },
    });
    ok(r.status === 200, "HTTP " + r.status);
    const body = await r.text();
    ok(body.length < 4000000, "response ceiling");
    return body;
}
const xmlPaths = async (path) =>
    [
        ...new DOMParser()
            .parseFromString(await get(path), "text/xml")
            .querySelectorAll("loc"),
    ].map((loc) => {
        const url = new URL(loc.textContent);
        ok(
            url.origin === origin && url.href === origin + url.pathname,
            "sitemap boundary",
        );
        return url.pathname;
    });
const decode = async (path, l) => {
    const html = await get(path);
    ok(/^<!doctype html>/i.test(html), "doctype");
    const d = parseHTML(html).document;
    ok(d.documentElement.lang === l.code, "language");
    ok(
        d.querySelector("link[rel=canonical]")?.getAttribute("href") ===
            origin + path,
        "canonical",
    );
    return d;
};
const attr = (d, sel, key = "href") =>
    [...d.querySelectorAll(sel)].map(
        (a) => new URL(a.getAttribute(key), origin).href,
    );
const report = [];
try {
    const index = await xmlPaths("/sitemap.xml");
    for (const l of languages) {
        const root = "/" + l.segment,
            topics = new Set(),
            paths = new Set(),
            seen = new Set(),
            inbound = new Set(),
            edges = new Map(),
            groups = new Map();
        for (const part of index.filter((u) =>
            new RegExp("^/sitemap-" + l.segment + "-[1-9][0-9]*\\.xml$").test(
                u,
            ),
        )) {
            for (const path of await xmlPaths(part)) {
                if (path === root) continue;
                ok(path.startsWith(root + "/"), "locale boundary");
                const rel = path.slice(root.length);
                if (/^\/topics\/[a-z0-9-]+(?:\/[a-z0-9-]+)?$/.test(rel))
                    topics.add(path);
                else {
                    ok(
                        /^\/confession\/[a-f0-9-]{36}$/.test(rel) &&
                            !paths.has(path),
                        "public story path",
                    );
                    paths.add(path);
                }
            }
        }
        const queue = new Set([root]);
        for (const path of queue) {
            const d = await decode(path, l);
            const robots = d.querySelector("meta[name=robots]")?.content ?? "";
            if (path.includes("/topics/") && !path.includes("?"))
                ok(
                    !robots.includes("noindex") === topics.has(path),
                    "eligibility",
                );
            for (const link of attr(d, "a[href],link[rel=next]")) {
                if (
                    !link.startsWith(origin + root + "/") &&
                    !link.startsWith(origin + root + "?")
                )
                    continue;
                const suffix = link.slice((origin + root).length);
                if (/^\/confession\/[a-f0-9-]{36}$/.test(suffix))
                    seen.add(root + suffix);
                if (
                    /^(?:\/topics\/[a-z0-9-]+(?:\/[a-z0-9-]+)?)?(?:\?page=[1-9][0-9]*)?$/.test(
                        suffix,
                    )
                )
                    queue.add(root + suffix);
            }
        }
        ok(
            [...topics].every((p) => queue.has(p)),
            "orphan topic",
        );
        ok(
            paths.size === seen.size && [...paths].every((p) => seen.has(p)),
            "feed and sitemap disagreement",
        );
        for (const path of paths) {
            const d = await decode(path, l);
            const data = JSON.parse(
                d.querySelector('script[type="application/ld+json"]')
                    ?.textContent ?? "null",
            );
            ok(
                data?.["@type"] === "WebPage" &&
                    data.url === origin + path &&
                    data.inLanguage === l.code,
                "schema identity",
            );
            ok(
                data.name === d.querySelector("h1")?.textContent &&
                    data.datePublished ===
                        d
                            .querySelector(".confession-author-meta time")
                            ?.getAttribute("datetime"),
                "schema content",
            );
            ok(
                !d.querySelector("link[hreflang]") &&
                    !d
                        .querySelector("meta[name=robots]")
                        ?.content.includes("noindex"),
                "indexable story",
            );
            const trail = attr(d, ".confession-breadcrumb a");
            ok(
                data.breadcrumb?.["@type"] === "BreadcrumbList" &&
                    JSON.stringify(
                        data.breadcrumb.itemListElement.map((r) => r.item),
                    ) === JSON.stringify([...trail, data.url]),
                "schema trail",
            );
            groups.set(path, trail[1]);
            const links = attr(d, ".recommended-story-link").map((u) =>
                u.slice(origin.length),
            );
            ok(
                links.length <= 3 && new Set(links).size === links.length,
                "duplicate links",
            );
            for (const target of links) {
                ok(
                    target !== path && paths.has(target),
                    "foreign or missing target",
                );
                inbound.add(target);
            }
            edges.set(path, links);
        }
        for (const [p, links] of edges) {
            ok(
                new Set([p, ...links].map((k) => groups.get(k))).size ===
                    links.length + 1,
                "repeated category",
            );
            ok(
                links.length === Math.min(3, new Set(groups.values()).size - 1),
                "missing links",
            );
        }
        const summary = {
            language: l.code,
            stories: paths.size,
            collections: queue.size,
            eligible: topics.size,
            withoutRecommendation: paths.size - inbound.size,
        };
        report.push(summary);
        console.log(JSON.stringify(summary));
    }
    console.log(
        JSON.stringify({ languages: report.length, requests, complete: true }),
    );
} catch (e) {
    const reason = /^(?:[a-z ]+|HTTP \d{3})$/.test(e.message)
        ? e.message
        : "transport or parsing";
    console.error(
        JSON.stringify({
            languages: report.length,
            requests,
            complete: false,
            reason,
        }),
    );
    process.exitCode = 1;
}
