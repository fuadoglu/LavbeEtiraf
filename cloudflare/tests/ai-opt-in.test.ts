import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { parseHTML } from "linkedom";
import { beforeAll, afterAll, expect, test } from "vitest";
import { languages, type Bindings } from "../src/data";
import { reviewNotice } from "../src/ai-opt-in";
import app from "../src/index";
import {
    authorizeProduction,
    productionOrigin as origin,
} from "../src/workspace-runtime";
import { lab, now } from "./lab";

const since = "2026-12-16 11:59:00";
const story = randomUUID(),
    root = randomUUID();
const write = "/az/write",
    detail = "/az/confession/" + story;
const name = "ai_opt_in_since",
    selector = "input[name=" + name + "]";
const token = () => randomBytes(32).toString("base64url");
const key = "base64:" + randomBytes(32).toString("base64");
let site: Awaited<ReturnType<typeof lab>>;
const original = Object.getOwnPropertyDescriptor(
    crypto.subtle,
    "timingSafeEqual",
);
beforeAll(async () => {
    site = await lab([
        {
            locale: "az",
            category_key: "family",
            subtopic: "mother",
            public_id: story,
            status: "public",
            title: "Test heading",
            body: "Test story",
            published_at: now,
        },
    ]);
    await site.db
        .prepare(
            "INSERT INTO reader_comments(story,public_id,author_alias,status,approved,body,published_at) VALUES(1,?,'Test participant','public',1,'Test root',?)",
        )
        .bind(root, now)
        .run();
    Object.defineProperty(crypto.subtle, "timingSafeEqual", {
        value: timingSafeEqual,
        configurable: true,
    });
});
afterAll(async () => {
    if (original)
        Object.defineProperty(crypto.subtle, "timingSafeEqual", original);
    else Reflect.deleteProperty(crypto.subtle, "timingSafeEqual");
    await site?.mf.dispose();
});
function runtime(noticeSince: string | null = since, allowed = ["az"]) {
    const env: Bindings = {
        DB: site.db,
        CLOCK: now,
        PRODUCTION: true,
        TEST_KEY: key,
        SERVICES: {
            ads: false,
            indexnow: false,
            local: false,
            gsc: false,
            ...(noticeSince !== null
                ? {
                      ai: {
                          monthlyCents: 100,
                          dailyCents: 10,
                          dailyDrafts: 1,
                          generate: false,
                          model: "test",
                          languages: allowed,
                          noticeSince,
                      },
                  }
                : {}),
        },
    };
    authorizeProduction(env, origin);
    return env;
}
async function page(route: string, env = runtime()) {
    const response = await app.request(origin + route, {}, env);
    expect(response.status).toBe(200);
    return parseHTML(await response.text()).document;
}
let ip = 1;
function submit(route: string, env = runtime()) {
    const proof = token(),
        session = token();
    const headers = {
        Origin: origin,
        "Content-Type": "application/x-www-form-urlencoded",
        Cookie:
            "__Host-lavbe-csrf=" + proof + "; __Host-lavbe-session=" + session,
        "CF-Connecting-IP": "192.0.2." + ip++,
    };
    const form = new URLSearchParams({
        _token: proof,
        idempotency_key:
            route === write ? token() : randomBytes(16).toString("hex"),
        body: "Private fixture " + randomUUID(),
        ...(route === write
            ? { title: "Test", age_confirmed: "1", category_key: "family" }
            : {}),
    });
    const send = (path = route) =>
        app.request(
            origin + path,
            { method: "POST", headers, body: form.toString() },
            env,
        );
    return { form, send };
}
function read(
    table: "write_revisions" | "reader_comments",
    form: URLSearchParams,
) {
    return site.db
        .prepare("SELECT ai_opt_in_since FROM " + table + " WHERE body=?")
        .bind(form.get("body"))
        .all()
        .then((r) => r.results.map((x) => x.ai_opt_in_since));
}

