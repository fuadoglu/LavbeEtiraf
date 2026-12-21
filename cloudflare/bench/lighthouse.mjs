// Local Miniflare only. Run from a disposable, prebuilt cloudflare/ tree via
// node --import tsx bench/lighthouse.mjs [preflight|baseline|probe|fonts|control|ux]
// Lighthouse and Puppeteer resolve from a separate local installation in LH_MODULES.
// Do not point this harness at a deployed origin. Never persists browser artifacts.
import {
    readFileSync,
    readdirSync,
    existsSync,
    realpathSync,
    mkdtempSync,
    rmSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { gzipSync } from "node:zlib";
import { createRequire } from "node:module";
import { setTimeout as wait } from "node:timers/promises";
import { lab, now } from "../tests/lab.ts";

const mode = process.argv[2] ?? "preflight";
const catalog = JSON.parse(readFileSync(".generated/catalog.json"));
const chrome =
    process.env.CHROME_PATH ||
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const local = createRequire(
    join(realpathSync(process.env.LH_MODULES || "lh-modules"), "_lab.mjs"),
);
const { default: lighthouse } = await import(local.resolve("lighthouse"));
const { default: puppeteer } = await import(local.resolve("puppeteer-core"));
const copies = {
    az: [
        "Sınaq gündəliyindən bir səhifə",
        "Bu mətn yalnız yerli sınaq üçündür. ",
    ],
    en: [
        "One page from a test diary",
        "This example text is for a local rendering test only. ",
    ],
    tr: [
        "Deneme günlüğünden bir sayfa",
        "Bu örnek metin yalnızca yerel test için hazırlanmıştır. ",
    ],
    ja: [
        "テスト日記の一ページ",
        "これは表示を確認するためのローカルテスト用の文章です。",
    ],
    ko: [
        "테스트 일기의 한 페이지",
        "이 글은 화면 표시를 확인하기 위한 로컬 테스트용 예시입니다. ",
    ],
};
const rows = [],
    paths = {};
for (const [locale, [title, text]] of Object.entries(copies)) {
    const categories = Object.keys(
        catalog.languages.find((l) => l.code === locale).categories,
    );
    for (let i = 1; i <= 36; i++) {
        const id = rows.length + 1,
            public_id =
                "00000000-0000-4000-8000-" + id.toString(16).padStart(12, "0");
        const category_key =
            i % 2 ? "family" : categories[(i / 2) % categories.length];
        rows.push({
            public_id,
            locale,
            category_key,
            subtopic: category_key === "family" ? "mother" : null,
            title: title + " " + i,
            body: text.repeat(2 + (i % 5)) + i,
            status: "public",
            author_alias:
                "Lavbe #" + id.toString(16).toUpperCase().padStart(8, "0"),
            published_at: new Date(
                Date.parse(now.replace(" ", "T") + "Z") - i * 60000,
            )
                .toISOString()
                .slice(0, 19)
                .replace("T", " "),
        });
        if (i === 1) {
            paths[locale + "/feed"] = "/" + locale;
            paths[locale + "/category"] = "/" + locale + "/topics/family";
            paths[locale + "/story"] =
                "/" + locale + "/confession/" + public_id;
        }
    }
}
const allow = new Set([
    ...Object.values(paths),
    "/", "/az/write",
    ...Object.keys(copies).map((l) => "/" + l + "/manifest.webmanifest"),
    "/favicon.ico",
    "/offline.html",
    "/offline-copy.json",
    "/sw.js",
    "/robots.txt",
]);
const metrics = {
    ttfb_ms: "server-response-time",
    fcp_ms: "first-contentful-paint",
    lcp_ms: "largest-contentful-paint",
    speed_index_ms: "speed-index",
    cls: "cumulative-layout-shift",
    tbt_ms: "total-blocking-time",
    bytes: "total-byte-weight",
};
const targets = { performance: 98, lcp_ms: 1500, cls: 0.03 };
const round = (v) => Math.round(100000 * v) / 100000;
function assert(test, name) {
    if (!test) {
        const e = Error("lab");
        e.step = name;
        throw e;
    }
}
const host = "127.0.0.1";
let origin = "",
    blocked = 0,
    misses = 0;
async function bridge(mf) {
    const server = createServer(async (req, res) => {
        try {
            assert(
                req.headers.host === new URL(origin).host &&
                    req.socket.remoteAddress === host &&
                    ["GET", "HEAD"].includes(req.method),
                "guard",
            );
            const url = new URL(req.url, origin);
            assert(
                url.origin === origin &&
                    (allow.has(url.pathname) ||
                        /^\/(?:build\/assets|icons)\/[a-zA-Z0-9_./-]+$/.test(
                            url.pathname,
                        )),
                "path",
            );
            const headers = {};
            for (const name of [
                "user-agent",
                "accept",
                "accept-language",
                "sec-purpose",
                "purpose",
                "cookie",
            ])
                if (req.headers[name]) headers[name] = req.headers[name];
            const reply = await mf.dispatchFetch(url.href, {
                headers,
                method: req.method,
                redirect: "manual",
            });
            let bytes = Buffer.from(await reply.arrayBuffer());
            if (reply.status !== 200 && !(url.pathname === "/" && [301,302,307,308].includes(reply.status))) misses++;
            for (const [key, value] of reply.headers)
                if (
                    ![
                        "content-length",
                        "content-encoding",
                        "connection",
                        "transfer-encoding",
                        "set-cookie",
                    ].includes(key)
                )
                    res.setHeader(key, value);
            const cookies = reply.headers.getSetCookie();
            if (cookies.length) res.setHeader("set-cookie", cookies);
            if (
                bytes.length > 256 &&
                /gzip/.test(req.headers["accept-encoding"] ?? "") &&
                /text\/|javascript|json|svg/.test(
                    reply.headers.get("content-type") ?? "",
                )
            ) {
                bytes = gzipSync(bytes, { level: 6 });
                res.setHeader("content-encoding", "gzip");
                res.setHeader("vary", "Accept-Encoding");
            }
            res.setHeader("content-length", bytes.length);
            res.writeHead(reply.status);
            res.end(bytes);
        } catch {
            misses++;
            res.writeHead(403);
            res.end();
        }
    });
    server.listen(0, host);
    await once(server, "listening");
    origin = "http://" + host + ":" + server.address().port;
    return server;
}
async function preflight() {
    const assets = new Set();
    for (const path of Object.values(paths)) {
        const r = await fetch(origin + path, { redirect: "error" });
        const html = await r.text();
        assert(r.ok && html.includes("<main"), "SSR");
        assert(
            html.includes('rel="canonical" href="' + origin + path + '"'),
            "canonical",
        );
        assert(
            !/noindex/i.test(r.headers.get("X-Robots-Tag") || "") &&
                !/<meta\b[^>]*name=["']robots["'][^>]*\bnoindex\b/i.test(html),
            "indexable",
        );
        assert(
            /private/i.test(r.headers.get("Cache-Control")) &&
                /no-store/i.test(r.headers.get("Cache-Control")),
            "privacy",
        );
        assert(
            !/googletagmanager|googlesyndication|adsbygoogle|ca-pub-/.test(
                html,
            ),
            "external",
        );
        for (const match of html.matchAll(
            /(?:src|href)="(\/build\/assets\/[^"]+)"/g,
        ))
            assets.add(match[1]);
    }
    assert(assets.size >= 5, "assets");
    for (const path of assets) {
        const r = await fetch(origin + path, { redirect: "error" });
        assert(
            r.ok &&
                !r.headers.has("set-cookie") &&
                /immutable/.test(r.headers.get("Cache-Control")),
            "asset-cache",
        );
        await r.arrayBuffer();
    }
    assert(!misses, "preflight-requests");
}
async function safePage(context, modify) {
    const page = await context.newPage();
    await page.setRequestInterception(true);
    page.on("request", async (req) => {
        try {
            const url = new URL(req.url());
            const safe =
                url.origin === origin ||
                ["data:", "about:"].includes(url.protocol);
            if (!safe) blocked++;
            if (safe && modify) await modify(req, url);
            if (!req.isInterceptResolutionHandled())
                await (safe ? req.continue() : req.abort());
        } catch {}
    });
    return page;
}
let profile = null;
async function audit(browser, path, device="mobile", warm=false) {
    const context = await browser.createBrowserContext();
    try {
        const page = await safePage(context);
        if(warm) await page.goto(origin+path, {waitUntil:"load"});
        const desktop=device==="desktop";
        const { lhr } = await lighthouse(
            origin + path,
            {
                logLevel: "silent",
                formFactor: device,disableStorageReset:warm,
                ...(desktop ? {screenEmulation:{mobile:false,width:1440,height:900,deviceScaleFactor:1,disabled:false},emulatedUserAgent:await browser.userAgent(),throttling:{rttMs:40,throughputKbps:10240,cpuSlowdownMultiplier:1}}:{}),
                throttlingMethod: "simulate",
                disableFullPageScreenshot: true,
                skipAudits: ["screenshot-thumbnails", "final-screenshot"],
                onlyCategories: ["performance", "accessibility", "seo"],
                output: "json",
            },
            undefined,
            page,
        );
        assert(
            !blocked &&
                !misses &&
                !lhr.runtimeError &&
                (lhr.finalDisplayedUrl === origin + path || (path === "/" && ["/az", "/en"].includes(new URL(lhr.finalDisplayedUrl).pathname) && new URL(lhr.finalDisplayedUrl).origin === origin)) &&
                lhr.configSettings.formFactor === device,
            "audit",
        );
        profile ??= {
            lighthouse: lhr.lighthouseVersion,
            chrome: await browser.version(),
            throttling: lhr.configSettings.throttling,
            screen: lhr.configSettings.screenEmulation,
        };
        const sample = {};
        for (const key of ["performance", "accessibility", "seo"]) {
            const score = lhr.categories[key].score;
            assert(Number.isFinite(score), "score");
            sample[key] = Math.round(score * 100);
        }
        for (const [key, id] of Object.entries(metrics)) {
            const value = lhr.audits[id]?.numericValue;
            assert(Number.isFinite(value), "metric-" + key);
            sample[key] = round(value);
        }
        const resources=lhr.audits["resource-summary"]?.details?.items||[];
        for(const kind of ["stylesheet","script","image"]) sample[kind]=resources.find(r=>r.resourceType===kind)?.transferSize||0;
        if(mode==="ux")sample.requests=lhr.audits["network-requests"].details.items.length;
        sample.long_tasks=lhr.audits["long-tasks"]?.details?.items?.length||0;
        sample.quirks=lhr.audits.doctype?.score===0?1:0;
        sample.labelMismatch=lhr.audits["label-content-name-mismatch"]?.score===0?1:0;
        const reasons = [];
        for (const { id, weight } of lhr.categories.performance.auditRefs) {
            const a = lhr.audits[id];
            if (
                a &&
                ((weight > 0 && a.score !== null && a.score < 1) ||
                    a.metricSavings?.LCP > 0)
            )
                reasons.push(id);
        }
        return { sample, reasons };
    } finally {
        await context.close();
    }
}
function summarize(runs) {
    const columns = Object.keys(runs[0].sample);
    const median = {},
        worst = {},
        reasons = {};
    const good = (k) => ["performance", "seo", "accessibility"].includes(k);
    for (const name of columns) {
        const values = runs.map((r) => r.sample[name]).sort((a, b) => a - b);
        median[name] = values[Math.floor(values.length / 2)];
        worst[name] = good(name) ? values[0] : values.at(-1);
    }
    for (const r of runs)
        for (const name of r.reasons) reasons[name] = (reasons[name] || 0) + 1;
    const below = (values) =>
        Object.keys(targets).filter((k) =>
            good(k) ? values[k] < targets[k] : values[k] > targets[k],
        );
    return {
        median,
        worst,
        misses: { median: below(median), worst: below(worst) },
        diagnostics: reasons,
    };
}
function assetHash() {
    const folder = ".generated/static";
    const digest = createHash("sha256");
    for (const file of readdirSync(folder, {
        recursive: true,
        withFileTypes: true,
    })
        .filter((e) => e.isFile())
        .map((e) => join(e.parentPath, e.name))
        .sort()) {
        digest.update(file).update("\0").update(readFileSync(file));
    }
    return digest.digest("hex");
}
async function main() {
    let env,
        server,
        browser,
        work,
        stage = "validation";
    try {
        assert(
            [
                "preflight",
                "baseline",
                "probe",
                "preview","matrix","ux",
                "fonts",
                "control",
            ].includes(mode) &&
                existsSync(chrome) &&
                !existsSync(".env") &&
                !existsSync(".dev.vars"),
            "guard",
        );
        const entry = ".generated/dist/index.js";
        assert(
            existsSync(entry) && existsSync(".generated/static/build/assets"),
            "worker",
        );
        stage = "seed";
        env = await lab(rows);
        stage = "bridge";
        server = await bridge(env.mf);
        stage = "preflight";
        await preflight();
        console.error(
            "Preflight OK: 15 local pages, 180 public fixtures and immutable versioned assets.",
        );
        if (mode === "preflight") return;
        stage = "chrome";
        work = mkdtempSync(join(tmpdir(), "lavbe-cf09-"));
        browser = await puppeteer.launch({
            executablePath: chrome,
            headless: true,
            userDataDir: join(work, "profile"),
            env: { HOME: work, TMPDIR: work, PATH: process.env.PATH },
            args: [
                "--disable-background-networking",
                "--disable-component-update",
                "--disable-sync",
                "--disable-breakpad",
                "--disable-crash-reporter",
                "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
                "--proxy-server=http://127.0.0.1:1",
                "--proxy-bypass-list=127.0.0.1",
            ],
        });
        const metadata = {
            assets_sha256: assetHash(),
            worker_sha256: createHash("sha256")
                .update(readFileSync(entry))
                .digest("hex"),
            fixture_sha256: createHash("sha256")
                .update(JSON.stringify(rows))
                .digest("hex"),
            transport: "loopback/http1.1/gzip6-text",
            real_user_data: false,
        };
        if (mode === "fonts") {
            stage = "fonts";
            console.log(
                JSON.stringify(
                    { metadata, fonts: await fonts(browser) },
                    null,
                    2,
                ),
            );
            return;
        }
        if (mode === "probe") {
            stage = "attribution";
            console.log(
                JSON.stringify(
                    { metadata, probe: await probe(browser) },
                    null,
                    2,
                ),
            );
            return;
        }
        // The four chronologically affected groups from the first concurrent interval
        // are measured again in isolation. This does not replace the main audit.
        if (mode === "control") {
            for (const key of Object.keys(paths)) {
                if (
                    !["az/feed", "az/category", "az/story", "en/feed"].includes(
                        key,
                    )
                )
                    delete paths[key];
            }
        }
        if(mode==="ux") {
            const pages={},profiles=[];
            for (const device of ["mobile","desktop"]) {
                profile=null;
                for (let i=1;i<=3;i++) for(const path of ["/", "/az",paths["az/story"],"/az/write"]) {
                    stage=device+(path===paths["az/story"]?"/article":path);
                    const r=await audit(browser,path,device);
                    (pages[stage]??=[]).push(r);
                    console.error(stage,i,r.sample.performance);
                }
                profiles.push({device,...profile})
            }
            console.log(JSON.stringify({metadata,profiles,blocked,misses,pages:Object.fromEntries(Object.entries(pages).map(([k,v])=>[k,summarize(v)]))}));
            return;
        }
        if(mode==="matrix") {
            const pages={}, profiles=[];
            for(const device of ["mobile","desktop"]) for(const warm of [false,true]) {
              profile=null;
              for(let n=1;n<=5;n++)for(const name of ["az/feed","en/feed","ko/feed","en/category","en/story"]) {
                stage=device+"/"+(warm?"warm":"cold")+"/"+name;
                const r=await audit(browser,paths[name],device,warm);
                (pages[stage]??=[]).push(r);
                console.error(stage,n,r.sample.lcp_ms,r.sample.quirks);
              }
              profiles.push({device,warm,...profile})
            }
            console.log(JSON.stringify({metadata,profiles,blocked,misses,pages:Object.fromEntries(Object.entries(pages).map(([k,v])=>[k,summarize(v)]))}));
            return;
        }
        const runs = mode === "preview" ? 1 : mode === "control" ? 3 : 5;
        const samples = Object.fromEntries(
            Object.keys(paths).map((k) => [k, []]),
        );
        for (let n = 1; n <= runs; n++) {
            for (const [k, path] of Object.entries(paths)) {
                stage = "audit " + k + " " + n;
                const r = await audit(browser, path);
                samples[k].push(r);
                console.error(
                    stage,
                    r.sample.performance,
                    r.sample.lcp_ms,
                    r.sample.cls,
                );
            }
        }
        assert(!blocked && !misses, "requests");
        console.log(
            JSON.stringify(
                {
                    metadata,
                    profile,
                    runs,
                    targets,
                    external_requests: blocked,
                    failed_requests: misses,
                    pages: Object.fromEntries(
                        Object.entries(samples).map(([k, v]) => [
                            k,
                            summarize(v),
                        ]),
                    ),
                },
                null,
                2,
            ),
        );
    } catch (e) {
        console.error(
            "Local audit failed",
            stage,
            e.step || e.code || "unknown",
            blocked,
            misses,
        );
        process.exitCode = 2;
    } finally {
        if (browser) await browser.close().catch(() => {});
        if (server) {
            server.closeAllConnections();
            await new Promise((r) => server.close(r));
        }
        if (env) await env.mf.dispose();
        if (work)
            rmSync(work, {
                recursive: true,
                force: true,
                maxRetries: 6,
                retryDelay: 200,
            });
    }
}
// A separate deterministic layout probe. Hold local font requests until
// dynamic UI has settled, then observe their release and reserved ad fill.
// This does not contribute to the 75 Lighthouse runs or simulate an auction.
async function probe(browser) {
    const pages = {};
    for (const [key, path] of Object.entries(paths)) {
        const context = await browser.createBrowserContext();
        let release;
        const held = new Promise((resolve) => (release = resolve));
        try {
            const page = await safePage(context, async (req, url) => {
                if (url.pathname.endsWith(".woff2")) await held;
            });
            await page.setViewport({
                width: 412,
                height: 823,
                deviceScaleFactor: 1.75,
                isMobile: true,
                hasTouch: true,
            });
            await page.evaluateOnNewDocument(() => {
                window.phase = "dynamic";
                const label = (node) => {
                    const el = node?.nodeType === 3 ? node.parentElement : node;
                    const k = el?.closest?.("[class]")?.classList?.[0];
                    return k && /^[a-z-]{1,45}$/.test(k) ? k : "unclassified";
                };
                window.shifts = [];
                new PerformanceObserver((list) => {
                    for (const entry of list.getEntries()) {
                        if (!entry.hadRecentInput)
                            window.shifts.push({
                                phase: window.phase,
                                ms: entry.startTime,
                                amount: entry.value,
                                affected: [
                                    ...new Set(
                                        entry.sources.map((src) =>
                                            label(src.node),
                                        ),
                                    ),
                                ],
                            });
                    }
                }).observe({ type: "layout-shift", buffered: true });
                new PerformanceObserver((list) => {
                    for (const e of list.getEntries())
                        window.largest = label(e.element);
                }).observe({
                    type: "largest-contentful-paint",
                    buffered: true,
                });
            });
            await page.goto(origin + path, {
                waitUntil: "domcontentloaded",
                timeout: 25000,
            });
            await page.waitForFunction(
                () =>
                    performance.getEntriesByName("first-contentful-paint")
                        .length > 0,
                { timeout: 5000 },
            );
            await wait(550);
            const before = await page.evaluate(() => {
                window.phase = "fonts";
                return {
                    notice: !!document.querySelector(
                        "[data-cookie-notice][data-ready]",
                    ),
                    fonts: document.fonts.status,
                };
            });
            release();
            await page.evaluate(async () => {
                await document.fonts.ready;
            });
            await wait(200);
            const permitted = !catalog.staff.excludedAds.includes(
                key.split("/")[0],
            );
            let slot = null;
            if (permitted) {
                await page.evaluate(
                    ({ index, story }) => {
                        window.phase = "setup";
                        const anchor = story
                            ? document.querySelector(".confession-text")
                            : document.querySelectorAll(".story-card")[
                                  index - 1
                              ];
                        const sample = document.createElement("aside");
                        sample.className = "confession-ad-slot";
                        const label = document.createElement("span");
                        label.textContent = "Fixture";
                        const unit = document.createElement("ins");
                        unit.className = "adsbygoogle";
                        sample.append(label, unit);
                        anchor.after(sample);
                        sample.scrollIntoView({
                            block: "center",
                            behavior: "instant",
                        });
                    },
                    {
                        index: catalog.staff.feedAfter,
                        story: key.endsWith("story"),
                    },
                );
                await wait(150);
                slot = await page.evaluate(() => {
                    const sample = document.querySelector(
                        ".confession-ad-slot",
                    );
                    window.phase = "ad";
                    const height = sample.getBoundingClientRect().height;
                    const unit = sample.querySelector("ins");
                    unit.dataset.adStatus = "filled";
                    const fill = document.createElement("div");
                    fill.style.height = "100px";
                    fill.textContent = "Synthetic slot";
                    unit.append(fill);
                    return {
                        reserved_px: height,
                        filled_px: sample.getBoundingClientRect().height,
                    };
                });
                await wait(150);
                await page.evaluate(() => {
                    const unit = document.querySelector(
                        ".confession-ad-slot ins",
                    );
                    unit.dataset.adStatus = "unfilled";
                    unit.replaceChildren();
                });
                await wait(120);
            }
            const { shifts, largest, loaded } = await page.evaluate(() => ({
                shifts: window.shifts,
                largest: window.largest,
                loaded: [
                    ...new Set(
                        [...document.fonts]
                            .filter((f) => f.status === "loaded")
                            .map((f) => f.family),
                    ),
                ],
            }));
            const windows = (phase) => {
                const events = shifts.filter((x) => x.phase === phase);
                let first = -1,
                    last = -1,
                    score = 0,
                    peak = 0;
                for (const event of events) {
                    if (
                        first < 0 ||
                        event.ms - first >= 5000 ||
                        event.ms - last >= 1000
                    ) {
                        first = event.ms;
                        score = 0;
                    }
                    score += event.amount;
                    last = event.ms;
                    peak = Math.max(peak, score);
                }
                return {
                    cls: round(peak),
                    affected: [...new Set(events.flatMap((x) => x.affected))],
                };
            };
            pages[key] = {
                fallback: before.fonts === "loading",
                notice_shown: before.notice,
                lcp_group: largest,
                loaded_fonts: loaded,
                dynamic: windows("dynamic"),
                fonts: windows("fonts"),
                ad: permitted ? { ...windows("ad"), ...slot } : null,
            };
            console.error(
                key,
                pages[key].dynamic.cls,
                pages[key].fonts.cls,
                pages[key].ad?.cls ?? "-",
            );
        } finally {
            release();
            await context.close();
        }
    }
    assert(!blocked && !misses, "attribution");
    return {
        profile:
            "412×823 / DPR 1.75 / delayed local fonts / one sample per page",
        pages,
    };
}

