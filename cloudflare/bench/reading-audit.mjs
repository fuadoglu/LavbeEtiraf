// Synthetic fixtures on loopback only. Run from cloudflare/ after npm run build.
// No trace, session, recovery code, raw request body or external provider is recorded.
import { lab } from "../tests/lab.ts";
import { chromium, webkit, firefox } from "@playwright/test";
import { existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { resolve } from "node:path";
const dir = resolve(process.env.UX_OUTPUT || ".generated/ux");
mkdirSync(dir, { recursive: true });
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const mode = process.argv[2] || "check";
assert.ok(["probe", "check", "flow", "matrix", "locales", "a11y", "measure", "stress"].includes(mode));
const languages = JSON.parse(readFileSync(".generated/catalog.json", "utf8")).languages;
const stories = JSON.parse(
    execFileSync(
        "python3",
        [
            "-B",
            "-c",
            'import sys;sys.path.insert(0,"scripts");from fixtures import stories,json;print(json.dumps(stories()))',
        ],
        { encoding: "utf8" },
    ),
).filter((r) => r.published_at === "2026-12-15 10:00:00");
for (const [i, s] of stories.entries()) {
    s.title = "Bir məktubun xatirəsi " + (i + 1);
    s.body =
        "Axşam köhnə dəftərimi açdım. Arasında illər əvvəl yazdığım balaca bir məktub vardı. Bu, yalnız sınaq üçün hazırlanmış bir mətndir. " +
        (i + 1);
}
function story(code = "az") {
    return "/" + code.toLowerCase() + "/confession/" + stories.find((s) => s.locale === code).public_id;
}
const report = {};
const store = () => writeFileSync(resolve(dir, mode + ".json"), JSON.stringify(report, null, 2));
const width390 = { width: 390, height: 844 };
const original = "a".repeat(5977) + "Z".repeat(22),
    insert = "B".repeat(23);
async function run() {
    const tls = process.env.UX_BROWSER === "webkit" && ["check", "flow"].includes(mode);
    const { mf } = await lab(stories, true, undefined, "compare", undefined, undefined, undefined, tls);
    const origin = (await mf.ready).origin;
    assert.equal(new URL(origin).hostname, "127.0.0.1");
    const browserType = process.env.UX_BROWSER || "chromium";
    const b = await { webkit, firefox, chromium }[browserType].launch(
        browserType === "chromium" && existsSync(chrome) ? { executablePath: chrome } : {},
    );
    try {
        const open = async (js = true, viewport = width390) => {
            const p = await b.newPage({
                viewport,
                javaScriptEnabled: js,
                serviceWorkers: "block",
                ignoreHTTPSErrors: tls,
                locale: "az",
                colorScheme: "light",
                timezoneId: "Asia/Baku",
            });
            if (!js) noScript.add(p);
            p.setDefaultTimeout(18000);
            p.on("dialog", (d) => d.accept());
            await p.route("**/*", (r) =>
                r
                    .request()
                    .url()
                    .startsWith(origin + "/")
                    ? r.continue()
                    : r.abort(),
            );
            return p;
        };
        const noScript = new WeakSet();
        const settle = async (p) => {
            if (!noScript.has(p))
                await p.evaluate(async () => {
                    await document.fonts.ready;
                    document.body.getBoundingClientRect();
                });
        };
        const goto = async (p, path) => {
            const r = await p.goto(origin + path, { timeout: 30000 });
            assert.equal(r.status(), path.includes("unknown") ? 404 : 200, path);
            await settle(p);
        };
        if (mode === "probe" || mode === "check") {
            for (const js of [true, false]) {
                console.log("writing", js);
                const p = await open(js);
                await goto(p, "/az/write");
                const body = p.locator("#body"),
                    title = p.locator("#title");
                await body.fill("x".repeat(48));
                await title.fill("a".repeat(17));
                await body.focus();
                await body.evaluate((el) => el.setSelectionRange(7, 13));
                let loads = 0;
                p.on("request", (r) => {
                    if (r.isNavigationRequest()) loads++;
                });
                await p.locator(".nav-write").click();
                await body.waitFor();
                await settle(p);
                report[js ? "write" : "noScript"] = {
                    body: (await body.inputValue()).length,
                    title: (await title.inputValue()).length,
                    loads,
                    selection: await body.evaluate((el) => [el.selectionStart, el.selectionEnd]),
                };
                await p.close();
            }
            if (process.env.UX_STRICT)
                for (const item of [report.write, report.noScript]) assert.deepEqual(item.selection, [7, 13]);
            const p = await open();
            await goto(p, "/az/write");
            const body = p.locator("#body");
            // Seed the initial value outside the editor's undo group, like a restored draft.
            await body.evaluate((n, text) => {
                n.value = text;
                n.focus();
                n.setSelectionRange(0, 0);
            }, original);
            await p.keyboard.insertText(insert);
            report.limit = {
                exact: (await body.inputValue()) === insert + original,
                length: (await body.inputValue()).length,
                ending: (await body.inputValue()).endsWith("Z".repeat(22)),
                caret: await body.evaluate((el) => el.selectionStart),
                invalid: await body.evaluate((el) => !el.validity.valid),
                reported: await p.locator("[data-character-count]").innerText(),
            };
            await p.keyboard.press("ControlOrMeta+z");
            report.undo = (await body.inputValue()) === original;
            await p.close();
            store();
            console.log(report);
            assert.deepEqual(
                [
                    report.write.loads,
                    report.noScript.loads,
                    report.write.body,
                    report.noScript.body,
                    report.write.title,
                    report.noScript.title,
                    report.limit.length,
                    report.limit.exact,
                    report.limit.invalid,
                    report.undo,
                ],
                [0, 0, 48, 48, 17, 17, 6022, true, true, true],
            );
        }
        if (mode === "matrix" || mode === "locales") {
            const sizes = [
                [320, 568],
                [360, 640],
                [390, 844],
                [402, 874],
                [430, 932],
                [768, 1024],
                [1024, 768],
                [1366, 768],
                [1440, 900],
            ];
            const extra = [
                [844, 390],
                ...[600, 601, 760, 761, 840, 841, 900, 901, 1023, 1024].map((w) => [w, 780]),
            ];
            const routes = languages.map((l) => [l.segment, "/" + l.segment]);
            routes.push(
                ["detail", story()],
                ["write", "/az/write"],
                ["topic", "/az/topics/family"],
                ["search", "/az/search"],
                ["my", "/az/my"],
                ["supported", "/az/supported"],
            );
            if (mode === "locales") {
                routes.length = 0;
                for (const l of languages)
                    for (const suffix of [
                        "write",
                        "search",
                        "topics/family",
                        "story",
                        "supported",
                        "legal/cookies",
                        "unknown",
                        "offline.html",
                    ]) {
                        routes.push([
                            l.segment + "-" + suffix.replace("/", "-"),
                            suffix === "story"
                                ? story(l.code)
                                : suffix === "offline.html"
                                  ? "/offline.html?locale=" + l.segment
                                  : "/" + l.segment + "/" + suffix,
                        ]);
                    }
            }
            report.rows = [];
            for (const theme of mode === "matrix" ? ["light", "dark"] : ["light"]) {
                const p = await open();
                await p.emulateMedia({
                    colorScheme: theme,
                    reducedMotion: "reduce",
                });
                await p.addInitScript(() => {
                    localStorage.removeItem("lavbe-cookie-notice-until");
                });
                for (const [name, path] of routes) {
                    await goto(p, path);
                    if (mode === "locales") {
                        const expected = languages.find((l) => name.startsWith(l.segment + "-"));
                        await p.waitForFunction(
                            (code) => document.documentElement.lang.toLowerCase() === code.toLowerCase(),
                            expected.code,
                        );
                        if (name.endsWith("-write")) {
                            await p.click(".language-button");
                            await p.waitForFunction(() => document.activeElement?.id === "locale-search");
                            assert.equal(await p.locator("[data-language-option]").count(), 17);
                            await p.keyboard.press("Escape");
                            assert.ok((await p.getAttribute("#body", "data-over")).includes(":count"));
                        }
                        if (name.endsWith("-story"))
                            assert.equal(
                                await p.locator(".comment-jump").count(),
                                await p.locator("#comment-body-new").count(),
                            );
                    }
                    for (const [width, height] of mode === "matrix"
                        ? [...sizes, ...(["az", "de", "ru", "write", "detail"].includes(name) ? extra : [])]
                        : [sizes[0], sizes[2], sizes.at(-1)]) {
                        await p.setViewportSize({ width, height });
                        if (!path.includes("offline"))
                            await p.waitForFunction(
                                () =>
                                    document.querySelectorAll('link[rel="stylesheet"]').length > 0 &&
                                    [...document.querySelectorAll('link[rel="stylesheet"]')].every(
                                        (link) => link.sheet,
                                    ),
                            );
                        await settle(p);
                        const m = await p.evaluate(async () => {
                            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                            const [el] = [(sel) => document.querySelector(sel)];
                            const [box] = [
                                (sel) => {
                                    const node = el(sel);
                                    if (!node || !node.getClientRects().length) return null;
                                    const { x, y, width, height } = node.getBoundingClientRect();
                                    return [x, y, width, height].map(Math.round);
                                },
                            ];
                            const nav = box(".nav-write"),
                                notice = box("[data-cookie-notice]"),
                                text = box(".story-excerpt"),
                                card = box(".story-card");
                            const navY =
                                getComputedStyle(el(".primary-nav") || document.body).position === "fixed"
                                    ? (box(".primary-nav")?.[1] ?? innerHeight)
                                    : innerHeight;
                            const cutoff = Math.min(innerHeight, navY, notice?.[1] ?? Infinity);
                            const ink = el(".story-excerpt");
                            let lines = null;
                            if (text && ink) {
                                const range = document.createRange();
                                range.selectNodeContents(ink);
                                lines = new Set(
                                    [...range.getClientRects()]
                                        .filter(
                                            (rect) =>
                                                rect.bottom <= Math.min(cutoff, text[1] + text[3] + 1) &&
                                                rect.top >= text[1] - 1,
                                        )
                                        .map((rect) => Math.round(rect.top)),
                                ).size;
                            }
                            const broken = [];
                            for (const span of document.querySelectorAll(
                                ".primary-nav .nav-link span, .header-write span",
                            )) {
                                if (!span.getClientRects().length) continue;
                                const walker = document.createTreeWalker(span, NodeFilter.SHOW_TEXT);
                                while (walker.nextNode()) {
                                    const node = walker.currentNode;
                                    for (const w of node.textContent.matchAll(/\p{L}[\p{L}\p{M}]*/gu)) {
                                        const r = document.createRange();
                                        r.setStart(node, w.index);
                                        r.setEnd(node, w.index + w[0].length);
                                        if (
                                            new Set([...r.getClientRects()].map((x) => Math.round(x.top)))
                                                .size > 1
                                        )
                                            broken.push(w[0]);
                                    }
                                }
                            }
                            return {
                                over: document.documentElement.scrollWidth - innerWidth,
                                broken,
                                nav,
                                notice,
                                lines,
                                card,
                                body: box("#body"),
                                submit: box(".confession-write-form button[type=submit]"),
                                mode: document.documentElement.dataset.theme,
                                lang: document.documentElement.lang,
                            };
                        });
                        report.rows.push({ name, width, height, theme, ...m });
                        if (
                            mode === "matrix" &&
                            [
                                "az",
                                "ru",
                                "de",
                                "write",
                                "detail",
                                "my",
                                "supported",
                                "search",
                                "topic",
                            ].includes(name) &&
                            [320, 390, 1440].includes(width)
                        ) {
                            await p.screenshot({
                                path: resolve(dir, [name, width, theme].join("-") + ".png"),
                                animations: "disabled",
                            });
                        }
                    }
                    store();
                }
                await p.close();
            }
            const failures = report.rows.filter((r) => r.over > 0 || r.broken.length);
            console.log(
                report.rows.length,
                "cases",
                failures.length,
                "exceptions",
                failures.slice(0, 8).map((r) => [r.name, r.width, r.broken, r.over]),
            );
            if (process.env.UX_STRICT) {
                assert.equal(failures.length, 0);
                for (const r of report.rows) {
                    if (mode === "matrix" && r.name === "az" && r.width === 390) assert.ok(r.card[1] <= 240);
                    if (r.name === "az" && r.width === 320) {
                        assert.ok(r.lines >= 2);
                        assert.ok(r.notice[3] <= r.height / 2);
                    }
                    if (r.name === "write" && r.width === 390) {
                        assert.ok(r.body[1] <= 250);
                        assert.ok(r.submit[1] <= 1450);
                    }
                    if (r.nav) assert.ok(r.nav[3] >= 44);
                }
            }
        }

        if (mode === "stress") {
            report.viewport = [];
            for (const [width, height] of [
                [320, 568],
                [600, 740],
                [601, 740],
                [760, 740],
                [768, 1024],
                [1440, 900],
            ]) {
                const p = await open(true, { width, height });
                await p.route(/\.woff2?(\?.*)?$/, (r) => r.abort());
                await goto(p, "/de/write");
                const a = p.locator(".header-write:visible,.nav-write:visible");
                const b = p.locator("#body");
                await b.fill(original);
                await p.check("[data-draft-opt-in]");
                await b.evaluate((n) => n.setSelectionRange(8, 16));
                const old = await p.evaluate(() => history.length);
                await a.focus();
                await a.press("Enter");
                assert.equal(await b.inputValue(), original);
                assert.deepEqual(await b.evaluate((n) => [n.selectionStart, n.selectionEnd]), [8, 16]);
                assert.equal(await p.evaluate(() => history.length), old);
                await p.locator("[data-theme-toggle]").click();
                assert.equal(await b.inputValue(), original);
                await p.reload();
                await b.waitFor();
                await p.waitForFunction(() => document.querySelector("#body").value.length === 5999);
                await p.locator(".language-button").click();
                await p.locator("[data-language-option]").last().scrollIntoViewIfNeeded();
                const top = await p.locator("[data-language-option]").last().boundingBox();
                assert.ok(top.y >= 0 && top.y + top.height <= height + 1);
                await p.keyboard.press("Escape");
                const m = await p.evaluate(() => ({
                    over: document.documentElement.scrollWidth - innerWidth,
                    nav: getComputedStyle(document.querySelector(".primary-nav")).position,
                    language: !!document.querySelector(".language-current-name").getClientRects().length,
                }));
                assert.equal(m.nav === "fixed", width <= 600);
                assert.equal(m.language, width > 840);
                assert.equal(m.over, 0);
                report.viewport.push({ width, ...m });
                await p.close();
            }
            for (const js of [true, false]) {
                const p = await open(js);
                await goto(p, "/az/write");
                await p.fill("#body", insert + original);
                await p.fill("#title", "Nümunə");
                await p.check("#age_confirmed");
                if (!js) {
                    const [response] = await Promise.all([
                        p.waitForResponse((r) => r.request().method() === "POST"),
                        p.click(".confession-write-form button[type=submit]"),
                    ]);
                    assert.equal(response.status(), 302);
                    await p.waitForLoadState();
                    assert.equal(await p.inputValue("#body"), insert + original);
                    assert.equal(await p.getAttribute("#body", "aria-invalid"), "true");
                } else {
                    await p.fill("#body", original);
                    await p.click(".header-search");
                    await p.click(".leave-editor button:last-child");
                    await p.waitForURL("**/az/search");
                    await p.goBack();
                    await p.waitForURL("**/az/write");
                    const back = await p.inputValue("#body");
                    report.back = back === original ? "preserved" : back ? "other" : "fresh";
                }
                await p.close();
            }
            for (const choice of ["accept_all", "decline_all", "dismiss"]) {
                const p = await open();
                const external = [];
                p.on("request", (r) => {
                    if (!r.url().startsWith(origin + "/")) external.push(r.resourceType());
                });
                await goto(p, "/az?sort=popular");
                const banner = p.locator("[data-cookie-notice]");
                const options = banner.locator("details.reader-notice-options");
                assert.equal(await options.getAttribute("open"), null);
                assert.ok(await banner.locator('a[href="/az/legal/cookies#cookie-choices"]').isVisible());
                assert.equal(await options.locator("form").isVisible(), false);
                if (choice !== "dismiss") {
                    await options.locator("summary").click();
                    const buttons = await options
                        .locator("button[type=submit]")
                        .evaluateAll((list) => list.map((n) => [n.offsetWidth, n.offsetHeight]));
                    assert.equal(buttons.length, 2);
                    assert.ok(buttons[0].every((v, i) => v >= 44 && Math.abs(v - buttons[1][i]) <= 1));
                }
                await banner
                    .locator(choice === "dismiss" ? "[data-dismiss-notice]" : "[value=" + choice + "]")
                    .click();
                await banner.waitFor({ state: "detached" });
                await p.waitForLoadState();
                assert.equal(new URL(p.url()).searchParams.get("sort"), "popular");
                assert.equal(external.length, 0);
                if (choice === "dismiss")
                    assert.ok(
                        !(await p.context().cookies()).some((c) => /consent|analytics|ads|reads/.test(c.name)),
                    );
                await p.close();
            }
            for (const draft of ["", "Yarımçıq rəy"]) {
                const p = await open();
                await goto(p, story());
                const comment = p.locator("#comment-body-new");
                if (draft) await comment.fill(draft);
                const banner = p.locator("[data-cookie-notice]");
                await banner.locator("details.reader-notice-options > summary").click();
                const [response] = await Promise.all([
                    p.waitForResponse((r) => r.url() === origin + "/az/reader-consent"),
                    banner.locator("[value=accept_all]").click(),
                ]);
                assert.equal(response.status(), 303);
                assert.equal(response.request().isNavigationRequest(), !draft);
                assert.equal(new URLSearchParams(response.request().postData()).has("body"), false);
                await banner.waitFor({ state: "detached" });
                await p.waitForLoadState();
                assert.equal(p.url(), origin + story());
                assert.equal(await comment.inputValue(), draft);
                await p.close();
            }
            report.consent = true;
            store();
            console.log(report);
        }
        if (mode === "a11y") {
            const { PNG } = await import(
                resolve(process.env.PNG_MODULES || "node_modules", "pngjs/lib/png.js")
            );
            const axe = readFileSync(process.env.AXE_PATH, "utf8");
            const luminance = (rgb) =>
                rgb
                    .map((v) => v / 255)
                    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
                    .reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
            const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
            const chosen = [
                ".story-excerpt",
                ".story-meta time",
                ".story-title a",
                ".confession-body p",
                ".comment-jump",
                ".support-action button",
                ".confession-actions [data-share-button]",
                ".confession-report-button",
                ".form-field>label",
                ".field-error",
                "[data-character-count]",
                ".field-description",
            ];
            report.palette = [];
            report.issues = [];
            report.reflow = [];
            report.count = 0;
            for (const theme of ["light", "dark"]) {
                const p = await open();
                await p.emulateMedia({
                    colorScheme: theme,
                    reducedMotion: "reduce",
                });
                await p.addInitScript(() => localStorage.removeItem("lavbe-cookie-notice-until"));
                for (const [key, path] of [
                    ["az", "/az"],
                    ["write", "/az/write"],
                    ["detail", story()],
                    ["search", "/az/search"],
                    ["my", "/az/my"],
                    ["supported", "/az/supported"],
                    ["topic", "/az/topics/family"],
                    ["cookie", "/az/legal/cookies"],
                    ["notfound", "/az/unknown"],
                ]) {
                    await p.setViewportSize(width390);
                    await goto(p, path);
                    if (key === "write") await p.fill("#body", "Ə".repeat(6001));
                    await p.evaluate(axe);
                    const violations = await p.evaluate(async () => {
                        const result = await window.axe.run(document, {
                            runOnly: {
                                type: "tag",
                                values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
                            },
                        });
                        return result.violations.map((v) => ({
                            id: v.id,
                            impact: v.impact,
                            nodes: v.nodes.map((n) => n.target.join(" ")).slice(0, 6),
                        }));
                    });
                    report.count++;
                    if (violations.length) report.issues.push({ theme, key, violations });
                    if (["az", "write", "detail"].includes(key)) {
                        for (const selector of chosen) {
                            const loc = p.locator(selector).first();
                            if (!(await loc.isVisible())) continue;
                            await loc.evaluate((n) =>
                                n.scrollIntoView({
                                    block: "center",
                                    behavior: "instant",
                                }),
                            );
                            const info = await loc.evaluate((n) => {
                                const s = getComputedStyle(n),
                                    r = n.getBoundingClientRect();
                                const color = s.color.match(/[\d.]+/g)?.map(Number);
                                const style = n.getAttribute("style");
                                n.style.setProperty("color", "transparent", "important");
                                return {
                                    color,
                                    x: r.x,
                                    y: r.y,
                                    w: r.width,
                                    h: r.height,
                                    style,
                                };
                            });
                            const png = PNG.sync.read(await p.screenshot({ animations: "disabled" }));
                            await loc.evaluate(
                                (n, style) =>
                                    style === null
                                        ? n.removeAttribute("style")
                                        : n.setAttribute("style", style),
                                info.style,
                            );
                            const contrasts = [];
                            for (
                                let y = Math.max(0, Math.ceil(info.y + 4));
                                y < Math.min(png.height, info.y + info.h - 4);
                                y += 2
                            )
                                for (
                                    let x = Math.max(0, Math.ceil(info.x + info.w * 0.14));
                                    x < Math.min(png.width, info.x + info.w * 0.86);
                                    x += 3
                                ) {
                                    const i = (y * png.width + x) * 4;
                                    const background = luminance([...png.data.subarray(i, i + 3)]);
                                    contrasts.push(ratio(luminance(info.color), background));
                                }
                            contrasts.sort((a, b) => a - b);
                            report.palette.push({
                                theme,
                                key,
                                selector,
                                fg: info.color,
                                contrast: Number(contrasts[Math.floor(contrasts.length * 0.05)]?.toFixed(2)),
                            });
                        }
                    }
                    await p.setViewportSize({ width: 320, height: 568 });
                    await p.evaluate(() => {
                        const style = document.createElement("style");
                        style.textContent =
                            "html{font-size:125%!important} body *{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}";
                        document.head.append(style);
                    });
                    const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
                    if (over > 0) report.reflow.push({ theme, key, over });
                    store();
                }
                await p.close();
            }
            console.log(
                "axe",
                report.count,
                report.issues.length,
                "reflow",
                report.reflow.length,
                "contrast samples",
                report.palette.length,
            );
            store();
            if (process.env.UX_STRICT) {
                assert.deepEqual(report.issues, []);
                assert.deepEqual(report.reflow, []);
                for (const sample of report.palette) assert.ok(sample.contrast >= 4.5, sample.selector);
            }
        }

        if (mode === "measure") {
            const p = await open();
            for (const [name, path] of [
                ["write", "/az/write"],
                ["detail", story()],
                ["notice", "/az"],
            ]) {
                await p.evaluate(() => {
                    try {
                        localStorage.clear();
                    } catch {}
                });
                await goto(p, path);
                const selector =
                    name === "detail"
                        ? ".confession-controls"
                        : name === "notice"
                          ? "[data-cookie-notice]"
                          : ".composer-page";
                const loc = p.locator(selector);
                console.log(
                    name,
                    await loc.evaluate((node) =>
                        [
                            ...node.querySelectorAll(
                                "textarea,.form-field,.age-confirmation,button,.field-description,.sharing-options,h2,.topic-guide,select,.draft-storage-actions",
                            ),
                        ]
                            .filter((n) => n.getClientRects().length)
                            .map((n) => [
                                n.id || n.className,
                                Math.round(n.getBoundingClientRect().top),
                                Math.round(n.getBoundingClientRect().height),
                            ]),
                    ),
                );
                if (name === "detail" || name === "notice")
                    await loc.evaluate((n) => n.scrollIntoView({ block: "center" }));
                if (name === "write") {
                    for (const [part, selector] of [
                        ["options", ".sharing-options"],
                        ["submit", ".draft-storage-actions"],
                    ]) {
                        await p.locator(selector).evaluate((n) =>
                            n.scrollIntoView({
                                block: "center",
                                behavior: "instant",
                            }),
                        );
                        await p.screenshot({
                            path: resolve(dir, "section-" + part + ".png"),
                        });
                    }
                } else
                    await p.screenshot({
                        path: resolve(dir, "section-" + name + ".png"),
                    });
            }
            await p.close();
        }
        if (mode === "check" || mode === "flow") {
            const p = await open();
            const requests = [];
            p.on("response", (r) => {
                if (r.request().method() === "POST") console.log("local POST", r.status());
            });
            p.on("request", (r) => {
                if (r.method() === "POST" && r.url().endsWith("/az/write")) requests.push(r.url());
            });
            await goto(p, "/az/write");
            const body = p.locator("#body"),
                title = p.locator("#title"),
                opt = p.locator("[data-draft-opt-in]"),
                submit = p.locator(".confession-write-form button[type=submit]");
            const draft = () =>
                p.evaluate(() => JSON.parse(localStorage.getItem("lavbe-confession-draft:guest") || "null"));
            await title.fill("Nümunə");
            await body.fill(original);
            await p.check("#age_confirmed");
            for (const offset of [0, 2999, 5999]) {
                await body.fill(original);
                await body.focus();
                await body.evaluate((n, x) => n.setSelectionRange(x, x), offset);
                await p.keyboard.insertText(insert);
                assert.equal(
                    await body.inputValue(),
                    original.slice(0, offset) + insert + original.slice(offset),
                );
                assert.equal(await body.evaluate((n) => n.selectionStart), offset + 23);
                assert.equal(await p.locator(".field-error:visible").textContent(), "22 simvol artıqdır");
                await submit.click();
                assert.equal(requests.length, 0);
            }
            const ending = "İşğə\ne\u0301日本語한글Я🙂";
            for (const size of [5999, 6000, 6001, 6022]) {
                const text = "🙂".repeat(size - Array.from(ending).length) + ending;
                await body.fill(text);
                assert.equal(await body.inputValue(), text);
                assert.equal(await body.evaluate((n) => n.validity.valid), size <= 6000);
            }
            await body.fill(original);
            await body.evaluate((n) => n.setSelectionRange(10, 20));
            await p.keyboard.insertText(ending);
            assert.equal(await body.inputValue(), original.slice(0, 10) + ending + original.slice(20));
            await body.fill(original);
            await title.fill("🙂".repeat(121));
            assert.equal(await title.evaluate((n) => n.validity.valid), false);
            await title.fill("🙂".repeat(120));
            assert.ok(await title.evaluate((n) => n.validity.valid));
            await title.fill("Sınaq");
            assert.equal(await draft(), null);
            assert.equal(
                await p.evaluate(() =>
                    [...Object.values(localStorage), ...Object.values(sessionStorage)].some((x) =>
                        x.includes("Z".repeat(22)),
                    ),
                ),
                false,
            );
            const history = await p.evaluate(() => window.history.length);
            await p.locator(".nav-write").dblclick();
            await p.locator(".nav-write").press("Enter");
            assert.equal(await p.evaluate(() => document.activeElement?.id), "body");
            assert.equal(await p.evaluate(() => window.history.length), history);
            await p.click(".header-search");
            const dialog = p.locator("dialog.leave-editor[open]");
            await dialog.waitFor();
            assert.equal(await p.evaluate(() => document.activeElement?.textContent), "Yazmağa davam et");
            await p.keyboard.press("Escape");
            await dialog.waitFor({ state: "detached" });
            assert.equal(await body.inputValue(), original);
            await p.click(".language-button");
            await p.locator("#locale-search").fill("turk");
            assert.equal(await p.locator("[data-language-option]:visible").first().getAttribute("value"), "tr");
            await p.fill("#locale-search", "zzzzzz");
            assert.ok(await p.isVisible("[data-language-empty]"));
            await p.keyboard.press("Escape");
            assert.ok(await p.locator(".language-button").evaluate((n) => n === document.activeElement));
            await p.click(".language-button");
            await p.click("[data-language-option][value=de]");
            await dialog.waitFor();
            await dialog.locator("button").first().click();
            await dialog.waitFor({ state: "detached" });
            await p.click('[data-dialog-open="community-rules-dialog"]');
            await p.waitForSelector("#community-rules-dialog[open]");
            await p.keyboard.press("Escape");
            assert.equal(await body.inputValue(), original);
            await opt.check();
            assert.equal((await draft()).body, original);
            await body.fill(insert + original);
            assert.equal((await draft()).body, original);
            assert.ok((await p.locator("[data-draft-status]").innerText()).includes("saxlanmadı"));
            await p.click(".header-search");
            await dialog.waitFor();
            await p.keyboard.press("Escape");
            await body.fill(original);
            await p.fill("#author_display_name", "Nümunə");
            await p.click(".header-search");
            await dialog.waitFor();
            await p.keyboard.press("Escape");
            assert.equal((await draft()).author_display_name, undefined);
            await p.fill("#author_display_name", "");
            await opt.uncheck();
            assert.equal(await draft(), null);
            assert.equal(await body.inputValue(), original);
            await p.locator("[data-cookie-notice] details.reader-notice-options > summary").click();
            await p.locator("[data-cookie-notice] [value=decline_all]").click();
            await p.locator("[data-cookie-notice]").waitFor({ state: "detached" });
            assert.equal(await body.inputValue(), original);
            await opt.check();
            for (const code of [0, 419, 422, 429, 503, 200]) {
                const intercept = (r) =>
                    code
                        ? r.fulfill({
                              status: code,
                              contentType: "text/html",
                              body: "<main></main>",
                          })
                        : r.abort();
                await p.route("**/az/write", intercept);
                await submit.click();
                await p.waitForSelector("[data-confession-draft]:not([aria-busy])");
                await p.unroute("**/az/write", intercept);
                assert.equal((await draft()).body, original);
                assert.equal(await body.inputValue(), original);
                assert.ok(await p.isVisible("[data-draft-status]"));
                assert.ok(await submit.isEnabled());
            }
            assert.equal(requests.length, 6);
            await p.evaluate(() => {
                const f = document.querySelector("[data-confession-draft]");
                f.requestSubmit();
                f.requestSubmit();
            });
            await p.waitForSelector(".submission-result");
            assert.equal(requests.length, 7);
            assert.equal(await draft(), null);
            await p.close();
            report.boundaries = true;
            report.navigation = true;
            report.failuresRetried = 6;
            for (const denied of ["quota", "denied"]) {
                const tab = await open();
                await tab.addInitScript((type) => {
                    const original = Storage.prototype.setItem;
                    Storage.prototype.setItem = function (k, v) {
                        if (k.startsWith("lavbe-confession-draft:"))
                            throw new DOMException("full", "QuotaExceededError");
                        original.call(this, k, v);
                    };
                    if (type === "denied")
                        Object.defineProperty(window, "localStorage", {
                            get() {
                                throw new DOMException("blocked", "SecurityError");
                            },
                        });
                }, denied);
                await goto(tab, "/az/write");
                await tab.fill("#body", ending);
                await tab.check("[data-draft-opt-in]");
                await tab.waitForSelector("[data-draft-status]:not([hidden])");
                await tab.click(".header-search");
                await tab.waitForSelector("dialog.leave-editor[open]");
                await tab.keyboard.press("Escape");
                assert.equal(await tab.inputValue("#body"), ending);
                await tab.close();
            }
            report.denied = true;
            const pairContext = await b.newContext({
                viewport: width390,
                serviceWorkers: "block",
                ignoreHTTPSErrors: tls,
            });
            await pairContext.route("**/*", (r) =>
                r
                    .request()
                    .url()
                    .startsWith(origin + "/")
                    ? r.continue()
                    : r.abort(),
            );
            const pair = await pairContext.newPage();
            await goto(pair, "/az/write");
            await pair.fill("#body", ending);
            await pair.check("[data-draft-opt-in]");
            const other = await pair.context().newPage();
            await goto(other, "/az/write");
            await other.fill("#body", ending + ending);
            await pair.waitForSelector("[data-draft-conflict]:not([hidden])");
            await pair.fill("#body", original);
            assert.equal(
                await other.evaluate(
                    () => JSON.parse(localStorage.getItem("lavbe-confession-draft:guest")).body,
                ),
                ending + ending,
            );
            await pairContext.close();
            report.conflict = true;
            const storyPage = await open();
            await goto(storyPage, story());
            const jump = storyPage.locator('a[href="#comment-body-new"]');
            assert.equal(await jump.count(), 1);
            assert.ok(
                await jump.evaluate(
                    (n) =>
                        !!(
                            n.compareDocumentPosition(document.querySelector(".recommended-stories")) &
                            Node.DOCUMENT_POSITION_FOLLOWING
                        ),
                ),
            );
            await jump.click();
            await storyPage.waitForFunction(() => document.activeElement?.id === "comment-body-new");
            await storyPage.fill("#comment-body-new", "🙂".repeat(1201));
            assert.equal(await storyPage.locator("#comment-body-new").evaluate((n) => n.validity.valid), false);
            await storyPage.fill("#comment-body-new", "🙂".repeat(1200));
            assert.ok(await storyPage.locator("#comment-body-new").evaluate((n) => n.validity.valid));
            await storyPage.close();
            report.jump = true;
            store();
            console.log(report);
        }
    } finally {
        await b.close();
        await mf.dispose();
    }
}
run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