test("the opt-in is limited to the current, sealed service and listed languages", async () => {
    const active = runtime();
    expect(reviewNotice(active, origin, "az")).toBe(since);
    expect(reviewNotice({ ...active }, origin, "az")).toBeNull();
    expect(reviewNotice(active, origin + ".invalid", "az")).toBeNull();
    expect(reviewNotice(runtime(now), origin, "az")).toBe(now);
    for (const env of [
        runtime(null),
        runtime(""),
        runtime("2026-12-16 12:00:01"),
        runtime("2026-02-30 00:00:00"),
        runtime(since, ["tr"]),
    ]) {
        for (const route of [
            write,
            detail,
            detail + "/comment",
            "/az/legal/privacy",
        ]) {
            const d = await page(route, env);
            expect(d.querySelector(selector)).toBeNull();
            expect(d.body.textContent?.includes("OpenAI")).toBe(false);
        }
    }
});
test("all 17 locales explain voluntary transfers on the form and privacy page", async () => {
    const active = runtime(
        since,
        languages.map((l) => l.code),
    );
    for (const l of languages) {
        const base = "/" + l.segment;
        const form = await page(base + "/write", active);
        const input = form.querySelector(selector)!;
        expect(input.getAttribute("value")).toBe(since);
        expect(
            input.hasAttribute("checked") || input.hasAttribute("required"),
        ).toBe(false);
        expect(input.parentElement?.textContent).toContain(
            l.automation.review_opt_in,
        );
        expect(form.querySelector("#ai-review-notice")?.textContent).toBe(
            l.automation.review_transfer,
        );
        expect(
            (
                await page(base + "/legal/privacy", active)
            ).body.textContent?.includes(l.automation.review_transfer),
        ).toBe(true);
    }
});
test("only a single explicit current submission may opt in and replay cannot change a receipt", async () => {
    for (const [submitted, content, expected] of [
        [[], "az", null],
        [[since], "az", since],
        [[since], "tr", null],
        [["1"], "az", null],
        [["2026-12-16 11:58:00"], "az", null],
        [[since, since], "az", null],
    ] as const) {
        const { form, send } = submit(write);
        form.set("content_locale", content);
        submitted.forEach((v) => form.append(name, v));
        expect((await send()).status).toBe(201);
        if (expected) form.delete(name);
        else form.set(name, since);
        expect((await send()).status).toBe(200);
        expect(await read("write_revisions", form)).toEqual([expected]);
    }
});
test("a revision cannot inherit consent or opt in by adding a forged field", async () => {
    const { form, send } = submit(write);
    form.set(name, since);
    expect((await send()).status).toBe(201);
    const first = await site.db
        .prepare(
            "SELECT s.public_id, s.version FROM stories s JOIN write_revisions r ON s.id=r.story WHERE r.body=?",
        )
        .bind(form.get("body"))
        .first<{ public_id: string; version: number }>();
    expect(first).toBeTruthy();
    form.set("body", "Changed fixture " + randomUUID());
    form.set("expected_lock_version", String(first!.version));
    expect(
        (await send("/az/my/" + first!.public_id + "/revision")).status,
    ).toBe(302);
    expect(await read("write_revisions", form)).toEqual([null]);
});
test("an ineligible or disabled request stays local even with a matching date", async () => {
    for (const route of [write, detail + "/comments"]) {
        for (const env of [
            runtime(null),
            runtime(since, ["tr"]),
            runtime(now),
        ]) {
            const { form, send } = submit(route, env);
            form.set(name, since);
            expect((await send()).status).toBe(201);
            expect(
                await read(
                    route === write ? "write_revisions" : "reader_comments",
                    form,
                ),
            ).toEqual([null]);
        }
    }
    const { form, send } = submit(write);
    form.set(name, since);
    form.set("author_display_name", "Test participant");
    expect((await send()).status).toBe(201);
    expect(await read("write_revisions", form)).toEqual([null]);
});
test("only root comment forms offer the choice. Failed validation never preselects it", async () => {
    for (const route of [detail, detail + "/comment"]) {
        const d = await page(route);
        expect(d.querySelectorAll(selector)).toHaveLength(1);
        expect(d.querySelector(selector)?.getAttribute("value")).toBe(since);
        expect(d.querySelector(selector)?.hasAttribute("checked")).toBe(false);
        const reply = d
            .querySelector("[name=parent_public_id]")
            ?.closest("form");
        if (route === detail) expect(reply?.querySelector(selector)).toBeNull();
    }
    const { form, send } = submit(detail + "/comments");
    form.set(name, since);
    form.set("body", "");
    const bad = await send();
    expect(bad.status).toBe(422);
    expect(
        parseHTML(await bad.text())
            .document.querySelector(selector)
            ?.hasAttribute("checked"),
    ).toBe(false);
});
test("no opt-in from replies, stale notices or comment replays", async () => {
    for (const [submitted, parent, expected] of [
        [since, false, since],
        [since, true, null],
        ["1", false, null],
        ["", false, null],
    ] as const) {
        const { form, send } = submit(detail + "/comments");
        if (parent) form.set("parent_public_id", root);
        if (submitted) form.set(name, submitted);
        expect((await send()).status).toBe(201);
        if (expected) form.delete(name);
        else form.set(name, since);
        // A repeat comment returns the same status but inserts no new row.
        expect((await send()).status).toBe(201);
        expect(await read("reader_comments", form)).toEqual([expected]);
    }
});
