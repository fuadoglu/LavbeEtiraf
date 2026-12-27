import { chromium, type Page } from "@playwright/test";
import { expect, test } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { lab } from "./lab";
import { languages } from "../src/data";

// UI-48: the source must clear the entire signature, including any topic chip.
async function checkMobileSource(page: Page) {
    const source = page.locator(".story-submission").first();
    const layout = await source.evaluate((el) => {
        const header = el.closest("header")!;
        const box = el.getBoundingClientRect();
        const bounds = header.getBoundingClientRect();
        const bottom = Math.max(
            ...Array.from(
                header.querySelectorAll(
                    ".valley-mark, bdi, time, .story-topic",
                ),
                (item) => item.getBoundingClientRect().bottom,
            ),
        );
        return {
            centered:
                Math.abs(box.left + box.right - bounds.left - bounds.right) < 2,
            below: box.top >= bottom,
            visible:
                box.width > 0 &&
                box.height > 0 &&
                el.scrollWidth <= el.clientWidth,
            target: !el.matches("a") || box.height >= 44,
        };
    });
    expect(layout).toEqual({
        centered: true,
        below: true,
        visible: true,
        target: true,
    });
}

test(
    "Chromium without JS reads the feed, category, subtopic, page 2 and detail in every locale",
    { timeout: 180000 },
    async () => {
        const chrome =
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
        const browser = await chromium.launch({
            executablePath: existsSync(chrome) ? chrome : undefined,
            args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
        });
        const rows = JSON.parse(
            execFileSync(
                "python3",
                [
                    "-B",
                    "-c",
                    'import sys;sys.path.insert(0,"scripts");from fixtures import stories,json;print(json.dumps(stories()))',
                ],
                { encoding: "utf8" },
            ),
        );
        const { mf } = await lab(rows);
        try {
            const page = await browser.newPage({
                javaScriptEnabled: false,
                serviceWorkers: "block",
                viewport: { width: 390, height: 844 },
            });
            const origin = (await mf.ready).origin;
            expect(new URL(origin).hostname).toBe("127.0.0.1");
            const external: string[] = [];
            page.on("request", (r) => {
                if (!r.url().startsWith(origin + "/"))
                    external.push(r.resourceType());
            });
            for (const l of languages) {
                const stories = rows.filter(
                    (r) =>
                        r.locale === l.code &&
                        r.published_at === "2026-12-15 10:00:00",
                );
                for (const path of [
                    "",
                    "/topics/family",
                    "/topics/family/mother",
                    "?page=2",
                    "/confession/" + stories[0].public_id,
                ]) {
                    const url = origin + "/" + l.segment + path;
                    expect((await page.goto(url))?.status()).toBe(200);
                    expect(
                        await page.locator("html").getAttribute("lang"),
                    ).toBe(l.code);
                    expect(
                        await page
                            .locator("link[rel=canonical]")
                            .getAttribute("href"),
                    ).toBe(url);
                    expect(await page.locator("main h1").isVisible()).toBe(
                        true,
                    );
                    expect(
                        await page.evaluate(
                            () =>
                                document.documentElement.scrollWidth <=
                                window.innerWidth,
                        ),
                        page.url(),
                    ).toBe(true);
                    expect(
                        await page.evaluate(
                            () =>
                                getComputedStyle(document.documentElement)
                                    .getPropertyValue("--theme-day-page")
                                    .trim().length > 0,
                        ),
                        page.url(),
                    ).toBe(true);
                    expect(await page.locator("main").innerText()).toContain(
                        stories[
                            path.includes("page=") ||
                            path.includes("confession")
                                ? 0
                                : 12
                        ].body,
                    );
                    if (!path || path.includes("confession"))
                        await checkMobileSource(page);
                    expect(await page.locator("article").count()).toBe(
                        path.includes("page=") || path.includes("confession")
                            ? 1
                            : 12,
                    );
                }
            }
            for (const width of [320, 1440]) {
                await page.setViewportSize({ width, height: 850 });
                for (const l of languages) {
                    await page.goto(
                        origin + "/" + l.segment + "/topics/family",
                    );
                    const mobile = width === 320;
                    const trigger = page.locator(".feed-topic-trigger");
                    expect(await trigger.isVisible()).toBe(mobile);
                    if (mobile) {
                        await checkMobileSource(page);
                        await trigger.click();
                    }
                    const panel = page.locator(
                        mobile
                            ? ".feed-topic-picker-mobile"
                            : ".feed-topic-sidebar",
                    );
                    expect(
                        await panel.locator(".topic-chip:visible").count(),
                    ).toBe(13);
                    expect(
                        await page.locator(".sort-link:visible").count(),
                    ).toBe(3);
                    expect(
                        await page.evaluate(
                            () =>
                                document.documentElement.scrollWidth <=
                                innerWidth,
                        ),
                        page.url(),
                    ).toBe(true);
                }
            }
            for (const [key, category] of Object.entries(
                languages[0]!.categories,
            )) {
                const path =
                    origin + "/" + languages[0]!.segment + "/topics/" + key;
                expect((await page.goto(path))?.status()).toBe(200);
                expect(await page.locator("h1").innerText()).toContain(
                    category.label,
                );
                expect(
                    await page
                        .locator("img.category-sketch")
                        .evaluateAll((imgs) =>
                            imgs.map((img) => img.naturalWidth > 0),
                        ),
                ).toEqual([true, true]);
            }
            expect(external).toEqual([]);
        } finally {
            await browser.close();
            await mf.dispose();
        }
    },
);
