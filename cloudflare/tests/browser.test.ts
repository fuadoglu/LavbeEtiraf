import { chromium } from "@playwright/test";
import { expect, test } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { lab, origin } from "./lab";
import { languages } from "../src/data";
test("Chromium without JS reads the feed, category, subtopic, page 2 and detail in every locale", async () => {
    const chrome =
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    const browser = await chromium.launch({
        executablePath: existsSync(chrome) ? chrome : undefined,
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
        await page.route("**/*", async (route) => {
            const url = route.request().url();
            if (!url.startsWith(origin + "/")) return route.abort();
            const res = await mf.dispatchFetch(url);
            await route.fulfill({
                status: res.status,
                headers: Object.fromEntries(res.headers),
                body: Buffer.from(await res.arrayBuffer()),
            });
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
                expect(await page.locator("html").getAttribute("lang")).toBe(
                    l.code,
                );
                expect(
                    await page
                        .locator("link[rel=canonical]")
                        .getAttribute("href"),
                ).toBe(url);
                expect(await page.locator("main h1").isVisible()).toBe(true);
                expect(
                    await page.evaluate(
                        () =>
                            document.documentElement.scrollWidth <=
                            window.innerWidth,
                    ),
                ).toBe(true);
                expect(
                    await page.evaluate(
                        () =>
                            getComputedStyle(document.documentElement)
                                .getPropertyValue("--theme-day-page")
                                .trim().length > 0,
                    ),
                ).toBe(true);
                expect(await page.locator("main").innerText()).toContain(
                    stories[
                        path.includes("page=") || path.includes("confession")
                            ? 0
                            : 12
                    ].body,
                );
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
                await page.goto(origin + "/" + l.segment + "/topics/family");
                const mobile = width === 320;
                const trigger = page.locator(".feed-topic-trigger");
                expect(await trigger.isVisible()).toBe(mobile);
                if (mobile) await trigger.click();
                const panel = page.locator(
                    mobile
                        ? ".feed-topic-picker-mobile"
                        : ".feed-topic-sidebar",
                );
                expect(await panel.locator(".topic-chip:visible").count()).toBe(
                    13,
                );
                expect(await page.locator(".sort-link:visible").count()).toBe(
                    3,
                );
                expect(
                    await page.evaluate(
                        () =>
                            document.documentElement.scrollWidth <= innerWidth,
                    ),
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
    } finally {
        await browser.close();
        await mf.dispose();
    }
});
