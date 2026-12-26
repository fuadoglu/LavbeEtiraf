import { randomUUID } from "node:crypto";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, expect, test } from "vitest";
import catalog from "../.generated/catalog.json";
import { cleanupReads } from "../src/consent";
import { lab, origin, now } from "./lab";

const conf = catalog.languages[0]!.consent;
const names = conf.cookies;
const rows = Array.from({ length: catalog.size + 1 }, (_, i) => ({
    public_id: randomUUID(),
    title: "Synthetic " + i,
    body: "Local example text",
    locale: "az",
    category_key: "family",
    subtopic: "mother",
    status: "public",
    published_at: "2026-12-10 00:00:00",
}));
const base = origin + "/az";
const story = base + "/confession/" + rows[0]!.public_id;
let env: Awaited<ReturnType<typeof lab>>;
let proof: string;
type Response = Awaited<ReturnType<typeof env.mf.dispatchFetch>>;
const cookies = (r: Response) =>
    Object.fromEntries(
        r.headers.getSetCookie().map((v) => v.split(";")[0]!.split("=")),
    );
const secure = (r: Response, key: string) => {
    const s =
        r.headers.getSetCookie().find((v) => v.startsWith(key + "=")) ?? "";
    expect(
        /secure/i.test(s) && /httponly/i.test(s) && /samesite=lax/i.test(s),
    ).toBe(true);
};
beforeEach(async () => {
    env = await lab(rows);
    const r = await env.mf.dispatchFetch(base);
    proof = cookies(r)["__Host-lavbe-csrf"]!;
    expect(proof?.length).toBe(43);
});
afterEach(async () => {
    await env?.mf.dispose();
});
const post = (path: string, data: Record<string, string>, extra = "") =>
    env.mf.dispatchFetch(base + path, {
        method: "POST",
        redirect: "manual",
        headers: {
            Origin: origin,
            Cookie: "__Host-lavbe-csrf=" + proof + extra,
            "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ _token: proof, ...data }).toString(),
    });
const rowsSeen = () =>
    env.db.prepare("SELECT count(*) AS n FROM reader_uniques").first("n");
const total = () =>
    env.db
        .prepare("SELECT sum(unique_read_count) AS n FROM stories")
        .first("n");

test("first visit grants nothing, saved preferences are independent, lab adapters remain unavailable", async () => {
    const r = await env.mf.dispatchFetch(base);
    const d = parseHTML(await r.text()).document;
    expect(d.querySelectorAll("[data-cookie-notice]").length).toBe(1);
    const notice = d.querySelector("[data-cookie-notice]")!;
    const options = notice.querySelector("details.reader-notice-options")!;
    expect(options.hasAttribute("open")).toBe(false);
    expect(options.querySelector("summary")?.textContent.trim()).toBeTruthy();
    expect(
        Array.from(
            options.querySelectorAll(".reader-consent-actions [name=choice]"),
            (button) => button.getAttribute("value"),
        ).sort(),
    ).toEqual(["accept_all", "decline_all"]);
    const preferences = notice.querySelector(
        'a[href="/az/legal/cookies#cookie-choices"]',
    )!;
    expect(preferences.textContent.trim()).toBeTruthy();
    expect(preferences.closest("details")).toBeNull();
    for (const name of Object.values(names))
        expect(cookies(r)[name] === undefined).toBe(true);
    const grant = await post("/reader-consent", {
        choice: "accept_all",
        return_to: "/az?sort=weekly&page=2&ignore=1",
    });
    expect(grant.status).toBe(303);
    expect(grant.headers.get("Location")).toBe("/az?sort=weekly&page=2");
    for (const name of [names.reads, names.analytics, names.ads]) {
        secure(grant, name);
        expect(cookies(grant)[name]).toBe("accepted");
    }
    expect(cookies(grant)[names.reader]).toBeUndefined();
    expect(cookies(grant)[names.traffic]).toBeUndefined();
    const saved = {
        headers: {
            Cookie: [names.reads, names.analytics, names.ads]
                .map((name) => name + "=accepted")
                .join("; "),
        },
    };
    const again = await env.mf.dispatchFetch(base, saved);
    const html = await again.text();
    expect(
        /data-cookie-notice|googletagmanager|googlesyndication/.test(html),
    ).toBe(false);
    const page = await env.mf.dispatchFetch(base + "/legal/cookies", saved);
    const settings = parseHTML(await page.text()).document;
    expect(settings.querySelector("[data-cookie-notice]")).toBeNull();
    expect(
        settings.querySelectorAll("#cookie-choices [name=choice]").length,
    ).toBe(2);
    expect(settings.querySelectorAll('[aria-pressed="true"]').length).toBe(3);
    const check = await env.mf.dispatchFetch(
        base + "/external-consent/check",
        saved,
    );
    expect(check.headers.get("Cache-Control")).toContain("no-store");
    expect(await check.json()).toEqual({ analytics: false, ads: false });
    const changed = await post("/external-consent", {
        purpose: "analytics",
        choice: "decline",
    });
    expect(changed.headers.get("Location")).toBe(
        "/az/legal/cookies#cookie-choices",
    );
    expect(cookies(changed)).toEqual({ [names.analytics]: "declined" });
    expect(
        (
            await post("/external-consent", {
                purpose: "traffic",
                choice: "accept",
            })
        ).status,
    ).toBe(404);
    expect(
        (
            await post("/external-consent", {
                purpose: "__proto__",
                choice: "accept",
            })
        ).status,
    ).toBe(422);
});
test("a cookie choice keeps the current publisher page without query parameters", async () => {
    for (const slug of ["about", "contact", "editorial-policy"]) {
        const r = await post("/reader-consent", {
            choice: "decline",
            return_to: "/az/" + slug + "?ignore=1",
        });
        expect(r.status).toBe(303);
        expect(r.headers.get("Location")).toBe("/az/" + slug);
    }
});

test("unsafe redirect destinations and malformed choices cannot set arbitrary preferences", async () => {
    for (const return_to of [
        "//host.invalid",
        "/en",
        "/az/../en",
        "/az/%2f%2fhost.invalid",
        "https://example.invalid",
    ]) {
        const r = await post("/reader-consent", {
            return_to,
            choice: "decline",
        });
        expect(r.headers.get("Location")).toBe("/az");
    }
    const denied = await post("/reader-consent", { choice: "grant" });
    expect(denied.status).toBe(422);
    expect(cookies(denied)[names.reads]).toBeUndefined();
    const invalid = await post("/reader-consent", {
        choice: "accept",
        "choice[]": "accept",
    });
    expect(invalid.status).toBe(422);
    expect(
        (
            await post("/reader-consent", {
                choice: "decline",
                return_to: "/az/legal/cookies",
            })
        ).headers.get("Location"),
    ).toBe("/az/legal/cookies#cookie-choices");
});
test("private search choices keep all POST filters and the requested page", async () => {
    const data = {
        q: "example",
        category: "family",
        subtopic: "mother",
        page: "2",
    };
    const result = await post("/search", data);
    const d = parseHTML(await result.text()).document;
    const form = d.querySelector("form.reader-consent-actions")!;
    expect(form.getAttribute("method")).toBe("post");
    expect(form.getAttribute("action")).toBe(base + "/search");
    for (const [name, value] of Object.entries(data)) {
        expect(
            form.querySelector('[name="' + name + '"]')?.getAttribute("value"),
        ).toBe(value);
    }
    for (const choice of ["accept_all", "decline_all"]) {
        const r = await post("/search", { ...data, choice });
        expect(r.status).toBe(200);
        expect(r.headers.has("Location")).toBe(false);
        const after = parseHTML(await r.text()).document;
        expect(after.querySelectorAll("article").length).toBe(1);
        expect(
            after.querySelector(".pagination [aria-current]")?.textContent,
        ).toBe("2");
        expect(after.querySelector("[data-cookie-notice]")).toBeNull();
        expect(cookies(r)[names.reads]).toBe(
            choice === "accept_all" ? "accepted" : "declined",
        );
    }
});
test("only eligible pages after opt-in count and parallel repeat visits never double-count", async () => {
    const granted = names.reads + "=accepted";
    const initial = await env.mf.dispatchFetch(story);
    expect(cookies(initial)[names.reader]).toBeUndefined();
    for (const extra of [
        { Purpose: "prefetch" },
        { "Sec-Purpose": "prerender" },
        { "User-Agent": "SyntheticBot" },
    ]) {
        await env.mf.dispatchFetch(story, {
            headers: { Cookie: granted, ...extra },
        });
    }
    await env.mf.dispatchFetch(story, {
        method: "HEAD",
        headers: { Cookie: granted },
    });
    await env.mf.dispatchFetch(story + "?comments_page=100", {
        headers: { Cookie: granted },
    });
    expect(await rowsSeen()).toBe(0);
    const first = await env.mf.dispatchFetch(story, {
        headers: { Cookie: granted },
    });
    secure(first, names.reader);
    const reader = cookies(first)[names.reader]!;
    expect(reader.length).toBe(64);
    expect(await total()).toBe(1);
    const next = base + "/confession/" + rows[1]!.public_id;
    const headers = { Cookie: granted + "; " + names.reader + "=" + reader };
    await Promise.all(
        [story, next, next, story, next].map((url) =>
            env.mf.dispatchFetch(url, { headers }),
        ),
    );
    expect(await total()).toBe(2);
    expect(await rowsSeen()).toBe(2);
    const ids = (
        await env.db.prepare("SELECT reader_hash FROM reader_uniques").all()
    ).results.map((r) => r.reader_hash);
    expect(new Set(ids).size).toBe(2);
    expect(ids.includes(reader)).toBe(false);
    const revoke = await post(
        "/reader-consent",
        { choice: "decline" },
        "; " + headers.Cookie,
    );
    expect(cookies(revoke)[names.reader]).toBe("");
    const stale = await env.mf.dispatchFetch(story, {
        headers: { Cookie: names.reader + "=" + reader },
    });
    expect(cookies(stale)[names.reader]).toBe("");
    expect(await total()).toBe(2);
    await env.db
        .prepare("UPDATE reader_uniques SET last_seen_at='2000-01-01 00:00:00'")
        .run();
    await env.mf.dispatchFetch(story, { headers });
    expect(await cleanupReads(env.db, now)).toBe(1);
    expect(await rowsSeen()).toBe(1);
    expect(await total()).toBe(2);
});
