import { afterAll, beforeAll, test, expect } from "vitest";
import { parseHTML } from "linkedom";
import { lab, origin } from "./lab";
import { staffFixture } from "./staff-fixture";
import catalog from "../.generated/catalog.json";

let env: Awaited<ReturnType<typeof lab>>;
beforeAll(async () => {
    env = await lab([], true, undefined, "private");
});
afterAll(async () => {
    await env?.mf.dispose();
});

test("browser errors have a localized exit without exposing the failed request", async () => {
    for (const l of catalog.languages) {
        const r = await env.mf.dispatchFetch(
            origin + "/" + l.segment + "/topics/unknown?t=never-reflect",
            { headers: { Accept: "text/html" } },
        );
        expect(r.status).toBe(404);
        expect(r.headers.get("Cache-Control")).toContain("no-store");
        expect(r.headers.get("X-Robots-Tag")).toContain("noindex");
        const text = await r.text();
        expect(text.includes("never-reflect")).toBe(false);
        const doc = parseHTML(text).document;
        expect(doc.querySelector("h1")?.textContent).toBe(l.ui.missing);
        expect(doc.querySelector("main a")?.getAttribute("href")).toBe(
            "/" + l.segment,
        );
    }
    const denied = await env.mf.dispatchFetch(origin + "/az/moderation/login", {
        method: "POST",
        headers: { Accept: "text/html" },
        body: "private-field=never-reflect",
    });
    expect(denied.status).toBe(403);
    const html = await denied.text();
    expect(html.includes("never-reflect")).toBe(false);
    expect(html.includes('href="/az/moderation"')).toBe(true);
    const api = await env.mf.dispatchFetch(origin + "/az/moderation/login", {
        method: "POST",
        headers: { Accept: "application/json" },
    });
    expect(api.status).toBe(403);
    expect(await api.text()).toBe("");
});

test("staff language switch retains typed sections, decisions and safe return links only", async () => {
    const member = await staffFixture(env);
    const r = await member.request(
        "/en/moderation?state=public&topic=family&subtopic=mother",
    );
    expect(r.status).toBe(200);
    const back = parseHTML(await r.text())
        .document.querySelector(".language-picker [name=return_to]")
        ?.getAttribute("value");
    expect(back).toBe(
        "/en/moderation?state=public&topic=family&subtopic=mother",
    );
    const cases = [
        [back!, "/de/moderation?state=public&topic=family&subtopic=mother"],
        [
            "/en/moderation/automation?section=drafts&kind=comment&query=secret",
            "/de/moderation/automation?section=drafts&kind=comment",
        ],
        [
            "/en/moderation/reports/42?back[state]=resolved&back[priority]=urgent&back[q]=secret",
            "/de/moderation/reports/42?back%5Bstate%5D=resolved&back%5Bpriority%5D=urgent",
        ],
        [
            "/en/moderation/confessions/7?revision_id=2&back[topic]=family&back[state]=public&explanation=secret",
            "/de/moderation/confessions/7?revision_id=2&back%5Btopic%5D=family&back%5Bstate%5D=public",
        ],
        [
            "/en/moderation/audit?type=calendar&from=2026-12-01&actor=2&reason=secret",
            "/de/moderation/audit?type=calendar&from=2026-12-01&actor=2",
        ],
        [
            "/en/moderation?state=public&state=closed&topic=unknown",
            "/de/moderation",
        ],
        ["/en/moderation/reports/0", "/de"],
        ["/en/moderation/profile/password", "/de"],
        ["//example.invalid/en/moderation", "/de"],
    ];
    for (const [return_to, expected] of cases) {
        const response = await member.request("/en/language", {
            locale: "de",
            return_to: return_to!,
        });
        expect(response.headers.get("Location")).toBe(expected);
    }
});
