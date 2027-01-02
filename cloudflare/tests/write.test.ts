import { lang } from "../src/data";
import { chromium } from "@playwright/test";
import { existsSync } from "node:fs";
import { parseHTML } from "linkedom";
import { beforeEach, afterEach, expect, test } from "vitest";
import { lab, origin, now, hash } from "./lab";
import catalog from "../.generated/catalog.json";

let env: Awaited<ReturnType<typeof lab>>;
beforeEach(async () => {
    env = await lab();
});
afterEach(async () => {
    await env?.mf.dispose();
});

const write = origin + "/az/write";
const proof = "__Host-lavbe-csrf";
const session = "__Host-lavbe-session";
const device = "__Host-lavbe-device";
const validation = "__Host-lavbe-write-validation";
function cookies(response: Awaited<ReturnType<typeof env.mf.dispatchFetch>>) {
    return Object.fromEntries(
        response.headers.getSetCookie().map((s) => s.split(";")[0]!.split("=")),
    );
}
function jar(values: Record<string, string>) {
    return Object.entries(values)
        .map(([k, v]) => k + "=" + v)
        .join("; ");
}
function privateResult(
    response: Awaited<ReturnType<typeof env.mf.dispatchFetch>>,
) {
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(response.headers.get("X-Robots-Tag")).toContain("noindex");
}
async function start() {
    const r = await env.mf.dispatchFetch(write);
    const { document } = parseHTML(await r.text());
    const form = document.querySelector("[data-confession-draft]")!;
    const hidden = (name: string) =>
        form.querySelector(`[name=${name}]`)!.getAttribute("value")!;
    const saved = cookies(r);
    expect(hidden("_token") === saved[proof]).toBe(true);
    expect(saved[session]?.length).toBe(43);
    expect(device in saved).toBe(false);
    const data = new URLSearchParams({
        _token: hidden("_token"),
        idempotency_key: hidden("idempotency_key"),
        title: "Synthetic title",
        body: "Synthetic private snowflake",
        content_locale: "pt-BR",
        author_display_name: "Synthetic author",
        subtopic_key: "mother",
        response_expectation: "advice",
        reviews_open: "0",
        age_confirmed: "1",
    });
    data.append("reviews_open", "1");
    const post = (payload = data, url = write, source = origin) =>
        env.mf.dispatchFetch(url, {
            method: "POST",
            redirect: "manual",
            headers: {
                Origin: source,
                Cookie: jar(saved),
                "Content-Type": "application/x-www-form-urlencoded",
            },
            body: payload.toString(),
        });
    return {
        data,
        saved,
        post,
        attempt: form.getAttribute("data-draft-attempt")!,
    };
}
const count = async (table: string) =>
    await env.db.prepare("SELECT count(*) AS n FROM " + table).first("n");

test("localized composer, category inference, rules, and opt-in draft hooks for every interface", async () => {
    for (const l of catalog.languages) {
        const path = "/" + l.segment + "/write";
        const r = await env.mf.dispatchFetch(
            origin + path + "?subtopic=mother",
        );
        expect(r.status).toBe(200);
        privateResult(r);
        const { document: d } = parseHTML(await r.text());
        const form = d.querySelector('form[data-confession-draft="guest"]')!;
        expect(form.getAttribute("action")).toBe(path);
        expect(form.getAttribute("data-default-content-language")).toBe(l.code);
        expect(
            form
                .querySelector("#content_locale option[selected]")
                ?.getAttribute("value"),
        ).toBe(l.code);
        expect(form.querySelectorAll("#content_locale option")).toHaveLength(
            17,
        );
        expect(form.querySelectorAll("#category_key option")).toHaveLength(13);
        expect(form.querySelectorAll("#subtopic_key option")).toHaveLength(73);
        expect(
            form
                .querySelector("#category_key option[selected]")
                ?.getAttribute("value"),
        ).toBe("family");
        expect(
            form
                .querySelector("#subtopic_key option[selected]")
                ?.getAttribute("value"),
        ).toBe("mother");
        expect(form.querySelectorAll(".topic-guide li")).toHaveLength(12);
        expect(
            form.querySelector("#body-remaining")?.getAttribute("data-max"),
        ).toBe(String(l.write.bodyLimit));
        expect(
            form.querySelectorAll(
                "[data-draft-opt-in]:disabled, [data-draft-clear]:disabled",
            ),
        ).toHaveLength(2);
        expect(
            form.querySelector("[data-draft-unavailable]")?.textContent,
        ).toBe(l.write.draft_unavailable);
        expect(
            form.querySelector("[data-draft-opt-in]")?.hasAttribute("checked"),
        ).toBe(false);
        expect(
            form
                .querySelector("[data-draft-controls]")
                ?.getAttribute("data-draft-retention-ms"),
        ).toBe(String(l.write.retention));
        expect(
            form.querySelector("a[data-dialog-open]")?.getAttribute("href"),
        ).toBe("/" + l.segment + "/legal/community");
        expect(
            d
                .querySelector("dialog#community-rules-dialog")
                ?.textContent?.trim().length,
        ).toBeGreaterThan(100);
        expect(form.textContent).not.toContain(":rules");
    }
});

