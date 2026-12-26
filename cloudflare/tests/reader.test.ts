import { readerLimitSql } from "../src/session";
import { expect, test, afterEach, beforeEach } from "vitest";
import { randomUUID, randomBytes, createHash, createHmac } from "node:crypto";
import { parseHTML } from "linkedom";
import { lab, origin, now } from "./lab";
import { languages } from "../src/data";
import catalog from "../.generated/catalog.json";
const key = "base64:" + randomBytes(32).toString("base64");
const stories = Array.from({ length: catalog.reader.pageSize + 2 }, (_, i) => ({
    public_id: randomUUID(),
    locale: i % 2 ? "en" : "az",
    category_key: "family",
    subtopic: "mother",
    status: "public",
    title: "Synthetic item " + i,
    body: "Synthetic body " + i,
    published_at: now,
}));
let env: Awaited<ReturnType<typeof lab>>;
beforeEach(async () => {
    env = await lab(stories, true, key);
});
afterEach(async () => {
    await env?.mf.dispose();
});
const token = () => randomBytes(32).toString("base64url");
const command = () => randomBytes(16).toString("hex");
const hash = (value: string) =>
    createHash("sha256").update(value).digest("hex");
const proof = (s: string) => createHmac("sha256", key).update(s).digest("hex");
function browser() {
    const csrf = token(),
        sid = token();
    const cookie =
        "__Host-lavbe-csrf=" + csrf + "; __Host-lavbe-session=" + sid;
    const post = (
        path: string,
        data: Record<string, string>,
        headers: Record<string, string> = {},
    ) =>
        env.mf.dispatchFetch(origin + path, {
            method: "POST",
            redirect: "manual",
            headers: {
                Origin: origin,
                Cookie: cookie,
                "Content-Type": "application/x-www-form-urlencoded",
                ...headers,
            },
            body: new URLSearchParams({ _token: csrf, ...data }).toString(),
        });
    const get = (path: string, headers: Record<string, string> = {}) =>
        env.mf.dispatchFetch(origin + path, {
            redirect: "manual",
            headers: { Cookie: cookie, ...headers },
        });
    return { csrf, sid, post, get };
}
test("root negotiates supported tags, aliases, quality, fallback and cookie precedence without redirecting deep links", async () => {
    const { get } = browser();
    for (const l of languages) {
        const root = await get("/", {
            "Accept-Language": "xx, " + l.code + ";q=0.9,en;q=0.1",
        });
        expect(root.status).toBe(302);
        expect(root.headers.get("Location")).toBe(origin + "/" + l.segment);
        expect(root.headers.get("Cache-Control")).toContain("no-store");
        const legacy = await get("/" + l.segment + "/fiction/family");
        expect(legacy.status).toBe(301);
        expect(legacy.headers.get("location")).toBe(
            origin + "/" + l.segment + "/topics/family",
        );
    }
    for (const [accept, to] of [
        ["pt", "pt-br"],
        ["no-NO", "nb"],
        ["en;q=0,az-AZ;q=0.6", "az"],
        ["fr;q=11,xx", "tr"],
        ["ja;q=0,ru;q=.9", "tr"],
    ]) {
        const r = await get("/", {
            "Accept-Language": accept,
            "CF-IPCountry": "TR",
        });
        expect(r.headers.get("location")).toBe(origin + "/" + to);
    }
    const r = await get("/", {
        Cookie: "lavbe_locale=az",
        "Accept-Language": "fr",
    });
    expect(r.headers.get("location")).toBe(origin + "/az");
    expect((await get("/de/write", { Cookie: "lavbe_locale=az" })).status).toBe(
        200,
    );
});
test("language switch retains only valid navigation parameters and rejects tampered tokens", async () => {
    const { post } = browser();
    const path = "/az/language";
    const data = {
        locale: "en",
        return_to: "/az/write?category=family&subtopic=mother&q=private",
    };
    for (const headers of [
        { Origin: "null" },
        { Origin: "https://example.invalid" },
        { "Sec-Fetch-Site": "cross-site" },
        { Cookie: "" },
    ] as Record<string, string>[]) {
        expect((await post(path, data, headers)).status).toBe(403);
    }
    expect((await post(path, { ...data, _token: token() })).status).toBe(403);
    const ok = await post(path, data, {
        Origin: "null",
        "Sec-Fetch-Site": "same-origin",
    });
    expect(ok.status).toBe(303);
    expect(ok.headers.get("location")).toBe(
        "/en/write?category=family&subtopic=mother",
    );
    expect(ok.headers.get("set-cookie")).toContain("lavbe_locale=en;");
    for (const [from, to] of [
        ["//example.invalid/write", "/en"],
        ["/az/my?section=comments", "/en/my?section=comments"],
        [
            "/az/topics/family/mother?sort=popular&page=2",
            "/en/topics/family/mother?sort=popular",
        ],
        ["/az/search?q=private", "/en/search"],
        ["/az/about?ignore=1", "/en/about"],
        ["/az/contact", "/en/contact"],
        ["/az/editorial-policy", "/en/editorial-policy"],
        ["/az/about/extra", "/en"],
        ["/az/constructor", "/en"],
        [
            "/az/write?category=family&subtopic=missing",
            "/en/write?category=family",
        ],
        ["/az/my/" + stories[0].public_id, "/en"],
    ]) {
        expect(
            (await post(path, { ...data, return_to: from })).headers.get(
                "location",
            ),
        ).toBe(to);
    }
});
test("language selection keeps the seven legal documents across all locales, not unrelated copy keys", async () => {
    const { post } = browser();
    // Each locale models a different visitor. A single visitor is limited to 60 changes per minute.
    for (const [i, { segment }] of languages.entries()) {
        const locale = segment === "en" ? "az" : "en";
        for (const page of [
            "terms",
            "community",
            "privacy",
            "cookies",
            "illegal_content",
            "data_request",
            "operator",
        ]) {
            const r = await post(
                "/" + segment + "/language",
                {
                    locale,
                    return_to: "/" + segment + "/legal/" + page + "?ignore=1",
                },
                { "CF-Connecting-IP": "192.0.2." + (i + 1) },
            );
            expect(r.status).toBe(303);
            expect(r.headers.get("location")).toBe(
                "/" + locale + "/legal/" + page,
            );
        }
    }
    for (const return_to of [
        "/az/legal/rights",
        "/az/legal/unknown_page",
        "/az/legal/data_request/extra",
        "//outside.example/az/legal/data_request",
        "/en/legal/data_request",
    ]) {
        const r = await post("/az/language", { locale: "en", return_to });
        expect(r.headers.get("location")).toBe("/en");
    }
});
test("a removed story still offers a working protected language form", async () => {
    const { get, post, csrf } = browser();
    const story = stories[0]!;
    await env.db
        .prepare(
            "UPDATE stories SET status='deleted', ever_public=1, deleted_at=? WHERE public_id=?",
        )
        .bind(now, story.public_id)
        .run();
    const gone = await get("/az/confession/" + story.public_id);
    expect(gone.status).toBe(410);
    expect(gone.headers.get("cache-control")).toContain("no-store");
    const html = await gone.text();
    expect(html).not.toContain(story.body);
    expect(html).not.toContain(story.title);
    const form = parseHTML(html).document.querySelector(
        "form.language-picker",
    )!;
    const field = (name: string) =>
        form.querySelector('[name="' + name + '"]')?.getAttribute("value") ??
        "";
    expect(field("_token")).toBe(csrf);
    const data = {
        _token: field("_token"),
        locale: "en",
        return_to: field("return_to"),
    };
    const action = form.getAttribute("action")!;
    expect((await post(action, { ...data, _token: "" })).status).toBe(403);
    const result = await post(action, data);
    expect(result.status).toBe(303);
    expect(result.headers.get("location")).toBe("/en");
});
test("concurrent support, old command replay, private multi-locale pagination and immediate hiding", async () => {
    const a = browser(),
        b = browser();
    const path = (i: number) =>
        "/" + stories[i].locale + "/confession/" + stories[i].public_id;
    const send = (i: number, k = command(), action = "support") =>
        a.post(path(i) + "/support", { action, idempotency_key: k });
    const k = command();
    expect(
        (await Promise.all([send(0, k), send(0, k), send(0)])).map(
            (r) => r.status,
        ),
    ).toEqual([302, 302, 302]);
    const count = () =>
        env.db
            .prepare("SELECT active_supports FROM stories WHERE id=1")
            .first("active_supports");
    expect(await count()).toBe(1);
    const form = async (who: ReturnType<typeof browser>) =>
        parseHTML(await (await who.get(path(0))).text())
            .document.querySelector('[data-reader-reaction="support"] button')
            ?.getAttribute("aria-pressed");
    expect(await form(a)).toBe("true");
    expect(await form(b)).toBe("false");
    await send(0, command(), "unsupport");
    await send(0, k);
    expect(await count()).toBe(0);
    for (let i = 0; i < stories.length; i++)
        expect((await send(i)).status).toBe(302);
    const list = async (who: ReturnType<typeof browser>, n = 1) => {
        const r = await who.get("/az/supported?page=" + n);
        expect(r.status).toBe(200);
        expect(r.headers.get("X-Robots-Tag")).toContain("noindex");
        expect(r.headers.get("Cache-Control")).toContain("no-store");
        return parseHTML(await r.text()).document.querySelector("main")!
            .textContent!;
    };
    const first = await list(a),
        second = await list(a, 2);
    const english = parseHTML(
        await (await a.get("/az/supported")).text(),
    ).document.querySelector('.story-card[lang="en"]');
    expect(
        english?.querySelector(".story-title a")?.getAttribute("href"),
    ).toContain("/en/confession/");
    expect(english?.querySelector("time")?.getAttribute("lang")).toBe("az");
    expect(
        english?.querySelector(".story-topic")?.getAttribute("href"),
    ).toContain("/az/topics/family");
    expect(first).toContain(stories.at(-1)!.title);
    expect(second).toContain(stories[0].title);
    expect(await list(b)).not.toContain("Synthetic item");
    await env.db
        .prepare("UPDATE stories SET status='hidden' WHERE id IN (1,2)")
        .run();
    expect((await send(0)).status).toBe(404);
    expect((await a.get("/az/supported?page=2")).status).toBe(404);
    expect(await list(a)).not.toContain(stories[0].title);
});
test("private records across languages, re-review only, idempotency, forgetting and proof rotation", async () => {
    const a = browser(),
        b = browser(),
        id = stories[0].public_id,
        base = "/fr/my/" + id;
    const code = token(),
        sid = hash("session:" + a.sid);
    await env.db
        .prepare(
            "INSERT INTO ownership(story,session_hash,recovery_hash) VALUES(1,?,?)",
        )
        .bind(sid, proof(code))
        .run();
    await env.db
        .prepare(
            "INSERT INTO reader_comments(story,public_id,author_alias,body,owner_hash,status) VALUES(1,?,'Lab','Private comment',?,'unpublished')",
        )
        .bind(randomUUID(), sid)
        .run();
    const page = async (path: string) =>
        parseHTML(await (await a.get(path)).text()).document.querySelector(
            "main",
        )!.textContent!;
    expect(await page("/az/my")).toContain(stories[0].title);
    const comments = await page("/fr/my/device?section=comments");
    expect(comments).toContain("Lab");
    expect(comments).not.toContain("Private comment");
    const owned = parseHTML(await (await a.get("/fr/my")).text()).document;
    const card = owned.querySelector(
        ".device-confession-list article.feed-card",
    )!;
    expect(card.querySelector("h2 a")?.getAttribute("href")).toBe(
        "/az/my/" + id,
    );
    expect(card.querySelector("time")?.textContent).toBe(
        stories[0].published_at.slice(0, 10),
    );
    expect((await b.get(base)).status).toBe(404);
    expect(await page(base)).toContain(stories[0].body);
    const toggle = { idempotency_key: command(), open: "0" };
    expect((await b.post(base + "/reviews", toggle)).status).toBe(404);
    expect((await a.post(base + "/reviews", toggle)).status).toBe(302);
    expect(
        (await a.post(base + "/reviews", { ...toggle, open: "1" })).status,
    ).toBe(409);
    const withdraw = {
        expected_lock_version: "1",
        idempotency_key: command(),
        confirm_withdraw: "1",
    };
    for (let i = 0; i < 2; i++)
        expect((await a.post(base + "/withdraw", withdraw)).status).toBe(302);
    const restore = {
        idempotency_key: command(),
        expected_lock_version: "3",
        confirm_republish: "1",
    };
    for (let i = 0; i < 2; i++)
        expect((await a.post(base + "/republish", restore)).status).toBe(302);
    expect(
        await env.db
            .prepare("SELECT status FROM write_revisions WHERE story=1")
            .first("status"),
    ).toBe("pending");
    expect((await a.get("/az/confession/" + id)).status).toBe(404);
    const forgot = await a.post("/fr/my/device/forget", {});
    expect(forgot.status).toBe(302);
    expect((await a.get(base)).status).toBe(404);
    expect(await page("/fr/my?section=comments")).not.toContain(
        "Private comment",
    );
    const claim = await b.post("/fr/my/recover", { recovery_code: code });
    expect(claim.status).toBe(200);
    const rotated = claim.headers
        .getSetCookie()
        .find((s) => s.startsWith("__Host-lavbe-session="))!
        .split(";")[0]!;
    expect((await b.get(base)).status).toBe(404);
    expect((await b.get(base, { Cookie: rotated })).status).toBe(200);
    expect(
        (await a.post("/az/my/recover", { recovery_code: code })).status,
    ).toBe(404);
    expect((await a.get(base)).status).toBe(404);
});

