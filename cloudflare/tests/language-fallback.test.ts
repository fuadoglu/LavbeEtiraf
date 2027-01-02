import { chromium, webkit } from "@playwright/test";
import { existsSync } from "node:fs";
import { expect, test } from "vitest";
import { lab } from "./lab";

for (const engine of [chromium, webkit]) {
    test(
        engine.name() +
            " switches to German by button without a script and by Enter with the filter ready",
        async () => {
            const chrome =
                "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
            const browser = await engine.launch(
                engine === chromium && existsSync(chrome)
                    ? { executablePath: chrome }
                    : {},
            );
            const { mf } = await lab(
                [],
                true,
                undefined,
                "compare",
                undefined,
                undefined,
                undefined,
                true,
            );
            try {
                const root = (await mf.ready).origin;
                for (const mode of ["off", "blocked", "ready"]) {
                    const page = await browser.newPage({
                        javaScriptEnabled: mode !== "off",
                        serviceWorkers: "block",
                        ignoreHTTPSErrors: true,
                        viewport: { width: 320, height: 568 },
                    });
                    page.setDefaultTimeout(8000);
                    await page.route("**/*", (route) => {
                        const req = route.request();
                        if (
                            new URL(req.url()).origin !== root ||
                            (mode === "blocked" &&
                                req.resourceType() === "script")
                        )
                            return route.abort();
                        return route.continue();
                    });
                    await page.goto(root + "/az");
                    await page.locator(".language-button").click();
                    const search = page.locator("#locale-search");
                    expect(
                        await page.locator("[data-language-option]").count(),
                    ).toBe(17);
                    if (mode === "ready") {
                        await search.fill("Deutsch");
                        expect(
                            await page
                                .locator("[data-language-option]:visible")
                                .count(),
                        ).toBe(1);
                        await search.press("Enter");
                    } else {
                        expect(await search.isVisible()).toBe(false);
                        expect(await search.isDisabled()).toBe(true);
                        expect(
                            await page
                                .locator('label[for="locale-search"]')
                                .isVisible(),
                        ).toBe(false);
                        const german = page.locator(
                            "button[name=locale][value=de]",
                        );
                        await german.focus();
                        await page.keyboard.press("Enter");
                    }
                    await page.waitForURL(root + "/de", { timeout: 8000 });
                    await page.close();
                }
            } finally {
                await browser.close();
                await mf.dispose();
            }
        },
        60000,
    );
}
