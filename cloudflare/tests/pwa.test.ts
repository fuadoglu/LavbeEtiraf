import { chromium } from "@playwright/test";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { once } from "node:events";
import { expect, test } from "vitest";
import { lab, origin } from "./lab";
import assets from "../.generated/assets.json";

test("only the generated offline shell and fingerprinted assets survive upgrades and rollback", async () => {
    const body = "SYNTHETIC_PUBLIC_TEXT";
    const { mf, db } = await lab([
        {
            locale: "az",
            title: "Synthetic",
            category_key: "family",
            subtopic: "mother",
            body,
            public_id: "test",
            status: "public",
            published_at: "2026-12-15 00:00:00",
        },
    ]);
    let disconnected = false;
    const server = createServer(async (req, res) => {
        if (disconnected) {
            req.socket.destroy();
            return;
        }
        if (!req.url?.startsWith("/") || req.url.startsWith("//")) {
            res.writeHead(400).end();
            return;
        }
        if (req.url === "/az/my" || req.url === "/az/write") {
            // Synthetic private responses until the corresponding pages are ported.
            res.writeHead(200, {
                "Content-Type": "text/html",
                "Cache-Control": "private, no-store",
                "Set-Cookie": "mock=1; HttpOnly; SameSite=Strict",
            }).end("<main>SYNTHETIC_PRIVATE_TEXT</main>");
            return;
        }
        try {
            const r = await mf.dispatchFetch(
                "http://127.0.0.1:" + server.address().port + req.url,
            );
            res.writeHead(r.status, Object.fromEntries(r.headers)).end(
                Buffer.from(await r.arrayBuffer()),
            );
        } catch {
            res.writeHead(500).end();
        }
    });
    const chrome =
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    const browser = await chromium.launch({
        executablePath: existsSync(chrome) ? chrome : undefined,
    });
    try {
        server.listen(0, "127.0.0.1");
        await once(server, "listening");
        const base = "http://127.0.0.1:" + server.address().port;
        const page = await browser.newPage({
            viewport: { width: 390, height: 844 },
            colorScheme: "light",
        });
        const failures: string[] = [];
        page.on("pageerror", (e) => failures.push(e.name));
        for (const path of [...assets.css, assets.js, assets.bootstrap]) {
            const r = await mf.dispatchFetch(origin + path);
            expect(r.status).toBe(200);
            expect(r.headers.get("Cache-Control")).toContain("immutable");
            await r.arrayBuffer();
        }
        for (const path of [
            "/build/manifest.json",
            "/index.php",
            "/icons/missing.svg",
            "/build/assets/secret-12345678.js",
            "/zz/manifest.webmanifest",
        ]) {
            expect((await mf.dispatchFetch(origin + path)).status).toBe(404);
        }
        await page.goto(base + "/offline.html");
        const old = "1111111111111111";
        const register = async (version: string) => {
            await page.evaluate(async (version) => {
                await navigator.serviceWorker.register("/sw.js?v=" + version, {
                    scope: "/",
                    updateViaCache: "none",
                });
            }, version);
            await page.waitForFunction(
                (v) =>
                    navigator.serviceWorker.controller?.state === "activated" &&
                    navigator.serviceWorker.controller.scriptURL.endsWith(
                        "?v=" + v,
                    ),
                version,
            );
        };
        await page.evaluate(async () => {
            const c = await caches.open("pwa-cache-v1");
            await c.put("/az/my", new Response("SYNTHETIC_PRIVATE_TEXT"));
            await caches.open("unrelated");
        });
        await register(old);
        await page.goto(base + "/az");
        await page.waitForFunction((v) => {
            const script = navigator.serviceWorker.controller?.scriptURL;
            return (
                navigator.serviceWorker.controller?.state === "activated" &&
                script &&
                !script.endsWith("?v=" + v)
            );
        }, old);
        const current = await page.evaluate(() =>
            new URL(
                navigator.serviceWorker.controller!.scriptURL,
            ).searchParams.get("v")!,
        );
        expect(current).toMatch(/^[a-f0-9]{16}$/);
        const check = async (version: string) => {
            const snapshot = await page.evaluate(async (v) => {
                const keys = await caches.keys();
                const files = await (
                    await caches.open("lavbe-static-" + v)
                ).keys();
                return {
                    keys: keys.sort(),
                    urls: files.map((r) => new URL(r.url).pathname),
                };
            }, version);
            expect(snapshot.keys).toEqual([
                "lavbe-static-" + version,
                "unrelated",
            ]);
            const shell = [
                "/offline.html",
                "/offline-copy.json",
                "/icons/lavbe-feather.svg",
                "/favicon.ico",
            ];
            expect(snapshot.urls).toEqual(expect.arrayContaining(shell));
            expect(
                snapshot.urls.every(
                    (u) => shell.includes(u) || u.startsWith("/build/assets/"),
                ),
            ).toBe(true);
        };
        const trigger = page.locator(".feed-topic-trigger");
        await trigger.focus();
        await page.keyboard.press("Enter");
        expect(
            await page
                .locator(".feed-topic-picker-mobile .topic-chip:visible")
                .count(),
        ).toBe(13);
        await page.keyboard.press("Tab");
        await page.keyboard.press("Escape");
        expect(
            await trigger.evaluate((n) => n === document.activeElement),
        ).toBe(true);
        expect(
            await page.locator(".feed-topic-picker-mobile[open]").count(),
        ).toBe(0);
        await page.locator("[data-theme-toggle]").click();
        const selected = await page.locator("html").getAttribute("data-theme");
        expect(selected).toBe("night");
        await page.reload();
        expect(await page.locator("html").getAttribute("data-theme")).toBe(
            selected,
        );
        const detail = "/az/confession/test";
        await page.goto(base + detail);
        expect(await page.locator("main").innerText()).toContain(body);
        await db
            .prepare(
                "UPDATE stories SET status='deleted',ever_public=1,deleted_at='2026-12-16 00:00:00'",
            )
            .run();
        expect((await page.reload())?.status()).toBe(410);
        expect(await page.locator("main").innerText()).not.toContain(body);
        expect(await page.locator("h1").innerText()).not.toBe("ui.gone");
        for (const url of ["/az/my", "/az/write"]) {
            await page.goto(base + url);
            expect(await page.locator("main").innerText()).toContain(
                "SYNTHETIC_PRIVATE_TEXT",
            );
        }
        await check(current);
        const offline = async () => {
            disconnected = true;
            try {
                for (const path of [detail, "/az/my", "/az/write"]) {
                    await page.goto(base + path, { timeout: 8000 });
                    await page.waitForFunction(
                        () => document.documentElement.lang === "az",
                    );
                    expect(
                        await page.locator("[data-offline-retry]").isVisible(),
                    ).toBe(true);
                    expect(
                        await page.locator("body").innerText(),
                    ).not.toContain("SYNTHETIC_");
                }
            } finally {
                disconnected = false;
            }
        };
        await offline();
        await register(old);
        await check(old);
        await offline();
        expect(failures).toEqual([]);
    } finally {
        server.closeAllConnections();
        server.close();
        await browser.close();
        await mf.dispose();
    }
});
