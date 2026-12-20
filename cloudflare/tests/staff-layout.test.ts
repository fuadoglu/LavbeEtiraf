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
        await menu.press("Escape");
        expect(await navigation.isVisible()).toBe(false);
        await page.setViewportSize({ width: 901, height: 844 });
        await navigation.waitFor();
        expect(errors).toEqual([]);
    } finally {
        await browser.close();
        await env.mf.dispose();
    }
});