test("the local scheduled event prunes expired hashes and flash data without removing current rows", async () => {
    const timestamp = Date.parse(now.replace(" ", "T") + "Z");
    await env.db.batch([
        env.db
            .prepare(
                "INSERT INTO reader_limits VALUES('expired',1,0),('live',2,?)",
            )
            .bind(timestamp / 1000 + 100),
        env.db
            .prepare(
                "INSERT INTO write_form_flash VALUES('expired',x'01',x'01',0),('live',x'01',x'01',?)",
            )
            .bind(timestamp / 1000 + 100),
        env.db
            .prepare(
                "INSERT INTO reader_uniques VALUES(1,'expired','2000-01-01 00:00:00'),(1,'live',?)",
            )
            .bind(now),
    ]);
    const worker = await env.mf.getWorker();
    for (let i = 0; i < 2; i++)
        await worker.scheduled({
            cron: "30 3 * * *",
            scheduledTime: timestamp,
        });
    for (const [table, field] of [
        ["reader_uniques", "reader_hash"],
        ["reader_limits", "bucket"],
        ["write_form_flash", "token_hash"],
    ]) {
        const rows = await env.db
            .prepare("SELECT " + field + " AS k FROM " + table)
            .all();
        expect(rows.results).toEqual([{ k: "live" }]);
    }
});