test("native line breaks count as one code point alongside emoji at the exact limit", async () => {
    const { data, post } = await start();
    data.set("body", "a".repeat(lang("az")!.write.bodyLimit - 2) + "\r\n🙂");
    expect((await post()).status).toBe(201);
});

test("one private pending revision with a separate language, alias, recovery secret and owner", async () => {
    const { data, post, saved } = await start();
    data.set("remember_device", "1");
    const r = await post();
    expect(r.status).toBe(201);
    privateResult(r);
    const html = await r.text();
    const { document: d } = parseHTML(html);
    const code = d.querySelector(".recovery-code code")!.textContent!;
    const owner = d
        .querySelector(".submission-result a")!
        .getAttribute("href")!;
    const alias = d.querySelector(".submission-alias")!.textContent!;
    expect(owner).toMatch(/^\/az\/my\/[\da-f-]{36}$/);
    expect(alias).toMatch(/^Lavbe #[A-F0-9]{8}$/);
    expect(code.length).toBe(43);
    expect(
        d.querySelector("[data-public-signature]")?.textContent?.trim(),
    ).toBe(lang("az")!.write.write_signature_named);
    expect(html.includes(data.get("author_display_name")!)).toBe(false);
    expect(
        d.querySelector("[data-copy-recovery]")?.hasAttribute("hidden"),
    ).toBe(true);
    expect(Boolean(d.querySelector(".recovery-code + a"))).toBe(true);
    expect(html.split(code).length).toBe(2);
    expect(html.includes(data.get("body")!)).toBe(false);
    expect(
        d
            .querySelector("[data-clear-confession-draft]")
            ?.getAttribute("data-clear-confession-draft"),
    ).toBe("guest");
    const id = owner.split("/").at(-1);
    const s = await env.db
        .prepare(
            "SELECT public_id,author_alias,locale,status,approved,title,body,published_at FROM stories",
        )
        .first();
    expect(s).toEqual({
        public_id: id,
        author_alias: alias,
        locale: "pt-BR",
        status: "unpublished",
        approved: 0,
        title: "",
        body: "",
        published_at: null,
    });
    const o = await env.db.prepare("SELECT * FROM ownership").first();
    expect(o?.session_hash === hash("session:" + saved[session])).toBe(true);
    expect(o?.device_hash === hash("device:" + cookies(r)[device])).toBe(true);
    expect(String(o?.recovery_hash)).toMatch(/^[a-f0-9]{64}$/);
    const revision = await env.db
        .prepare("SELECT * FROM write_revisions")
        .first();
    expect(revision).toMatchObject({
        status: "pending",
        revision: 1,
        author_display_name: "Synthetic author",
        title: "Synthetic title",
        body: data.get("body"),
        category_key: "family",
        subtopic_key: "mother",
        reviews_open: 1,
        response_expectation: "advice",
        submitted_at: now,
        age_confirmed_at: now,
    });
    const storage = JSON.stringify([o, revision, s]);
    for (const value of [
        code,
        data.get("idempotency_key")!,
        saved[session],
        cookies(r)[device],
    ])
        expect(storage.includes(value)).toBe(false);
    expect(
        await env.db
            .prepare(
                "SELECT count(*) n FROM terms WHERE terms MATCH 'snowflake'",
            )
            .first("n"),
    ).toBe(0);
    expect(
        (await env.mf.dispatchFetch(origin + "/pt-br/confession/" + id)).status,
    ).toBe(404);
    await expect(
        env.db.prepare("UPDATE write_revisions SET body='changed'").run(),
    ).rejects.toThrow();
    data.delete("remember_device");
    const replay = await post(data, origin + "/fr/write");
    expect(replay.status).toBe(200);
    privateResult(replay);
    const result = await replay.text();
    expect(
        result.includes(code) || result.includes(id!) || result.includes(alias),
    ).toBe(false);
    data.set("content_locale", "az");
    const conflict = await post();
    expect(conflict.status).toBe(409);
    expect(await conflict.text()).not.toContain("data-clear-confession-draft");
    expect(await count("stories")).toBe(1);
});

test("validation data stays encrypted, scoped, escaped, one-use and outside the URL", async () => {
    const { data, post, saved } = await start();
    const body =
        "</textarea><script id='attack'>synthetic</script>" + "🪶".repeat(6001);
    data.set("body", body);
    data.set("title", "  ");
    data.set("category_key", "money");
    data.set("content_locale", "invalid");
    data.delete("age_confirmed");
    const r = await post();
    expect(r.status).toBe(302);
    expect(r.headers.get("Location")).toBe(write);
    privateResult(r);
    const savedErrors = cookies(r);
    expect(validation in savedErrors).toBe(true);
    const row = await env.db
        .prepare(
            "SELECT expires_at, instr(ciphertext,'synthetic') AS found FROM write_form_flash",
        )
        .first();
    expect(row?.found).toBe(0);
    expect(row?.expires_at).toBe(
        Date.parse(now.replace(" ", "T") + "Z") / 1000 + 300,
    );
    const restore = async (j: Record<string, string>, url = write) => {
        const r = await env.mf.dispatchFetch(url, {
            headers: { Cookie: jar(j) },
        });
        expect(r.status).toBe(200);
        privateResult(r);
        return parseHTML(await r.text()).document;
    };
    const combined = { ...saved, ...savedErrors };
    expect(
        (await restore(savedErrors)).querySelector("#body")!.textContent,
    ).toBe("");
    expect(
        (await restore(combined, origin + "/de/write")).querySelector("#body")!
            .textContent,
    ).toBe("");
    const d = await restore(combined);
    expect(d.querySelector("#attack")).toBeNull();
    // The parser now returns the decoded textarea value, as a browser does.
    expect(d.querySelector("#body")?.textContent === body).toBe(true);
    for (const id of [
        "title",
        "body",
        "content_locale",
        "age_confirmed",
        "subtopic_key",
    ])
        expect(d.querySelector("#" + id)?.getAttribute("aria-invalid")).toBe(
            "true",
        );
    expect(d.querySelector("#title")?.hasAttribute("autofocus")).toBe(true);
    expect(
        d.querySelector("[name=idempotency_key]")?.getAttribute("value") ===
            data.get("idempotency_key"),
    ).toBe(true);
    expect(await count("write_form_flash")).toBe(0);
    expect(await count("stories")).toBe(0);
    expect((await restore(combined)).querySelector("#body")?.textContent).toBe(
        "",
    );
    data.set("body", "🪶".repeat(6000));
    data.set("title", "Synthetic title");
    data.set("content_locale", "az");
    data.delete("category_key");
    data.set("reviews_open", "0");
    expect((await post()).status).toBe(302);
    expect(await count("stories")).toBe(0);
    data.set("age_confirmed", "1");
    const success = await post();
    expect(success.status).toBe(201);
    expect(device in cookies(success)).toBe(false);
    expect(
        await env.db
            .prepare("SELECT reviews_open FROM stories")
            .first("reviews_open"),
    ).toBe(0);
    expect(
        await env.db
            .prepare("SELECT device_hash FROM ownership")
            .first("device_hash"),
    ).toBeNull();
    expect(
        await env.db
            .prepare(
                "SELECT length(body) AS n, reviews_open FROM write_revisions",
            )
            .first(),
    ).toEqual({ n: 6000, reviews_open: 0 });
});

test("invalid CSRF, cross-site, repeated fields, forged scheduling and invalid category/subtopic pairs never submit", async () => {
    const { data, post } = await start();
    expect((await post(data, write, "https://example.invalid")).status).toBe(
        403,
    );
    const missing = new URLSearchParams(data);
    missing.delete("_token");
    expect((await post(missing)).status).toBe(403);
    for (const [field, value] of [
        ["age_confirmed", "0"],
        ["category_key", "money"],
        ["category_key", "constructor"],
        ["response_expectation", "invalid"],
        ["publish_at", now],
        ["author_display_name", "x".repeat(200)],
        ["idempotency_key", "short"],
        ["body", " "],
        ["title", "duplicate"],
    ]) {
        const invalid = new URLSearchParams(data);
        if (field === "title") invalid.append(field, value);
        else invalid.set(field, value);
        expect((await post(invalid)).status).toBe(302);
    }
    expect(await count("stories")).toBe(0);
    expect(await count("ownership")).toBe(0);
});

test("a failed owner grant leaves no story and the same request is safely retried under contention", async () => {
    const { post, data } = await start();
    await env.db
        .prepare(
            "CREATE TRIGGER fail_owner BEFORE INSERT ON ownership BEGIN SELECT RAISE(ABORT,'synthetic failure'); END",
        )
        .run();
    const error = await post();
    expect(error.status).toBe(503);
    privateResult(error);
    const html = await error.text();
    expect(
        html.includes("synthetic failure") ||
            html.includes(data.get("body")!) ||
            html.includes("data-clear-confession-draft"),
    ).toBe(false);
    for (const table of ["stories", "write_revisions", "ownership"])
        expect(await count(table)).toBe(0);
    await env.db.prepare("DROP TRIGGER fail_owner").run();
    const responses = await Promise.all(
        Array.from({ length: 4 }, () => post()),
    );
    expect(responses.map((r) => r.status).sort()).toEqual([200, 200, 200, 201]);
    const receipts = await Promise.all(
        responses.map(
            async (r) =>
                parseHTML(await r.text()).document.querySelectorAll(
                    ".recovery-code code",
                ).length,
        ),
    );
    expect(receipts.reduce((a, b) => a + b)).toBe(1);
    for (const table of ["stories", "write_revisions", "ownership"])
        expect(await count(table)).toBe(1);
});

test("mobile writing preserves only opted-in fields across languages and clears the submitted draft", async () => {
    const chrome =
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    const browser = await chromium.launch({
        executablePath: existsSync(chrome) ? chrome : undefined,
    });
    try {
        const base = (await env.mf.ready).origin;
        const p = await browser.newPage({
            viewport: { width: 320, height: 780 },
            serviceWorkers: "block",
        });
        p.setDefaultTimeout(10000);
        await p.route("**/*", (route) =>
            route
                .request()
                .url()
                .startsWith(base + "/")
                ? route.continue()
                : route.abort(),
        );
        const draft = () =>
            p.evaluate(() =>
                localStorage.getItem("lavbe-confession-draft:guest"),
            );
        const fits = () =>
            p.evaluate(
                () => document.documentElement.scrollWidth <= window.innerWidth,
            );
        const marker = "Synthetic <script>🪶</script>";
        await p.goto(base + "/az/write?subtopic=mother");
        expect(await fits()).toBe(true);
        await p.fill("#title", "Synthetic title");
        await p.fill("#body", marker);
        expect(await p.textContent("#body-remaining")).toBe(
            String(6000 - Array.from(marker).length),
        );
        expect(await draft()).toBeNull();
        await p.check("[data-draft-opt-in]");
        await p.fill("#author_display_name", "Synthetic author");
        await p.check("#age_confirmed");
        const saved = JSON.parse((await draft())!);
        expect(saved.body).toBe(marker);
        expect(saved.subtopic).toBe("mother");
        expect(JSON.stringify(saved)).not.toContain("Synthetic author");
        p.once("dialog", (dialog) => dialog.accept());
        // Never put the one-time secret on the host clipboard.
        await p.addInitScript(() => {
            let attempts = 0;
            Object.defineProperty(navigator, "clipboard", {
                value: {
                    writeText: async (value: string) => {
                        attempts++;
                        document.body.dataset.copyAttempts = String(attempts);
                        if (
                            attempts > 1 ||
                            value !==
                                document
                                    .querySelector(".recovery-code code")
                                    ?.textContent?.trim()
                        ) {
                            throw new DOMException("Denied", "NotAllowedError");
                        }
                    },
                },
            });
        });
        await p.goto(base + "/fr/write");
        expect(await p.inputValue("#content_locale")).toBe("fr");
        expect(await p.inputValue("#body")).toBe(marker);
        expect(await p.inputValue("#subtopic_key")).toBe("mother");
        expect(await p.inputValue("#author_display_name")).toBe("");
        expect(await p.isChecked("#age_confirmed")).toBe(false);
        await p.click('[data-dialog-open="community-rules-dialog"]');
        expect(await p.isVisible("#community-rules-dialog[open]")).toBe(true);
        await p.click("#community-rules-dialog [data-dialog-close]");
        await p.check("#age_confirmed");
        const result = p.waitForResponse(
            (r) =>
                r.request().method() === "POST" &&
                r.url() === base + "/fr/write",
        );
        await p.click(".confession-write-form button[type=submit]");
        expect((await result).status()).toBe(201);
        await p.waitForSelector(".recovery-code code");
        await p.waitForLoadState();
        const labels = lang("fr")!.write;
        expect((await p.textContent("[data-public-signature]"))?.trim()).toBe(
            labels.write_signature_anonymous,
        );
        expect(await p.getAttribute("body", "data-copy-attempts")).toBeNull();
        await p.click("[data-copy-recovery]");
        expect(await p.textContent("[data-copy-status]")).toBe(
            labels.write_copied,
        );
        await p.click("[data-copy-recovery]");
        expect(await p.textContent("[data-copy-status]")).toBe(
            labels.write_copy_manual,
        );
        expect(await p.getAttribute("body", "data-copy-attempts")).toBe("2");
        expect(await draft()).toBeNull();
        expect(await fits()).toBe(true);
    } finally {
        await browser.close();
    }
});

test("owner-only edits are immutable, versioned and pending, even when two tabs post at once", async () => {
    const writer = await start();
    const published = await writer.post();
    expect(published.status).toBe(201);
    const id = await env.db
        .prepare("SELECT public_id FROM stories")
        .first<string>("public_id");
    const status = origin + "/az/my/" + id;
    const edit = status + "/revision";
    const owner = await env.mf.dispatchFetch(status, {
        headers: { Cookie: jar(writer.saved) },
    });
    expect(owner.status).toBe(200);
    privateResult(owner);
    const { document: d } = parseHTML(await owner.text());
    const form = d.querySelector('form[action$="/revision"]')!;
    expect(
        form
            .querySelector("[name=expected_lock_version]")
            ?.getAttribute("value"),
    ).toBe("1");
    expect(form.querySelector("#title")?.getAttribute("value")).toBe(
        "Synthetic title",
    );
    expect(
        form.querySelector("#author_display_name")?.getAttribute("value"),
    ).toBe("Synthetic author");
    const fields = new URLSearchParams({
        _token: writer.saved[proof]!,
        expected_lock_version: "1",
        title: "Revised synthetic",
        body: "Private edited text",
    });
    const stranger = await start();
    const copy = new URLSearchParams(fields);
    copy.set("_token", stranger.saved[proof]!);
    expect((await stranger.post(copy, edit)).status).toBe(404);
    const bad = new URLSearchParams(fields);
    bad.set("body", " ");
    const invalid = await writer.post(bad, edit);
    expect(invalid.status).toBe(422);
    privateResult(invalid);
    expect(
        parseHTML(await invalid.text()).document.querySelector(
            'details[open] #body[aria-invalid="true"]',
        ),
    ).not.toBeNull();
    const attempts = await Promise.all([
        writer.post(fields, edit),
        writer.post(fields, edit),
    ]);
    expect(attempts.map((r) => r.status).sort()).toEqual([302, 409]);
    expect(
        new URL(
            attempts.find((r) => r.status === 302)!.headers.get("location")!,
            origin,
        ).href,
    ).toBe(status);
    expect(
        (
            await env.db
                .prepare(
                    "SELECT revision,title,status FROM write_revisions ORDER BY revision",
                )
                .all()
        ).results,
    ).toEqual([
        { revision: 1, title: "Synthetic title", status: "cancelled" },
        { revision: 2, title: "Revised synthetic", status: "pending" },
    ]);
    expect(
        await env.db
            .prepare(
                "SELECT category_key,subtopic_key,response_expectation,age_confirmed_at,author_display_name FROM write_revisions WHERE revision=2",
            )
            .first(),
    ).toEqual({
        category_key: "family",
        subtopic_key: "mother",
        response_expectation: "advice",
        age_confirmed_at: now,
        author_display_name: "Synthetic author",
    });
    expect(
        await env.db
            .prepare("SELECT version,title,body,approved FROM stories")
            .first(),
    ).toEqual({ version: 2, title: "", body: "", approved: 0 });
    fields.set("expected_lock_version", "2");
    fields.set("author_display_name", "");
    await env.db
        .prepare(
            "UPDATE write_revisions SET status='rejected' WHERE revision=2",
        )
        .run();
    expect((await writer.post(fields, edit)).status).toBe(409);
    await env.db
        .prepare(
            "UPDATE write_revisions SET status='changes_requested' WHERE revision=2",
        )
        .run();
    expect((await writer.post(fields, edit)).status).toBe(302);
    expect(
        await env.db
            .prepare(
                "SELECT author_display_name FROM write_revisions WHERE revision=3",
            )
            .first("author_display_name"),
    ).toBeNull();
    fields.set("expected_lock_version", "3");
    await env.db.prepare("UPDATE ownership SET session_hash=NULL").run();
    expect((await writer.post(fields, edit)).status).toBe(404);
    expect(await count("write_revisions")).toBe(3);
});

test("legacy public revisions preserve approved text, inherited metadata and an unknown age date", async () => {
    const { saved, post } = await start();
    const id = crypto.randomUUID();
    const db = env.db;
    await db
        .prepare(
            "INSERT INTO stories(public_id,locale,category_key,subtopic,status,title,body,folded_title,folded_body,content_hash,author_display_name) VALUES(?,'az','family','mother','unpublished','Existing','Accepted','existing','accepted','synthetic','Synthetic byline')",
        )
        .bind(id)
        .run();
    await db
        .prepare(
            "INSERT INTO ownership(story,session_hash,recovery_hash) SELECT id,?,? FROM stories WHERE public_id=?",
        )
        .bind(hash("session:" + saved[session]), hash(crypto.randomUUID()), id)
        .run();
    await expect(
        db
            .prepare(
                "INSERT INTO write_revisions(story,revision,title,body,reviews_open,submitted_at,submission_key_hash,payload_fingerprint) SELECT id,1,'example','sample',1,?,'invalid','invalid' FROM stories WHERE public_id=?",
            )
            .bind(now, id)
            .run(),
    ).rejects.toThrow(/Age confirmation/);
    await db
        .prepare(
            "UPDATE stories SET status='public', approved=1, ever_public=1, published_at=?",
        )
        .bind(now)
        .run();
    const edit = origin + "/en/my/" + id + "/revision";
    const data = new URLSearchParams({
        _token: saved[proof]!,
        expected_lock_version: "1",
        title: "Corrected",
        body: "Private pending",
    });
    expect((await post(data, edit)).status).toBe(302);
    expect(
        await db
            .prepare("SELECT title,body,approved,version FROM stories")
            .first(),
    ).toEqual({ title: "Existing", body: "Accepted", approved: 1, version: 2 });
    expect(
        await db
            .prepare(
                "SELECT title,age_confirmed_at,author_display_name,category_key,subtopic_key FROM write_revisions",
            )
            .first(),
    ).toEqual({
        title: "Corrected",
        age_confirmed_at: null,
        author_display_name: "Synthetic byline",
        category_key: "family",
        subtopic_key: "mother",
    });
    await db.prepare("UPDATE stories SET status='withdrawn'").run();
    await db
        .prepare("UPDATE write_revisions SET status='changes_requested'")
        .run();
    data.set("expected_lock_version", "2");
    expect((await post(data, edit)).status).toBe(409);
    await db
        .prepare("UPDATE stories SET republish_requested_at=?")
        .bind(now)
        .run();
    expect((await post(data, edit)).status).toBe(302);
    expect(await count("write_revisions")).toBe(2);
});

test("general pages expire local drafts across tabs without losing live editor text", async () => {
    const chrome =
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    const browser = await chromium.launch({
        executablePath: existsSync(chrome) ? chrome : undefined,
    });
    try {
        const base = (await env.mf.ready).origin;
        const context = await browser.newContext({ serviceWorkers: "block" });
        await context.route("**/*", (route) =>
            route
                .request()
                .url()
                .startsWith(base + "/")
                ? route.continue()
                : route.abort(),
        );
        // Install one clock before either document runs its startup handlers.
        const savedAt = Date.now();
        const expiresAt = savedAt + 7 * 86400000;
        await context.clock.setFixedTime(savedAt);
        const reader = await context.newPage();
        const editor = await context.newPage();
        const guest = "lavbe-confession-draft:guest";
        const other = "lavbe-confession-draft:" + "a".repeat(64);
        const stored = (name: string) =>
            reader.evaluate((key) => localStorage.getItem(key), name);
        // A different renderer can observe a storage update later. Poll only
        // reads, never retry a lifecycle event or trigger cleanup in the reader.
        const readerBody = async () => {
            const value = await stored(guest);
            return value === null ? null : JSON.parse(value).body;
        };
        const observe = { timeout: 3000 };
        await editor.goto(base + "/az/write");
        const expired = JSON.stringify({
            version: 2,
            expiresAt: savedAt - 60000,
            body: "Synthetic expired",
        });
        const fresh = JSON.stringify({
            version: 2,
            expiresAt,
            body: "Synthetic account",
        });
        await editor.evaluate(
            ({ guest, other, expired, fresh }) => {
                localStorage.setItem(guest, expired);
                localStorage.setItem(other, fresh);
                localStorage.setItem("unrelated", expired);
            },
            { guest, other, expired, fresh },
        );
        await reader.goto(base + "/az/search");
        expect(await stored(guest)).toBeNull();
        expect(await stored(other)).toBe(fresh);
        expect(await stored("unrelated")).toBe(expired);
        await editor.check("[data-draft-opt-in]");
        await editor.fill("#body", "Synthetic text");
        await reader.goto(base + "/az/");
        await editor.fill("#body", "Synthetic newer text");
        await expect.poll(readerBody, observe).toBe("Synthetic newer text");
        const latest = await stored(guest);
        expect(JSON.parse(latest!).expiresAt).toBe(expiresAt);
        await context.clock.setFixedTime(expiresAt - 1);
        await reader.evaluate(() => window.dispatchEvent(new Event("focus")));
        expect(await stored(guest)).toBe(latest);
        expect(await stored(other)).toBe(fresh);

        const resumedAt = savedAt + 8 * 86400000;
        await context.clock.setFixedTime(resumedAt);
        const result = await editor.evaluate(
            ({ guest, other }) => {
                const at = Date.now();
                const previous = [guest, other].map(
                    (key) =>
                        JSON.parse(localStorage.getItem(key) ?? "null")
                            ?.expiresAt,
                );
                window.dispatchEvent(
                    new PageTransitionEvent("pageshow", { persisted: true }),
                );
                // Synchronous removal is mandatory in the originating tab.
                return {
                    at,
                    previous,
                    removed: [guest, other].map(
                        (key) => localStorage.getItem(key) === null,
                    ),
                    unrelated: localStorage.getItem("unrelated"),
                };
            },
            { guest, other },
        );
        expect(result).toEqual({
            at: resumedAt,
            previous: [expiresAt, expiresAt],
            removed: [true, true],
            unrelated: expired,
        });
        expect(await editor.inputValue("#body")).toBe("Synthetic newer text");
        await expect.poll(() => stored(guest), observe).toBeNull();
        await expect.poll(() => stored(other), observe).toBeNull();
        expect(await stored("unrelated")).toBe(expired);
        await editor.fill("#body", "Synthetic after expiry");
        await expect.poll(readerBody, observe).toBe("Synthetic after expiry");
    } finally {
        await browser.close();
    }
});

test("only a matching, unchanged device grant can be delivered again", async () => {
    const first = await start();
    first.data.set("remember_device", "1");
    const lost = await first.post();
    expect(lost.status).toBe(201);
    const initial = cookies(lost)[device];
    expect(!!initial).toBe(true);
    const retry = new URLSearchParams(first.data);
    retry.set("draft_attempt", first.attempt);
    retry.set("idempotency_key", (await start()).data.get("idempotency_key")!);
    const check = async (
        body: URLSearchParams,
        status: number,
        reissued = false,
    ) => {
        const response = await first.post(body);
        expect(response.status).toBe(status);
        const received = cookies(response)[device];
        expect(reissued ? received === initial : !received).toBe(true);
    };
    await check(retry, 200, true);
    await check(first.data, 200, true);
    first.saved[device] = initial;
    await check(retry, 200);
    delete first.saved[device];
    const declined = new URLSearchParams(retry);
    declined.delete("remember_device");
    await check(declined, 200);
    const changed = new URLSearchParams(first.data);
    changed.set("title", "Different title");
    await check(changed, 409);
    changed.set("draft_attempt", first.attempt);
    await check(changed, 409);
    await env.db.prepare("UPDATE ownership SET credential_version=2").run();
    await check(retry, 200);
    await env.db
        .prepare("UPDATE ownership SET session_hash=NULL,device_hash=NULL")
        .run();
    await check(retry, 409);
    await check(first.data, 409);
    expect(await count("stories")).toBe(1);
});

test("a draft retry shares the original uniqueness constraint but cannot replace owner proof", async () => {
    const first = await start();
    const other = await start();
    const retry = new URLSearchParams(first.data);
    retry.set("draft_attempt", first.attempt);
    retry.set("idempotency_key", other.data.get("idempotency_key")!);
    const changed = new URLSearchParams(retry);
    changed.set("draft_attempt", first.attempt + "a");
    expect((await first.post(changed)).status).toBe(409);
    expect(
        (
            await other.post(
                new URLSearchParams([
                    ...other.data,
                    ["draft_attempt", first.attempt],
                ]),
            )
        ).status,
    ).toBe(409);
    expect(await count("stories")).toBe(0);
    const outcomes = await Promise.all([
        first.post(),
        first.post(retry, origin + "/fr/write"),
    ]);
    expect(outcomes.map((r) => r.status).sort()).toEqual([200, 201]);
    const duplicate = await outcomes.find((r) => r.status === 200)!.text();
    expect(duplicate.includes("recovery-code")).toBe(false);
    expect(duplicate.includes(first.data.get("body")!)).toBe(false);
    for (const name of ["stories", "ownership", "write_revisions"])
        expect(await count(name)).toBe(1);
    // A retry cannot upgrade an originally session-only submission.
    retry.set("remember_device", "1");
    const optedInLater = await first.post(retry);
    expect(optedInLater.status).toBe(200);
    expect(device in cookies(optedInLater)).toBe(false);
    retry.set("title", "Synthetic edited title");
    expect((await first.post(retry)).status).toBe(409);
    retry.set("title", first.data.get("title")!);
    await env.db
        .prepare("UPDATE ownership SET session_hash=?")
        .bind(hash("revoked"))
        .run();
    expect((await first.post(retry)).status).toBe(409);
    expect((await first.post()).status).toBe(409);
    expect(await count("stories")).toBe(1);
});

test("an opted-in draft survives a lost 201, reload and interface language change without a second story", async () => {
    const chrome =
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    const browser = await chromium.launch({
        executablePath: existsSync(chrome) ? chrome : undefined,
    });
    try {
        const base = (await env.mf.ready).origin;
        const page = await browser.newPage({ serviceWorkers: "block" });
        const statuses: number[] = [];
        let drop = true;
        page.on("response", (response) => {
            if (response.request().method() === "POST")
                statuses.push(response.status());
        });
        await page.route("**/*", async (route) => {
            const request = route.request();
            if (!request.url().startsWith(base + "/")) return route.abort();
            if (request.method() !== "POST" || !drop) return route.continue();
            drop = false;
            // route.fetch() can apply Set-Cookie even if the page never sees
            // the response. Deliver the request outside the browser cookie jar.
            const result = await env.mf.dispatchFetch(request.url(), {
                method: "POST",
                headers: await request.allHeaders(),
                body: request.postData(),
                redirect: "manual",
            });
            statuses.push(result.status);
            await result.body?.cancel();
            return route.abort();
        });
        const remembered = async () =>
            (await page.context().cookies(base)).find((c) => c.name === device);
        await page.goto(base + "/az/write");
        const raw = await page.inputValue("input[name=idempotency_key]");
        const form = page.locator(".confession-write-form");
        const body = "Synthetic lost response";
        const submit = async () => {
            await page.check("#age_confirmed");
            await form.locator("button[type=submit]").click();
        };
        await page.fill("#body", body);
        await page.fill("#title", "Synthetic retry");
        await page.check("[data-draft-opt-in]");
        await page.check("[name=remember_device]");
        await submit();
        await page.waitForSelector("[data-confession-draft]:not([aria-busy])");
        expect(statuses).toEqual([201]);
        expect(!!(await remembered())).toBe(false);
        expect(await count("stories")).toBe(1);
        expect(
            await page.evaluate(
                (value) =>
                    [
                        ...Object.values(localStorage),
                        ...Object.values(sessionStorage),
                    ].some((s) => s.includes(value)),
                raw,
            ),
        ).toBe(false);
        await page.reload();
        await page.goto(base + "/fr/write");
        expect(await page.inputValue("#body")).toBe(body);
        expect(await page.inputValue("#content_locale")).toBe("az");
        expect(await page.isChecked("#age_confirmed")).toBe(false);
        expect(await page.isChecked("[name=remember_device]")).toBe(false);
        await page.check("[name=remember_device]");
        expect(statuses).toEqual([201]);
        await submit();
        await page.waitForSelector(".submission-result");
        expect(statuses).toEqual([201, 200]);
        expect(await page.locator(".recovery-code").count()).toBe(0);
        expect(
            await page.evaluate(() =>
                localStorage.getItem("lavbe-confession-draft:guest"),
            ),
        ).toBeNull();
        for (const name of ["stories", "ownership", "write_revisions"])
            expect(await count(name)).toBe(1);

        // A fresh session must be able to manage the story using only the
        // device cookie actually delivered to Chromium on the retry.
        const id = await env.db
            .prepare("SELECT public_id FROM stories")
            .first<string>("public_id");
        const owner = base + "/az/my/" + id;
        const cookie = await remembered();
        expect((await env.mf.dispatchFetch(owner)).status).toBe(404);
        const restored = await env.mf.dispatchFetch(owner, {
            headers: { Cookie: cookie ? device + "=" + cookie.value : "" },
        });
        expect(restored.status).toBe(200);

        // Editing after another lost response must not silently create a
        // second story. Starting over only prepares a new, unsent form.
        drop = true;
        statuses.length = 0;
        await page.goto(base + "/az/write");
        await page.fill("#title", "Synthetic second case");
        await page.fill("#body", body);
        await page.check("[data-draft-opt-in]");
        await submit();
        const idle = () =>
            page.waitForSelector("[data-confession-draft]:not([aria-busy])");
        await idle();
        await page.reload();
        await page.fill("#body", "Changed synthetic text");
        page.once("dialog", (d) => d.dismiss());
        await submit();
        await idle();
        expect(statuses).toEqual([201, 409]);
        expect(await page.inputValue("#body")).toBe("Changed synthetic text");
        expect(await count("stories")).toBe(2);
        page.once("dialog", (d) => d.accept());
        await submit();
        await idle();
        expect(statuses).toEqual([201, 409, 409]);
        expect(await page.isChecked("#age_confirmed")).toBe(false);
        expect(await page.inputValue("#body")).toBe("Changed synthetic text");
        expect(await count("stories")).toBe(2);
        await submit();
        await page.waitForSelector(".submission-result");
        expect(statuses).toEqual([201, 409, 409, 201]);
        expect(await count("stories")).toBe(3);
    } finally {
        await browser.close();
    }
});
