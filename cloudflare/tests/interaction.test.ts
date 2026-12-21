import { chromium, webkit } from "@playwright/test";
import { existsSync } from "node:fs";
import { expect, test } from "vitest";
import { lab, now } from "./lab";
import { randomUUID } from "node:crypto";
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
for (const [engine, width] of [
    [webkit, 390],
    [chromium, 320],
    [chromium, 1440],
] as const) {
    test(
        engine.name() +
            " " +
            width +
            "px: keyboard, focus, report dialog and theme",
        async () => {
            const public_id = randomUUID();
            const { mf } = await lab([
                {
                    public_id,
                    locale: "az",
                    category_key: "family",
                    subtopic: "mother",
                    status: "public",
                    published_at: now,
                    title: "Synthetic heading",
                    body: "Synthetic body.",
                },
            ]);
            const browser = await engine.launch({
                executablePath:
                    engine === chromium && existsSync(chrome)
                        ? chrome
                        : undefined,
            });
            try {
                const origin = (await mf.ready).origin,
                    base = origin + "/az";
                const page = await browser.newPage({
                    viewport: { width, height: 844 },
                    isMobile: width < 500,
                    hasTouch: width < 500,
                    serviceWorkers: "block",
                    colorScheme: "light",
                });
                page.setDefaultTimeout(7000);
                const external: string[] = [],
                    errors: string[] = [];
                await page.route("**/*", (route) => {
                    if (
                        route
                            .request()
                            .url()
                            .startsWith(origin + "/")
                    )
                        return route.continue();
                    external.push(route.request().resourceType());
                    return route.abort();
                });
                page.on("pageerror", (e) => errors.push(e.name));
                // The first-visit handler only runs when the tab becomes visible.
                // Wait for the active WebKit frame even under parallel D1 load.
                await page.bringToFront();
                await page.goto(base);
                await page.waitForFunction(
                    () => document.visibilityState === "visible",
                    undefined,
                    { timeout: 20000 },
                );
                const close = page.locator(".reader-notice-close");
                await close.click({ timeout: 20000 });
                await close.waitFor({ state: "detached" });
                const language = page.locator(".language-button");
                await language.focus();
                await page.keyboard.press("Enter");
                await page.waitForFunction(
                    () => document.activeElement?.id === "locale-search",
                );
                await page.keyboard.type("Deutsch");
                expect(
                    await page
                        .locator("[data-language-option]:visible")
                        .count(),
                ).toBe(1);
                await page.keyboard.press("Escape");
                await page.waitForFunction(() =>
                    document.activeElement?.matches(".language-button"),
                );
                await page.locator("[data-theme-toggle]").click();
                await page.waitForFunction(
                    () => document.documentElement.dataset.theme === "night",
                );
                for (const path of [
                    "/write",
                    "/my",
                    "/supported",
                    "/legal/cookies",
                    "/search",
                    "/confession/" + public_id,
                ]) {
                    const res = await page.goto(base + path);
                    expect(res?.status(), path).toBe(200);
                    if (path === "/my") {
                        await page.locator(".device-recover summary").click();
                        const input = page.locator("#recovery_code");
                        expect(await input.isVisible()).toBe(true);
                        expect(
                            await input.evaluate(
                                (el) => el.getBoundingClientRect().height,
                            ),
                        ).toBeGreaterThanOrEqual(44);
                    }
                    expect(await page.locator("main h1").count(), path).toBe(1);
                    expect(
                        await page.evaluate(
                            () => document.documentElement.dataset.theme,
                        ),
                    ).toBe("night");
                    expect(
                        await page.evaluate(
                            () =>
                                document.documentElement.scrollWidth <=
                                innerWidth,
                        ),
                        path,
                    ).toBe(true);
                }
                const trigger = page.locator(".confession-report-button");
                await trigger.focus();
                await page.keyboard.press("Enter");
                const dialog = page.locator("dialog[open]");
                await dialog.waitFor();
                expect(
                    await dialog.evaluate((d) =>
                        d.contains(document.activeElement),
                    ),
                ).toBe(true);
                expect(
                    await dialog.evaluate((d) => {
                        const r = d.getBoundingClientRect();
                        return (
                            r.x >= 0 &&
                            r.right <= innerWidth &&
                            r.top >= 0 &&
                            r.bottom <= innerHeight
                        );
                    }),
                ).toBe(true);
                await page.keyboard.press("Escape");
                await page.waitForFunction(
                    () =>
                        !document.querySelector("dialog[open]") &&
                        document.activeElement?.matches(
                            ".confession-report-button",
                        ),
                );
                for (const channel of ["community", "legal"]) {
                    await trigger.click();
                    await page
                        .locator(".report-choice-actions a")
                        .nth(channel === "legal" ? 1 : 0)
                        .click();
                    const fields = page.locator(
                        "dialog[open] #details-" + channel,
                    );
                    await fields.waitFor();
                    expect(
                        await fields.evaluate((el) =>
                            el
                                .closest("dialog")
                                ?.contains(document.activeElement),
                        ),
                    ).toBe(true);
                    expect(
                        await dialog.evaluate((el) => {
                            const box = el.getBoundingClientRect();
                            return (
                                box.left >= 0 &&
                                box.top >= 0 &&
                                box.right <= innerWidth &&
                                box.bottom <= innerHeight
                            );
                        }),
                    ).toBe(true);
                    await dialog.locator("[data-dialog-close]").click();
                    await page.waitForFunction(
                        () =>
                            !document.querySelector("dialog[open]") &&
                            document.activeElement?.matches(
                                ".confession-report-button",
                            ),
                    );
                }
                await page.evaluate(() =>
                    Object.defineProperty(navigator, "share", {
                        value: async (d: ShareData) => {
                            document.body.dataset.sent = d.url;
                        },
                    }),
                );
                await page.locator("[data-share-button]").click();
                await page.waitForFunction(
                    () => document.body.dataset.sent === location.href,
                );
                expect(errors).toEqual([]);
                expect(external).toEqual([]);
            } finally {
                await browser.close();
                await mf.dispose();
            }
        },
    );
}