test("missing session never creates a new participant on retry and support conflicts stay private", async () => {
    const who = browser(),
        path = "/az/confession/" + stories[0].public_id;
    const clear = { Cookie: "__Host-lavbe-csrf=" + who.csrf };
    const form = { action: "support", idempotency_key: command() };
    for (const [suffix, data] of [
        ["/support", form],
        [
            "/comments",
            { idempotency_key: command(), body: "Synthetic message" },
        ],
        [
            "/comments/" + randomUUID() + "/reaction",
            { idempotency_key: command(), action: "react" },
        ],
    ] as const) {
        const denied = await who.post(path + suffix, data, clear);
        expect(denied.status).toBe(403);
        expect(
            denied.headers
                .get("set-cookie")
                ?.includes("__Host-lavbe-session=") ?? false,
        ).toBe(false);
    }
    expect((await who.post(path + "/support", form)).status).toBe(302);
    const conflict = { ...form, action: "unsupport" };
    expect((await who.post(path + "/support", conflict)).status).toBe(409);
    expect(
        (await who.post(path.replace("/az/", "/ja/") + "/support", conflict))
            .status,
    ).toBe(404);
    expect(
        await env.db
            .prepare("SELECT active_supports FROM stories WHERE id=1")
            .first("active_supports"),
    ).toBe(1);
    await env.db.prepare("UPDATE stories SET status='hidden' WHERE id=1").run();
    expect((await who.post(path + "/support", conflict)).status).toBe(404);
});

