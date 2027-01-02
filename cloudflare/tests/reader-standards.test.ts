import { chromium, webkit } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { test, expect } from "vitest";
import { lab, now, origin } from "./lab";
import { lang, languages } from "../src/data";
import { monday } from "../src/navigation";
import { parseHTML } from "linkedom";

const sample = {
    public_id: randomUUID(),
    locale: "az",
    category_key: "family",
    subtopic: "mother",
    status: "public",
    published_at: "2026-12-01 00:00:00",
    title: "Sample",
    body: "Fixture",
};
test("weekly fallback is scoped and leaves at the first publication on Monday", async () => {
    const { mf, db } = await lab([sample]);
    try {
        for (const l of languages)
            for (const extra of ["", "/topics/family"]) {
                const path = "/" + l.segment + extra;
                const r = await mf.dispatchFetch(
                    origin + path + "?sort=weekly",
                );
                const doc = parseHTML(await r.text()).document;
                expect(
                    doc
                        .querySelector(".empty-state a.text-link")
                        ?.getAttribute("href"),
                ).toBe(origin + path);
                expect(
                    doc.querySelector("meta[name=robots]")?.content,
                ).toContain("noindex");
            }
        const start = monday(now);
        const url = origin + "/az?sort=weekly";
        for (const [modifier, empty] of [
            ["-1 second", true],
            ["+0 seconds", false],
        ] as const) {
            await db
                .prepare("UPDATE stories SET published_at=datetime(?,?)")
                .bind(start, modifier)
                .run();
            const html = await (await mf.dispatchFetch(url)).text();
            expect(html.includes(lang("az")!.telemetry.latest)).toBe(empty);
        }
    } finally {
        await mf.dispose();
    }
});
for (const engine of [chromium, webkit]) {
    test(
        engine.name() +
            " uses standards mode and keyboard-friendly controls on narrow and wide screens",
        async () => {
            const exe =
                "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
            const browser = await engine.launch(
                engine === chromium && existsSync(exe)
                    ? { executablePath: exe }
                    : {},
            );
            const { mf } = await lab([sample]);
            try {
                const root = (await mf.ready).origin;
                const page = await browser.newPage({
                    serviceWorkers: "block",
                    bypassCSP: Boolean(process.env.AXE_PATH),
                });
                await page.route("**/*", (route) =>
                    route
                        .request()
                        .url()
                        .startsWith(root + "/")
                        ? route.continue()
                        : route.abort(),
                );
                for (const width of [320, 390, 768, 1440]) {
                    await page.setViewportSize({ width, height: 725 });
                    for (const path of [
                        "/az",
                        "/az/write",
                        "/az/legal/cookies",
                        "/az/moderation/login",
                        "/az/missing",
                        "/az/confession/" + sample.public_id,
                    ]) {
                        await page.goto(root + path);
                        expect(
                            await page.evaluate(() => document.compatMode),
                            path,
                        ).toBe("CSS1Compat");
                        expect(
                            await page.evaluate(
                                () =>
                                    document.documentElement.scrollWidth -
                                    innerWidth,
                            ),
                            width + path,
                        ).toBeLessThanOrEqual(1);
                    }
                    const support = page.locator(
                        '[aria-describedby="story-support-count"]',
                    );
                    expect(await support.getAttribute("aria-label")).toBe(
                        (
                            await support
                                .locator(":scope > span")
                                .last()
                                .innerText()
                        ).trim(),
                    );
                    expect(await support.getAttribute("aria-pressed")).toBe(
                        "false",
                    );
                    await support.focus();
                    expect(
                        await support.evaluate(
                            (el) => el === document.activeElement,
                        ),
                    ).toBe(true);
                    if (process.env.AXE_PATH) {
                        await page.addScriptTag({ path: process.env.AXE_PATH });
                        expect(
                            await page.evaluate(async () =>
                                (
                                    await (window as any).axe.run(document, {
                                        runOnly: [
                                            "label-content-name-mismatch",
                                        ],
                                    })
                                ).violations.flatMap((v: any) =>
                                    v.nodes.map((n: any) => n.target),
                                ),
                            ),
                        ).toEqual([]);
                    }
                    const menu = page.locator(".language-button").first();
                    await menu.focus();
                    await page.keyboard.press("Enter");
                    const input = page
                        .locator("[data-language-search]")
                        .first();
                    await input.fill("zzzzzzzzzzz");
                    const empty = page.locator("[data-language-empty]").first();
                    await empty.waitFor({ timeout: 3000 });
                    expect(await empty.textContent()).toBe(
                        lang("az")!.noLanguage,
                    );
                    await input.fill("");
                    expect(await empty.textContent()).toBe("");
                }
                await page.setViewportSize({ width: 320, height: 568 });
                for (const path of [
                    "/az",
                    "/de/search",
                    "/az/write",
                    "/fr/my",
                ]) {
                    await page.goto(root + path);
                    const result = await page.evaluate(async () => {
                        document.documentElement.style.fontSize = "200%";
                        await document.fonts.ready;
                        const buttons = Array.from(
                            document.querySelectorAll(
                                ".header-actions .icon-button",
                            ),
                        );
                        return {
                            width: document.documentElement.scrollWidth,
                            usable: buttons.filter((button) => {
                                const rect = button.getBoundingClientRect();
                                return (
                                    rect.width >= 44 &&
                                    rect.left >= 0 &&
                                    rect.right <= innerWidth &&
                                    button.contains(
                                        document.elementFromPoint(
                                            rect.x + rect.width / 2,
                                            rect.y + rect.height / 2,
                                        ),
                                    )
                                );
                            }).length,
                        };
                    });
                    expect(result, path).toEqual({ width: 320, usable: 4 });
                    const menu = page.locator(".language-button").first();
                    await menu.focus();
                    await page.keyboard.press("Enter");
                    await page.locator("#locale-search").waitFor();
                    await page.keyboard.press("Escape");
                    expect(
                        await menu.evaluate(
                            (el) => el === document.activeElement,
                        ),
                    ).toBe(true);
                }
            } finally {
                await browser.close();
                await mf.dispose();
            }
        },
        180000,
    );
}
