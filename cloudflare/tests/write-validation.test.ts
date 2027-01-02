import { chromium, webkit } from "@playwright/test";
import { existsSync } from "node:fs";
import { test, expect } from "vitest";
import { lang } from "../src/data";
import { lab } from "./lab";

for (const engine of [chromium, webkit]) {
    test(
        engine.name() +
            " shows each guest error by its own field and preserves counter and draft feedback",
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
                const page = await browser.newPage({
                    viewport: { width: 390, height: 844 },
                    serviceWorkers: "block",
                    ignoreHTTPSErrors: true,
                });
                page.setDefaultTimeout(7000);
                await page.route("**/*", (route) =>
                    new URL(route.request().url()).origin === root
                        ? route.continue()
                        : route.abort(),
                );
                await page.goto(root + "/az/write");
                const t = lang("az")!.write;
                const body = page.locator("#body");
                const title = page.locator("#title");
                await body.fill("   ");
                await title.fill("   ");
                await page.check("#age_confirmed");
                await page.click("#write-editor button[type=submit]");
                const error = page.locator("#body-server-error");
                await error.waitFor();
                expect(await error.textContent()).toBe(
                    t.validation_body_required,
                );
                expect(
                    await page.locator("#title-server-error").textContent(),
                ).toBe(t.validation_title_required);
                expect(
                    await body.evaluate((el) => el === document.activeElement),
                ).toBe(true);
                expect(
                    await error.evaluate(
                        (el) => el.getBoundingClientRect().bottom < innerHeight,
                    ),
                ).toBe(true);
                expect(await body.getAttribute("aria-describedby")).toContain(
                    "body-server-error",
                );
                expect(
                    await page.locator("[data-draft-status]").isVisible(),
                ).toBe(false);
                await body.fill("x".repeat(t.bodyLimit + 1));
                expect(await error.count()).toBe(0);
                expect(await body.getAttribute("aria-invalid")).toBe("true");
                expect(await body.getAttribute("aria-describedby")).toContain(
                    "length-error-",
                );
                await body.fill("Synthetic");
                expect(await body.getAttribute("aria-invalid")).toBe("false");
                expect(await body.getAttribute("aria-describedby")).toContain(
                    "body-description body-remaining",
                );
                expect(
                    await page.locator("#title-server-error").isVisible(),
                ).toBe(true);
                await title.fill("Title");
                expect(await page.locator("#title-server-error").count()).toBe(
                    0,
                );
                await page.check("[data-draft-opt-in]");
                expect(
                    await page.locator("[data-draft-status]").textContent(),
                ).toBe(t.draft_saved);

                // A transient network error must not replace draft feedback on a later validation error.
                await page.uncheck("[data-draft-opt-in]");
                await body.fill("   ");
                await page.evaluate(() => {
                    const save = Storage.prototype.setItem;
                    Storage.prototype.setItem = function (key, value) {
                        if (key.startsWith("lavbe-confession-draft:"))
                            throw new DOMException(
                                "Full",
                                "QuotaExceededError",
                            );
                        save.call(this, key, value);
                    };
                });
                await page.click("[data-draft-opt-in]");
                const status = page.locator("[data-draft-status]");
                expect(await status.textContent()).toBe(t.draft_failed);
                await page.route(root + "/az/write", (route) => route.abort(), {
                    times: 1,
                });
                await page.click("#write-editor button[type=submit]");
                await page.waitForFunction(
                    (text) =>
                        document.querySelector("[data-draft-status]")
                            ?.textContent === text,
                    t.write_unavailable,
                );
                await page.click("#write-editor button[type=submit]");
                await error.waitFor();
                expect(await status.textContent()).toBe(t.draft_failed);
                expect(await error.textContent()).toBe(
                    t.validation_body_required,
                );
            } finally {
                await browser.close();
                await mf.dispose();
            }
        },
        60000,
    );
}