test("recovery and submission limits survive a change of language, target or browser", async () => {
    const attempts = catalog.limits.actions.guest_recovery.attempts;
    const id = stories[0].public_id;
    for (let n = 0; n < attempts; n++) {
        const p = n % 2 ? "/en/my/" + id + "/recover" : "/az/my/recover";
        expect(
            (await browser().post(p, { recovery_code: token() })).status,
        ).toBe(404);
    }
    const denied = await browser().post("/de/my/recover", {
        recovery_code: token(),
    });
    expect(denied.status).toBe(429);
    expect(Number(denied.headers.get("Retry-After"))).toBeGreaterThan(0);
    const comments = catalog.limits.actions.comment.attempts;
    for (let n = 0; n <= comments; n++) {
        const story = stories[n % 2];
        const res = await browser().post(
            "/" + story.locale + "/confession/" + story.public_id + "/comments",
            {
                idempotency_key: command(),
                body: "Synthetic message " + n,
            },
        );
        expect(res.status).toBe(n < comments ? 201 : 429);
    }
    expect(
        await env.db
            .prepare("SELECT count(*) n FROM reader_comments")
            .first("n"),
    ).toBe(comments);
    expect(
        await env.db.prepare("SELECT count(*) n FROM reader_limits").first("n"),
    ).toBe(2);
});

