import { expect, test } from "vitest";
import { parseHTML } from "linkedom";
import { lab, origin } from "./lab";
import catalog from "../.generated/catalog.json";
import assets from "../.generated/assets.json";
test("preload only the local handwritten font for the page script", async () => {
    const { mf } = await lab();
    try {
        for (const l of catalog.languages) {
            const page = await mf.dispatchFetch(origin + "/" + l.segment);
            expect(page.status).toBe(200);
            const html = await page.text();
            const hints = parseHTML(html).document.querySelectorAll(
                'link[rel="preload"][as="font"]',
            );
            if (["ja", "ko"].includes(l.code)) {
                expect(hints.length).toBe(0);
                continue;
            }
            expect(hints.length).toBe(1);
            const path = assets.hand[l.code === "ru" ? "cyrillic" : "latin"];
            expect(hints[0]?.getAttribute("href")).toBe(path);
            expect(hints[0]?.getAttribute("crossorigin")).toBe("anonymous");
            expect(html.indexOf(path)).toBeLessThan(
                html.indexOf(assets.bootstrap),
            );
        }
        for (const path of Object.values(assets.hand)) {
            const font = await mf.dispatchFetch(origin + path);
            expect(font.status).toBe(200);
            expect(font.headers.get("cache-control")).toContain("immutable");
            expect(font.headers.get("set-cookie")).toBeNull();
            await font.arrayBuffer();
        }
    } finally {
        await mf.dispose();
    }
});
