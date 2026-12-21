import { chromium } from "@playwright/test";
import { existsSync } from "node:fs";
import { expect, test } from "vitest";
import catalog from "../.generated/catalog.json";
import { lab } from "./lab";
import { codeFor, seedStaff } from "./staff-fixture";

const rgb = (hex: string) =>
    "rgb(" +
    hex
        .slice(1)
        .match(/../g)!
        .map((part) => parseInt(part, 16))
        .join(", ") +
    ")";

test("Chromium applies the staff layout from login through the mobile queue", async () => {
    const chrome =
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    const env = await lab([], true, undefined, "private");
    const browser = await chromium.launch({
        executablePath: existsSync(chrome) ? chrome : undefined,
    });
    try {
        const origin = (await env.mf.ready).origin;
        expect(new URL(origin).hostname).toBe("127.0.0.1");
        const home = origin + "/az/moderation";
        const page = await browser.newPage({
            viewport: { width: 390, height: 844 },
            colorScheme: "light",
            serviceWorkers: "block",
        });
        page.setDefaultTimeout(10000);
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.name));
        await page.route("**/*", (route) =>
            route
                .request()
                .url()
                .startsWith(origin + "/")
                ? route.continue()
                : route.abort(),
        );
        expect((await page.goto(home + "/login"))?.status()).toBe(200);

        // The skip link is offscreen until focused, but still in the tab order.
        const skip = page.locator('a.skip-link[href="#main"]');
        expect(
            await skip.evaluate((el) => el.getBoundingClientRect().bottom),
        ).toBeLessThanOrEqual(0);
        await page.keyboard.press("Tab");
        expect(
            await skip.evaluate(
                (el) =>
                    el.matches(":focus") && el.getBoundingClientRect().top >= 0,
            ),
        ).toBe(true);
        await page.keyboard.press("Enter");
        expect(new URL(page.url()).hash).toBe("#main");

        const login = page.locator(".moderation-auth form");
        const email = login.locator("#email");
        const password = login.locator("#password");
        const submit = login.locator("button[type=submit]");
        for (const control of [email, password, submit]) {
            expect(await control.isVisible()).toBe(true);
            expect(
                (await control.boundingBox())?.height,
            ).toBeGreaterThanOrEqual(44);
        }
        const checkPalette = async (mode: "day" | "night") => {
            const theme = catalog.staffTheme[mode];
            const shield = page.locator(
                '.moderation-heading-icon [data-icon="shield-check"]',
            );
            expect(
                await shield.evaluate(
                    (el) =>
                        el.ownerDocument.defaultView!.getComputedStyle(el)
                            .color,
                ),
            ).toBe(rgb(theme.action));
            expect(
                await page
                    .locator("body")
                    .evaluate(
                        (el) =>
                            el.ownerDocument.defaultView!.getComputedStyle(el)
                                .backgroundColor,
                    ),
            ).toBe(rgb(theme.page));
            expect(
                await submit.evaluate(
                    (el) =>
                        el.ownerDocument.defaultView!.getComputedStyle(el)
                            .backgroundColor,
                ),
            ).toBe(rgb(theme.action));
        };
        await checkPalette("day");
        await page.locator(".language-button").click();
        const search = page.locator("[data-language-search]");
        const empty = page.locator("[data-language-empty]");
        await search.fill("zzzzzz");
        expect(await empty.isVisible()).toBe(true);
        await search.fill("Deutsch");
        expect(await empty.isVisible()).toBe(false);
        expect(
            await page.locator("[data-language-option]:visible").count(),
        ).toBe(1);
        await search.press("Escape");
        await page.locator("[data-theme-toggle]").click();
        await checkPalette("night");

        const actor = await seedStaff(env);
        await email.fill(actor.email);
        await password.fill(actor.password);
        await submit.click();
        const secret = await page
            .locator(".moderation-setup-manual code")
            .textContent();
        if (!secret) throw Error("Missing synthetic enrollment");
        await page.locator("#code").fill(codeFor(secret));
        await page.locator(".moderation-auth button[type=submit]").click();
        await page.locator(".moderation-auth a.button-primary").click();
        await page.locator(".moderation-main").waitFor();
        expect(await page.locator("html").getAttribute("data-theme")).toBe(
            "night",
        );
        const navigation = page.locator(".moderation-navigation");
        expect(await navigation.isVisible()).toBe(false);
        const menu = page.locator("[data-moderation-menu] > summary");
        await menu.click();
        expect(await navigation.isVisible()).toBe(true);
        const finder = navigation.locator("input[type=search]");
        const visible = navigation.locator("a:visible");
        expect(await visible.count()).toBe(14);
        await finder.fill("zzz");
        expect(await visible.count()).toBe(0);
        expect(
            await navigation.locator('[role="status"]').textContent(),
        ).toMatch(/0$/);
        await finder.press("Escape");
        expect(await visible.count()).toBe(14);
        await finder.fill("reyler");
        expect(await visible.count()).toBe(1);
        expect(await visible.first().getAttribute("href")).toBe(
            "/az/moderation/participation",
        );
        await finder.press("Escape");
        await finder.press("Escape");
        expect(await navigation.isVisible()).toBe(false);
        await menu.click();
        await finder.fill("zzz");
        await finder.press("Tab");
        expect(await navigation.isVisible()).toBe(false);
        expect(
            await page
                .locator(".moderation-logout button")
                .evaluate((el) => el.matches(":focus")),
        ).toBe(true);
        await page.setViewportSize({ width: 900, height: 844 });
        expect(await menu.isVisible()).toBe(true);
        expect(
            await page
                .locator("html")
                .evaluate((root) => root.scrollWidth <= root.clientWidth),
        ).toBe(true);
        await page.setViewportSize({ width: 901, height: 844 });
        await navigation.waitFor();
        expect(await visible.count()).toBe(14);
        expect(await page.locator(".workspace-heading-actions a").count()).toBe(
            2,
        );
        await finder.fill("SEO");
        await finder.press("Enter");
        await page.waitForURL(home + "/growth");
        expect(
            await navigation
                .locator('[aria-current="page"]')
                .getAttribute("href"),
        ).toBe("/az/moderation/growth");

        await page.setViewportSize({ width: 1024, height: 550 });
        await page.goto(home + "/profile");
        await expect
            .poll(() =>
                page.locator(".moderation-menu").evaluate((rail) => {
                    const active = rail.querySelector(
                        ".moderation-navigation [aria-current]",
                    );
                    return (
                        !!active &&
                        active.getBoundingClientRect().bottom <=
                            rail.getBoundingClientRect().bottom
                    );
                }),
            )
            .toBe(true);
        await page.setViewportSize({ width: 320, height: 740 });
        for (const suffix of [
            "/growth",
            "/settings",
            "/participation",
            "/automation",
        ]) {
            expect((await page.goto(home + suffix))?.status()).toBe(200);
            expect(
                await page
                    .locator("html")
                    .evaluate((el) => el.scrollWidth - el.clientWidth),
            ).toBeLessThanOrEqual(0);
            expect(
                await page
                    .locator(".workspace-jump-links a")
                    .evaluateAll((links) =>
                        links.every(
                            (link) =>
                                !!link.ownerDocument.getElementById(
                                    link.getAttribute("href")!.slice(1),
                                ),
                        ),
                    ),
            ).toBe(true);
            if (suffix === "/settings") {
                await page.locator('a[href="#publisher-heading"]').click();
                expect(
                    await page
                        .locator("#publisher-heading")
                        .evaluate((el) => el.matches(":focus")),
                ).toBe(true);
                expect(
                    await page
                        .locator(".workspace-jump-links button")
                        .evaluate(
                            (el) =>
                                el.getAttribute("form") ===
                                el.ownerDocument.querySelector(
                                    ".workspace-settings-form",
                                )!.id,
                        ),
                ).toBe(true);
            }
        }
        const table = page.locator(".workspace-table-wrap");
        expect(await table.locator("tbody tr").count()).toBe(12);
        expect(await table.locator("a[aria-current]").count()).toBe(1);
        expect(
            await table.evaluate((el) => {
                const first = el.querySelector("tbody th")!;
                const left = first.getBoundingClientRect().left;
                el.scrollLeft = el.scrollWidth;
                return (
                    el.scrollLeft > 0 &&
                    Math.abs(first.getBoundingClientRect().left - left) < 1
                );
            }),
        ).toBe(true);
        await table.locator("tbody a").nth(1).click();
        await page.waitForURL(/#plan-editor$/);
        expect(await page.locator("#plan-editor").isVisible()).toBe(true);
        expect(errors).toEqual([]);
    } finally {
        await browser.close();
        await env.mf.dispose();
    }
});