test("a hidden comment can be appealed only on a live thread, deleted rows and accounts awaiting transfer cannot be claimed", async () => {
    const a = browser(),
        b = browser(),
        id = randomUUID(),
        code = token(),
        path = "/az/comment/" + id;
    const sid = hash("session:" + a.sid);
    await env.db
        .prepare(
            "INSERT INTO reader_comments(story,public_id,author_alias,body,owner_hash,recovery_hash,status) VALUES(1,?,'Synthetic','Private sample',?,?,'hidden')",
        )
        .bind(id, sid, proof(code))
        .run();
    await env.db
        .prepare(
            "INSERT INTO moderation_decisions(target_type,target_id,story,decision,resulting_lock_version,created_at) VALUES('comment',1,1,'hide_comment',1,?)",
        )
        .bind(now)
        .run();
    const link = "/az/appeal/comment/" + id;
    expect((await (await a.get(path)).text()).includes(link)).toBe(true);
    expect((await b.get(path)).status).toBe(404);
    await env.db.prepare("UPDATE stories SET status='hidden' WHERE id=1").run();
    expect((await (await a.get(path)).text()).includes(link)).toBe(false);
    const closed = async () => {
        expect((await a.get(path)).status).toBe(404);
        expect(
            (await (await a.get("/en/my?section=comments")).text()).includes(
                "Private sample",
            ),
        ).toBe(false);
        expect(
            (
                await a.post(path + "/withdraw", {
                    idempotency_key: command(),
                    confirm_withdraw: "1",
                })
            ).status,
        ).toBe(404);
        expect(
            (await b.post(path + "/recover", { recovery_code: code })).status,
        ).toBe(404);
        expect(
            (await b.post("/de/my/recover", { recovery_code: code })).status,
        ).toBe(404);
    };
    await env.db
        .prepare("UPDATE stories SET status='deleted' WHERE id=1")
        .run();
    await closed();
    await env.db.prepare("UPDATE stories SET status='public' WHERE id=1").run();
    await env.db.prepare("UPDATE reader_comments SET status='deleted'").run();
    await closed();
    await env.db
        .prepare(
            "INSERT INTO transfer_accounts(id,login_hash,password_hash,had_staff_grant) VALUES ('a',?,'unavailable',0)",
        )
        .bind(hash(token()))
        .run();
    await env.db
        .prepare("UPDATE reader_comments SET status='hidden',legacy_owner='a'")
        .run();
    await closed();
    expect(
        await env.db
            .prepare("SELECT credential_version FROM reader_comments")
            .first("credential_version"),
    ).toBe(1);
});

