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
    expect(await page("/fr/my/device?section=comments")).toContain(
        "Private comment",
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
    expect((await b.get(base)).status).toBe(200);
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
