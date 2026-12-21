import { afterEach, beforeEach, test, expect } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { parseHTML } from "linkedom";
import { staffFixture, staffPath } from "./staff-fixture";
import { lab, now } from "./lab";
import { publishCalendar } from "../src/staff-calendar";
import { freshToken } from "../src/session";
import catalog from "../.generated/catalog.json";

const key = "base64:" + randomBytes(32).toString("base64");
let env: Awaited<ReturnType<typeof lab>>;
beforeEach(async () => {
    env = await lab([], true, key);
});
afterEach(async () => {
    await env?.mf.dispose();
});
const form = () => ({
    idempotency_key: freshToken(),
    content_locale: "az",
    title: "Synthetic staff note",
    body: "Private fixture " + randomUUID(),
    category_key: "family",
    subtopic_key: "mother",
    age_confirmed: "1",
    reviews_open: "1",
});
const path = staffPath + "/write",
    calendar = staffPath + "/calendar";
const days = "2026-12-17T13:00";
const job = () => ({ DB: env.db, TEST_KEY: key, LAB: "synthetic" });
const count = (table: string) =>
    env.db.prepare("SELECT COUNT(*) n FROM " + table).first<number>("n");

test("moderator publishes directly only in assigned languages with explicit 18+ declaration and a unique alias per item", async () => {
    const actor = await staffFixture(env, { admin: false, locales: ["az"] });
    const page = await actor.request(path),
        html = parseHTML(await page.text()).document;
    expect(page.status).toBe(200);
    expect(
        html.querySelectorAll("select[name=content_locale] option").length,
    ).toBe(1);
    expect((await actor.request(calendar)).status).toBe(404);
    const data = form();
    data.idempotency_key =
        html
            .querySelector("input[name=idempotency_key]")
            ?.getAttribute("value") ?? "";
    expect(data.idempotency_key.length).toBeGreaterThanOrEqual(
        catalog.languages[0]!.write.keyMin,
    );
    expect(
        (await actor.request(path, { ...data, content_locale: "de" })).status,
    ).toBe(404);
    expect(
        (await actor.request(path, { ...data, age_confirmed: "0" })).status,
    ).toBe(422);
    expect(
        (await actor.request(path, { ...data, category_key: "work" })).status,
    ).toBe(422);
    expect(
        (await actor.request(path, { ...data, publish_at: days })).status,
    ).toBe(422);
    expect(await count("stories")).toBe(0);
    const [a, b] = await Promise.all([
        actor.request(path, data),
        actor.request(path, data),
    ]);
    expect([a.status, b.status]).toEqual([303, 303]);
    expect(a.headers.get("Location")).toBe(b.headers.get("Location"));
    expect(a.headers.get("Location")).toMatch(/^\/az\/confession\//);
    const detail = await actor.request(a.headers.get("Location")!);
    expect(detail.status).toBe(200);
    expect((await detail.text()).includes(data.body)).toBe(true);
    expect(await count("stories")).toBe(1);
    expect(await count("write_revisions")).toBe(1);
    expect(
        (await actor.request(path, { ...data, title: "Other" })).status,
    ).toBe(409);
    expect((await actor.request(path, form())).status).toBe(303);
    expect(
        await env.db
            .prepare(
                "SELECT count(DISTINCT author_alias) n FROM stories WHERE locale='az' AND status='public' AND subtopic='mother' AND ad_decision='pending'",
            )
            .first("n"),
    ).toBe(2);
});
test("calendar encrypts until due and concurrent scheduler invocations publish once", async () => {
    const admin = await staffFixture(env),
        data = { ...form(), publish_at: days };
    const page = await admin.request(calendar);
    expect(
        parseHTML(await page.text()).document.querySelectorAll(
            "select[name=content_locale] option",
        ).length,
    ).toBe(17);
    expect((await admin.request(calendar, data)).status).toBe(303);
    expect((await admin.request(calendar, data)).status).toBe(303);
    expect(
        (await admin.request(calendar, { ...data, body: "Changed" })).status,
    ).toBe(409);
    expect(await count("staff_calendar")).toBe(1);
    expect(await count("stories")).toBe(0);
    const raw = await env.db
        .prepare("SELECT payload FROM staff_calendar")
        .first<string>("payload");
    expect(!!raw && !raw.includes(data.body) && !raw.includes(data.title)).toBe(
        true,
    );
    expect((await publishCalendar(job(), now)).published).toBe(0);
    const results = await Promise.all(
        [1, 2].map(() => publishCalendar(job(), "2026-12-17 13:00:00")),
    );
    expect(results.reduce((n, r) => n + r.published, 0)).toBe(1);
    expect(await count("stories")).toBe(1);
    expect(await count("write_revisions")).toBe(1);
    expect(
        await env.db
            .prepare(
                "SELECT COUNT(*) n FROM staff_calendar WHERE status='published' AND payload IS NULL AND story IS NOT NULL",
            )
            .first("n"),
    ).toBe(1);
    expect((await admin.request(calendar + "/1/cancel", {})).status).toBe(409);
});
test("calendar rejects invalid dates, cancellation and grant revocation clear all unpublished data", async () => {
    const admin = await staffFixture(env);
    for (const publish_at of [
        "2026-12-16T11:59",
        "2027-02-29T19:00",
        "2028-01-18T13:00",
        "2026-12-17T15:00+02:00",
    ]) {
        expect(
            (await admin.request(calendar, { ...form(), publish_at })).status,
        ).toBe(422);
    }
    for (let i = 0; i < 2; i++)
        expect(
            (await admin.request(calendar, { ...form(), publish_at: days }))
                .status,
        ).toBe(303);
    expect((await admin.request(calendar + "/1/cancel", {})).status).toBe(303);
    await env.db
        .prepare("UPDATE staff_grants SET active=0 WHERE user_id=?")
        .bind(admin.id)
        .run();
    await publishCalendar(job(), "2026-12-17 13:01:00");
    expect(
        (
            await env.db
                .prepare(
                    "SELECT status FROM staff_calendar WHERE payload IS NULL ORDER BY id",
                )
                .all()
        ).results.map((row) => row.status),
    ).toEqual(["cancelled", "blocked"]);
    expect(await count("stories")).toBe(0);
});
test("tamper and overdue protection bound retries with no partial publication", async () => {
    const admin = await staffFixture(env);
    for (const publish_at of [days, "2026-12-17T09:00"])
        expect(
            (await admin.request(calendar, { ...form(), publish_at })).status,
        ).toBe(303);
    await env.db
        .prepare("UPDATE staff_calendar SET payload='unreadable' WHERE id=1")
        .run();
    for (let i = 0; i < catalog.staff.calendar.attempts; i++)
        await publishCalendar(job(), "2026-12-17 13:01:00");
    expect(
        await env.db
            .prepare(
                "SELECT COUNT(*) n FROM staff_calendar WHERE status='blocked' AND payload IS NULL",
            )
            .first("n"),
    ).toBe(2);
    expect(await count("stories")).toBe(0);
});

test("staff compose keeps opt-in drafts isolated, confirms only the submitted form and keeps the rules dialog in context", async () => {
    const member = await staffFixture(env, { admin: false, locales: ["az"] });
    const admin = await staffFixture(env);
    const closed = async (actor: typeof admin, url: string) =>
        parseHTML(await (await actor.request(url)).text()).document;
    const editor = await closed(member, path);
    const formNode = editor.querySelector("[data-confession-draft]")!;
    const scope = formNode.getAttribute("data-confession-draft");
    const marker = formNode.getAttribute("data-draft-marker");
    expect(scope).toMatch(/^[a-f0-9]{64}$/);
    expect(marker).toMatch(/^[a-f0-9]{64}$/);
    expect(formNode.getAttribute("data-default-content-language")).toBe("az");
    expect(
        editor
            .querySelector("select[name=content_locale] option[selected]")
            ?.getAttribute("value"),
    ).toBe("az");
    expect(editor.querySelector("[name=remember_device]")).toBeNull();
    expect(
        editor.querySelector("[data-draft-opt-in]")?.hasAttribute("checked"),
    ).toBe(false);
    expect(editor.querySelectorAll(".topic-guide li").length).toBe(12);
    expect(
        editor
            .querySelector("[data-character-count]")
            ?.getAttribute("data-max"),
    ).toBe(String(catalog.languages[0]!.write.bodyLimit));
    expect(
        editor
            .querySelector("[data-dialog-open]")
            ?.getAttribute("data-dialog-open"),
    ).toBe("community-rules-dialog");
    expect(
        editor.querySelector(
            "dialog#community-rules-dialog [data-dialog-close]",
        ),
    ).not.toBeNull();
    expect(
        (await closed(admin, path))
            .querySelector("[data-confession-draft]")
            ?.getAttribute("data-confession-draft"),
    ).not.toBe(scope);
    const fields = {
        ...form(),
        idempotency_key: editor
            .querySelector("[name=idempotency_key]")!
            .getAttribute("value")!,
    };
    const bad = await member.request(path, { ...fields, title: "" });
    expect(bad.status).toBe(422);
    const invalid = parseHTML(await bad.text()).document;
    expect(
        invalid.querySelector("[name=title][aria-invalid=true]"),
    ).not.toBeNull();
    expect(invalid.querySelector("[data-clear-confession-draft]")).toBeNull();
    const published = await member.request(path, fields);
    const detail = published.headers.get("Location")!;
    expect(published.status).toBe(303);
    const confirmation = (await closed(member, detail)).querySelector(
        "[data-clear-confession-draft]",
    );
    expect(confirmation?.getAttribute("data-clear-confession-draft")).toBe(
        scope,
    );
    expect(confirmation?.getAttribute("data-submission")).toBe(marker);
    expect(
        (await closed(member, detail)).querySelector(
            "[data-clear-confession-draft]",
        ),
    ).toBeNull();
    expect(
        (await closed(admin, detail)).querySelector(
            "[data-clear-confession-draft]",
        ),
    ).toBeNull();
});

test("calendar shows only scheduled metadata and isolates calendar drafts from immediate publishing", async () => {
    const admin = await staffFixture(env);
    const compose = parseHTML(
        await (await admin.request(path)).text(),
    ).document;
    const page = parseHTML(
        await (await admin.request(calendar)).text(),
    ).document;
    const calendarScope = page
        .querySelector("[data-confession-draft]")
        ?.getAttribute("data-confession-draft");
    expect(calendarScope).not.toBe(
        compose
            .querySelector("[data-confession-draft]")
            ?.getAttribute("data-confession-draft"),
    );
    expect(
        page.querySelector(
            "input[name=publish_at][type=datetime-local][required][min][max]",
        ),
    ).not.toBeNull();
    const planned = {
        ...form(),
        publish_at: days,
        idempotency_key: page
            .querySelector("[name=idempotency_key]")!
            .getAttribute("value")!,
    };
    const saved = await admin.request(calendar, planned);
    expect(saved.status).toBe(303);
    const listing = parseHTML(
        await (await admin.request(calendar)).text(),
    ).document;
    expect(
        listing
            .querySelector("[data-clear-confession-draft]")
            ?.getAttribute("data-clear-confession-draft"),
    ).toBe(calendarScope);
    expect(listing.querySelector(".calendar-item strong")?.textContent).toBe(
        planned.title,
    );
    expect(
        listing.querySelector(".calendar-item time")?.getAttribute("datetime"),
    ).toBe(days + ":00Z");
    expect(listing.body.textContent?.includes(planned.body)).toBe(false);
    expect(await count("stories")).toBe(0);
});