test("withdrawing a discussion clears its text, blocks orphaned replies and cannot replay under another owner", async () => {
    const a = browser(),
        b = browser(),
        root = randomUUID(),
        live = randomUUID(),
        pending = randomUUID();
    const sid = hash("session:" + a.sid);
    const add = (id: string, parent: number | null, status: string) =>
        env.db
            .prepare(
                "INSERT INTO reader_comments(story,public_id,author_alias,body,owner_hash,status,parent,approved,published_at,response,response_approved) VALUES (1,?,'Synthetic','Synthetic private thread',?,?,?,?,?,'Synthetic reply',1)",
            )
            .bind(id, sid, status, parent, Number(status === "public"), now);
    await env.db.batch([
        add(root, null, "public"),
        add(live, 1, "public"),
        add(pending, 1, "unpublished"),
        env.db
            .prepare(
                "INSERT INTO reader_response_revisions(comment,command,revision,body,submitted_at) VALUES(2,?,1,'Pending author reply',?)",
            )
            .bind(command(), now),
    ]);
    const route = "/az/comment/" + root + "/withdraw",
        form = { idempotency_key: command(), confirm_withdraw: "1" };
    const results = await Promise.all([
        a.post(route, form),
        a.post(route, form),
    ]);
    expect(results.map((r) => r.status)).toEqual([302, 302]);
    expect((await b.post(route, form)).status).toBe(404);
    const rows = await env.db
        .prepare(
            "SELECT status,version,approved,length(body) n,response_approved,response IS NULL AS erased FROM reader_comments ORDER BY id",
        )
        .all();
    expect(rows.results).toEqual(
        ["withdrawn", "hidden", "rejected"].map((status) => ({
            status,
            version: 2,
            approved: 0,
            n: 0,
            response_approved: 0,
            erased: 1,
        })),
    );
    expect(
        await env.db
            .prepare("SELECT status FROM reader_response_revisions")
            .first("status"),
    ).toBe("cancelled");
    expect(
        await env.db
            .prepare("SELECT version FROM stories WHERE id=1")
            .first("version"),
    ).toBe(3);
    const publicUrl = "/az/confession/" + stories[0].public_id;
    const html = await (await b.get(publicUrl)).text();
    expect(
        html.includes("Synthetic private thread") ||
            html.includes("Synthetic reply") ||
            html.includes("Pending author reply"),
    ).toBe(false);
    expect(
        (
            await b.post(publicUrl + "/comments", {
                body: "Fixture",
                idempotency_key: command(),
                parent_public_id: root,
            })
        ).status,
    ).toBe(404);
    expect(
        (
            await b.post(publicUrl + "/comments/" + live + "/reaction", {
                action: "react",
                idempotency_key: command(),
            })
        ).status,
    ).toBe(404);
    expect(
        (await (await a.get("/az/comment/" + live)).text()).includes(
            "/appeal/comment/",
        ),
    ).toBe(false);
});