// Check whether actual browser glyphs were painted with local faces,
// on both first visit and a second navigation in the same isolated context.
async function fonts(browser) {
    const pages = {};
    for (const [key, path] of Object.entries(paths)) {
        const context = await browser.createBrowserContext();
        try {
            const page = await safePage(context);
            await page.setViewport({
                width: 412,
                height: 823,
                deviceScaleFactor: 1.75,
                isMobile: true,
                hasTouch: true,
            });
            const client = await page.createCDPSession();
            await client.send("DOM.enable");
            await client.send("CSS.enable");
            const results = {};
            for (const visit of ["cold", "warm"]) {
                await page.goto(origin + path, {
                    waitUntil: "load",
                    timeout: 20000,
                });
                await page.evaluate(async () => {
                    await document.fonts.ready;
                });
                await wait(100);
                const root = (
                    await client.send("DOM.getDocument", { depth: 0 })
                ).root;
                const groups = {};
                for (const [group, selector] of Object.entries({
                    display: "h1",
                    reading: key.endsWith("story")
                        ? ".confession-body"
                        : ".story-excerpt",
                    controls: ".primary-nav .nav-link span:last-child",
                })) {
                    const { nodeId } = await client.send("DOM.querySelector", {
                        nodeId: root.nodeId,
                        selector,
                    });
                    if (!nodeId) continue;
                    const glyphs = (
                        await client.send("CSS.getPlatformFontsForNode", {
                            nodeId,
                        })
                    ).fonts;
                    const aggregate = {};
                    for (const face of glyphs) {
                        if (!face.glyphCount) continue;
                        const label = !face.isCustomFont
                            ? "system"
                            : ["Caveat", "Onest", "Source Serif 4"].includes(
                                    face.familyName,
                                )
                              ? face.familyName
                              : "local";
                        aggregate[label] =
                            (aggregate[label] ?? 0) + face.glyphCount;
                    }
                    groups[group] = aggregate;
                }
                results[visit] = groups;
            }
            pages[key] = results;
        } finally {
            await context.close();
        }
    }
    assert(!blocked && !misses, "glyphs");
    return {
        profile:
            "412×823 / DPR 1.75 / loopback, unthrottled / one cold and one warm visit",
        pages,
    };
}

await main();