test("successful recovery rotates just the claimant's session and preserves their other grants, reactions and replay receipts", async () => {
    const a = browser(),
        b = browser(),
        stranger = browser(),
        root = randomUUID();
    const own = hash("session:" + a.sid),
        other = hash("session:" + b.sid),
        code = token();
    const first = "/az/my/" + stories[0].public_id,
        second = "/fr/my/" + stories[1].public_id,
        separate = "/az/my/" + stories[2].public_id;
    const story = "/az/confession/" + stories[0].public_id,
        reaction = story + "/comments/" + root + "/reaction";
    await env.db.batch([
        env.db
            .prepare(
                "INSERT INTO ownership(story,session_hash,recovery_hash) VALUES (1,?,?),(2,?,?),(3,?,?)",
            )
            .bind(own, proof(code), own, proof(token()), other, proof(token())),
        env.db
            .prepare(
                "INSERT INTO reader_comments(story,public_id,author_alias,body,status,approved,published_at) VALUES(1,?,'Sample','Sample','public',1,?)",
            )
            .bind(root, now),
    ]);
    const support = { action: "support", idempotency_key: command() };
    const react = { action: "react", idempotency_key: command() };
    const post = {
        body: "Synthetic private response",
        idempotency_key: command(),
    };
    expect((await a.post(story + "/support", support)).status).toBe(302);
    expect((await a.post(reaction, react)).status).toBe(302);
    expect((await a.post(story + "/comments", post)).status).toBe(201);
    const failed = await stranger.post("/az/my/recover", {
        recovery_code: token(),
        remember_device: "1",
    });
    expect(failed.status).toBe(404);
    expect(failed.headers.has("set-cookie")).toBe(false);
    const claim = { recovery_code: code };
    const both = await Promise.all([
        a.post("/az/my/recover", claim),
        a.post("/de/my/recover", claim),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 404]);
    expect(both.find((r) => r.status === 404)!.headers.has("set-cookie")).toBe(
        false,
    );
    const rotated = both
        .find((r) => r.status === 200)!
        .headers.getSetCookie()
        .find((s) => s.startsWith("__Host-lavbe-session="))!;
    expect(
        rotated.includes("HttpOnly") &&
            rotated.includes("Secure") &&
            rotated.includes("SameSite=Strict"),
    ).toBe(true);
    const current = {
        Cookie: "__Host-lavbe-csrf=" + a.csrf + "; " + rotated.split(";")[0],
    };
    for (const path of [first, second]) {
        expect((await a.get(path)).status).toBe(404);
        expect((await a.get(path, current)).status).toBe(200);
        expect((await b.get(path)).status).toBe(404);
    }
    expect((await b.get(separate)).status).toBe(200);
    expect((await a.get(separate, current)).status).toBe(404);
    const owned = await env.db
        .prepare(
            "SELECT public_id,author_alias FROM reader_comments WHERE body=?",
        )
        .bind(post.body)
        .first<{ public_id: string; author_alias: string }>();
    expect(owned).toBeTruthy();
    const saved = async (headers: Record<string, string>) => {
        const listing = await (
            await a.get("/az/my?section=comments", headers)
        ).text();
        expect(listing.includes(post.body)).toBe(false);
        const link = parseHTML(listing).document.querySelector(
            'main a[href$="/comment/' + owned!.public_id + '"]',
        );
        if (link) expect(link.textContent).toContain(owned!.author_alias);
        return !!link;
    };
    expect(await saved({})).toBe(false);
    expect(await saved(current)).toBe(true);
    const replay = await a.post(story + "/comments", post, current);
    expect(replay.status).toBe(201);
    expect(
        parseHTML(await replay.text()).document.querySelector("code") === null,
    ).toBe(true);
    const removeSupport = { action: "unsupport", idempotency_key: command() };
    const removeReaction = { action: "unreact", idempotency_key: command() };
    for (const [path, action] of [
        [story + "/support", removeSupport],
        [reaction, removeReaction],
        [story + "/support", support],
        [reaction, react],
    ] as const)
        expect((await a.post(path, action, current)).status).toBe(302);
    expect(
        await env.db
            .prepare("SELECT active_supports FROM stories WHERE id=1")
            .first("active_supports"),
    ).toBe(0);
    expect(
        await env.db
            .prepare("SELECT count(*) n FROM reader_comments")
            .first("n"),
    ).toBe(2);
    expect(
        await env.db
            .prepare("SELECT reaction_count FROM reader_comments WHERE id=1")
            .first("reaction_count"),
    ).toBe(0);
    expect(
        await env.db
            .prepare("SELECT count(*) n FROM session_rotations")
            .first("n"),
    ).toBe(0);
});

test("repeated rotations keep only one participant row and reject stale identity reuse across languages", async () => {
    const a = browser(),
        sid = hash("session:" + a.sid),
        path = "/fr/my/" + stories[0].public_id;
    let code = token(),
        cookie =
            "__Host-lavbe-csrf=" + a.csrf + "; __Host-lavbe-session=" + a.sid;
    const retired: string[] = [];
    await env.db
        .prepare(
            "INSERT INTO ownership(story,session_hash,recovery_hash) VALUES(1,?,?)",
        )
        .bind(sid, proof(code))
        .run();
    for (const locale of ["en", "az", "ja"]) {
        retired.push(cookie);
        const r = await a.post(
            "/" + locale + "/my/recover",
            { recovery_code: code },
            { Cookie: cookie },
        );
        expect(r.status).toBe(200);
        code = parseHTML(await r.text()).document.querySelector(
            "code",
        )!.textContent!;
        const moved = r.headers
            .getSetCookie()
            .find((v) => v.startsWith("__Host-lavbe-session="))!;
        cookie = "__Host-lavbe-csrf=" + a.csrf + "; " + moved.split(";")[0];
        expect((await a.get(path, { Cookie: cookie })).status).toBe(200);
        for (const previous of retired)
            expect((await a.get(path, { Cookie: previous })).status).toBe(404);
        expect(
            await env.db
                .prepare("SELECT count(*) n FROM reader_participants")
                .first("n"),
        ).toBe(1);
    }
    const comments = "/az/confession/" + stories[0].public_id + "/comments";
    const post = {
        idempotency_key: command(),
        body: "Private synthetic comment",
    };
    for (const previous of [retired[0]!, retired.at(-1)!])
        expect(
            (await a.post(comments, post, { Cookie: previous })).status,
        ).toBe(404);
    expect((await a.post(comments, post, { Cookie: cookie })).status).toBe(201);
    expect(
        await env.db
            .prepare("SELECT count(*) n FROM reader_comments")
            .first("n"),
    ).toBe(1);
});

test("rate and rotation lookups use a single indexed statement even with a large session set", async () => {
    await env.db
        .prepare(
            "WITH RECURSIVE states(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM states WHERE n<500) INSERT INTO reader_participants(session_hash,seed,previous) SELECT 'current-'||n,'seed-'||n,'old-'||n FROM states",
        )
        .run();
    const action = catalog.limits.actions.comment;
    const timestamp = Math.floor(Date.now() / 1000);
    for (const id of ["fresh", "current-498", "seed-499", "old-500"]) {
        const row = await env.db
            .prepare(readerLimitSql)
            .bind(
                "bucket",
                timestamp + action.decay_seconds,
                timestamp,
                timestamp,
                timestamp,
                action.attempts,
                id,
                id,
                id,
            )
            .all();
        expect(row.results.length).toBe(1);
        expect(row.results[0]?.retired).toBe(
            Number(id.startsWith("old-") || id.startsWith("seed-")),
        );
        expect(row.results[0]?.seed).toBe(
            id === "current-498" ? "seed-498" : null,
        );
        expect(row.meta.rows_read).toBeLessThan(10);
        expect(row.meta.rows_written).toBeLessThanOrEqual(3);
    }
});
