import { randomBytes, randomUUID } from "node:crypto";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, expect, test } from "vitest";
import catalog from "../.generated/catalog.json";
import { lab, now, insert, values, origin } from "./lab";
import { staffFixture, staffPath as path } from "./staff-fixture";

let env: Awaited<ReturnType<typeof lab>>;
const key = "base64:" + randomBytes(32).toString("base64");
const member = (...locales: string[]) =>
    staffFixture(env, { admin: false, locales });
const anonymous = () => randomUUID();
const parse = (html: string) => parseHTML(html).document;
const search = path + "/search";
const route = (id: string, kind = "confession") =>
    path + "/assignment/" + kind + "/" + id;
beforeEach(async () => {
    env = await lab([], true, key);
});
afterEach(async () => {
    await env?.mf.dispose();
});

async function story(
    locale: string,
    status = "public",
    title = "Synthetic sample",
    stamp = now,
) {
    const public_id = randomUUID();
    await env.db
        .prepare(insert)
        .bind(
            ...values({
                locale,
                status,
                public_id,
                ever_public: status === "hidden" || status === "withdrawn",
                category_key: "family",
                subtopic: "mother",
                title,
                body: anonymous(),
                published_at: stamp,
            }),
        )
        .run();
    const id = (await env.db
        .prepare("SELECT CAST(id AS TEXT) n FROM stories WHERE public_id=?")
        .bind(public_id)
        .first<string>("n"))!;
    return { id, public_id, title };
}
async function revision(
    id: string,
    title: string,
    revision = 1,
    status = "pending",
    stamp = now,
) {
    await env.db
        .prepare(
            "INSERT INTO write_revisions(story,revision,title,body,category_key,subtopic_key,reviews_open,status,submitted_at,age_confirmed_at,submission_key_hash,payload_fingerprint) VALUES(?,?,?,?,'family','mother',1,?,?,?,?,?)",
        )
        .bind(
            id,
            revision,
            title,
            anonymous(),
            status,
            stamp,
            now,
            randomUUID(),
            randomUUID(),
        )
        .run();
}
async function count(table: string, ...args: string[]) {
    return env.db
        .prepare("SELECT COUNT(*) AS n FROM " + table)
        .bind(...args)
        .first<number>("n");
}
async function assignee(id: string) {
    return env.db
        .prepare("SELECT staff_assignee_id FROM stories WHERE id=?")
        .bind(id)
        .first<string>("staff_assignee_id");
}
type Actor = Awaited<ReturnType<typeof staffFixture>>;
async function queue(actor: Actor, suffix = "", form?: Record<string, string>) {
    const response = await actor.request(path + suffix, form);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("x-robots-tag")).toContain("noindex");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    const doc = parse(await response.text());
    const titles = [...doc.querySelectorAll(".workspace-queue-row h2")].map(
        (node) => node.textContent,
    );
    const urls = [...doc.querySelectorAll(".moderation-open")].map((node) =>
        node.getAttribute("href")!,
    );
    return { doc, titles, urls };
}

test("the queue separates pending revisions, published copies, closed decisions and withdrawal across grants", async () => {
    const actor = await member("en", "pt-BR");
    const current = await story("en"),
        newDraft = anonymous(),
        oldDraft = anonymous(),
        other = anonymous();
    await revision(current.id, oldDraft, 1, "cancelled");
    await revision(current.id, newDraft, 2);
    const hidden = await story("en", "hidden", anonymous()),
        forbidden = await story("az", "public", anonymous());
    await revision(forbidden.id, other);
    const withdrawn = await story("en", "withdrawn"),
        returning = anonymous();
    await revision(withdrawn.id, returning);
    const closed = await story("en", "unpublished"),
        rejected = anonymous();
    await revision(closed.id, rejected, 1, "changes_requested");
    const visible = await story("pt-BR", "public", anonymous());
    const scheduled = await story(
        "en",
        "public",
        anonymous(),
        "2099-01-01 00:00:00",
    );
    const removed = await story("en", "public", anonymous());
    await env.db
        .prepare("UPDATE stories SET deleted_at=? WHERE id=?")
        .bind(now, removed.id)
        .run();
    const pending = await queue(actor);
    expect(pending.titles).toEqual([newDraft]);
    const kinds = (list: string) =>
        [...pending.doc.querySelectorAll(list + " [data-kind]")].map((node) =>
            node.getAttribute("data-kind"),
        );
    expect(kinds(".queue-snapshot")).toEqual([
        "review",
        "urgent",
        "reports",
        "appeals",
    ]);
    expect(kinds(".queue-breakdown")).toEqual([
        "comments",
        "continuations",
        "author_responses",
    ]);
    expect(pending.doc.querySelector(".queue-reset")).toBeNull();
    expect(
        pending.urls[0]?.startsWith(
            path + "/confessions/" + current.id + "?revision_id=2",
        ),
    ).toBe(true);
    expect((await actor.request(pending.urls[0]!)).status).toBe(200);
    const published = await queue(actor, "?state=public");
    expect(published.titles).toEqual([visible.title, current.title]);
    expect(
        published.doc
            .querySelector(".workspace-queue-row h2 a")
            ?.getAttribute("href"),
    ).toBe("/pt-br/confession/" + visible.public_id);
    expect(published.doc.querySelector(".workspace-metrics")).toBeNull();
    expect(published.doc.querySelector(".queue-reset")).toBeNull();
    expect(published.titles.includes(scheduled.title)).toBe(false);
    const publishedDetail = await actor.request(published.urls[1]!);
    expect(publishedDetail.status).toBe(200);
    const body = await publishedDetail.text();
    expect(
        parse(body)
            .querySelector(".moderation-navigation [aria-current]")
            ?.getAttribute("href"),
    ).toBe(path + "?state=public");
    expect(body.includes(current.title) && !body.includes(newDraft)).toBe(true);
    expect((await queue(actor, "?state=hidden")).titles).toEqual([
        hidden.title,
    ]);
    expect((await queue(actor, "?state=closed")).titles).toEqual([rejected]);
    expect((await queue(actor, "?state=withdrawn")).titles).toEqual([
        returning,
    ]);
    await env.db
        .prepare("UPDATE stories SET republish_requested_at=? WHERE id=?")
        .bind(now, withdrawn.id)
        .run();
    expect((await queue(actor)).titles).toEqual([newDraft, returning]);
    await env.db
        .prepare(
            "UPDATE staff_grants SET active=0 WHERE user_id=? AND locale='en'",
        )
        .bind(actor.id)
        .run();
    expect((await queue(actor, "?state=public")).titles).toEqual([
        visible.title,
    ]);
    expect((await actor.request(pending.urls[0]!)).status).toBe(404);
    expect((await actor.request(path + "?language=en")).status).toBe(404);
});

test("17-language public queue always links to the content locale and rejects mixed or out-of-scope filters", async () => {
    const admin = await staffFixture(env),
        limited = await member("en");
    const data = await Promise.all(
        catalog.languages.map((l) => story(l.code, "public", anonymous())),
    );
    for (const [i, l] of catalog.languages.entries()) {
        const item = data[i]!;
        const response = await admin.request(
            "/" +
                l.segment +
                "/moderation?language=" +
                l.code +
                "&state=public&subtopic=mother",
        );
        expect(response.status).toBe(200);
        const doc = parse(await response.text());
        expect(doc.querySelectorAll(".workspace-queue-row").length).toBe(1);
        expect(
            doc
                .querySelector(".workspace-queue-row h2 a")
                ?.getAttribute("href"),
        ).toBe("/" + l.segment + "/confession/" + item.public_id);
        expect(
            doc.querySelector("#topic option[selected]")?.getAttribute("value"),
        ).toBe("family");
        const reset = doc.querySelector(".queue-reset");
        expect(reset?.getAttribute("href")).toBe(
            "/" + l.segment + "/moderation?state=public",
        );
        expect(reset?.textContent?.trim()).toBe(l.evidence.reset);
        expect(doc.querySelectorAll(".queue-filter-list bdi").length).toBe(3);
        const stamp = doc.querySelector(".workspace-queue-row time");
        expect(stamp?.textContent).toMatch(/[0-9]/);
        expect(stamp?.textContent).not.toMatch(/\bM\d{2}\b/);
    }
    for (const filter of [
        "q=test",
        "state=ads",
        "language=az",
        "language=en&language=az",
        "assignment=staff-" + admin.id,
        "state=unknown",
        "topic=work&subtopic=mother",
        "subtopic=x",
        "topic=__proto__",
        "queue_page=0",
        "queue_page=10000",
        "queue_page=99999999999999999999",
        "lookup=invalid",
    ]) {
        expect((await limited.request(path + "?" + filter)).status).toBe(404);
    }
    expect(
        (
            await limited.request(search, {
                q: "x".repeat(catalog.staff.queueTitle + 1),
            })
        ).status,
    ).toBe(422);
    expect(
        (await limited.request(search, { q: "x", language: "az" })).status,
    ).toBe(404);
    expect((await limited.request(search, { q: "x", _token: "" })).status).toBe(
        403,
    );
    expect(
        (await queue(limited, "?state=public&assignment=mine")).titles,
    ).toEqual([]);
    await env.db.prepare("UPDATE stories SET reviews_open=0").run();
    const ads = await queue(admin, "?state=ads");
    const eligible = catalog.languages.filter(
        (l) => !catalog.staff.excludedAds.includes(l.code),
    );
    expect(ads.titles.length).toBe(eligible.length);
    expect(
        ads.doc.querySelector(".queue-breakdown [data-kind='ads']"),
    ).not.toBeNull();
    expect(ads.doc.querySelector(".queue-reset")?.getAttribute("href")).toBe(
        path,
    );
    await env.db
        .prepare("UPDATE stories SET ad_decision='rejected' WHERE locale=?")
        .bind(eligible[0]!.code)
        .run();
    expect((await queue(admin, "?state=ads")).titles.length).toBe(
        eligible.length - 1,
    );
});

test("private search keeps literal title, numeric ID and public ID matching, bound to this login through MFA renewal", async () => {
    const actor = await member("en"),
        other = await member("en");
    const item = await story("en", "public", anonymous() + " %_!");
    await story("en", "public", "Unrelated XX!");
    await story("ru", "public", item.title);
    for (const q of [item.id, item.public_id, "%_!"]) {
        expect(
            (await queue(actor, "/search", { q, state: "public" })).titles,
        ).toEqual([item.title]);
    }
    const result = await queue(actor, "/search", {
        q: item.title,
        state: "public",
        topic: "family",
    });
    const link = result.urls[0]!;
    expect(result.doc.querySelector(".queue-reset")?.getAttribute("href")).toBe(
        path + "?state=public",
    );
    expect(
        result.doc
            .querySelector(".moderation-navigation a[aria-current='page']")
            ?.getAttribute("href"),
    ).toBe(path + "?state=public");
    const lookup = new URL(link, origin).searchParams.get("back[lookup]")!;
    expect(/^[a-f0-9]{32}$/.test(lookup)).toBe(true);
    expect(
        [...result.doc.querySelectorAll("a,form")].some((node) =>
            decodeURIComponent(
                node.getAttribute("href") ?? node.getAttribute("action") ?? "",
            ).includes(item.title),
        ),
    ).toBe(false);
    const stored = JSON.stringify(
        await env.db.prepare("SELECT * FROM staff_lookups").all(),
    );
    expect(stored.includes(item.title) || stored.includes(lookup)).toBe(false);
    const suffix = "?state=public&topic=family&lookup=" + lookup;
    expect((await other.request(path + suffix)).status).toBe(410);
    expect((await queue(actor, suffix)).titles).toEqual([item.title]);
    await env.db
        .prepare(
            "UPDATE staff_sessions SET mfa_until=unixepoch() WHERE user_id=?",
        )
        .bind(actor.id)
        .run();
    const request = await actor.request(
        link + "&back[q]=private&next=untrusted",
    );
    expect(request.headers.get("location")).toBe(path + "/mfa/challenge");
    const renewed = await actor.request(path + "/mfa/verify", {
        code: actor.recovery[0]!,
    });
    const target = renewed.headers.get("location")!;
    expect(
        target.includes(lookup) &&
            !target.includes("private") &&
            !target.includes("untrusted"),
    ).toBe(true);
    expect((await queue(actor, suffix)).titles).toEqual([item.title]);
    await env.db.prepare("UPDATE staff_lookups SET expires=unixepoch()").run();
    expect((await actor.request(path + suffix)).status).toBe(410);
    await actor.request(path + "/logout", {});
    expect(await count("staff_lookups")).toBe(0);
});

test("stable public pagination follows newest first with POST pagination for private searches", async () => {
    const actor = await member("en");
    const titles = Array.from(
        { length: catalog.staff.pageSize + 2 },
        (_, n) => "Queue fixture " + n,
    );
    await env.db.batch(
        titles.map((title) =>
            env.db.prepare(insert).bind(
                ...values({
                    locale: "en",
                    status: "public",
                    public_id: randomUUID(),
                    title,
                    body: anonymous(),
                    category_key: "family",
                    subtopic: null,
                    published_at: now,
                }),
            ),
        ),
    );
    const first = await queue(actor, "?state=public");
    expect(first.titles).toEqual(titles.slice(2).reverse());
    const second = await queue(actor, "?state=public&queue_page=2&position=2");
    expect(second.titles).toEqual(titles.slice(0, 2).reverse());
    expect(
        second.doc.querySelector("#row-2")?.hasAttribute("data-queue-focus"),
    ).toBe(true);
    const searchPage = await queue(actor, "/search", {
        q: "Queue fixture",
        state: "public",
    });
    expect(
        !!searchPage.doc.querySelector(
            'nav.pagination form[method="post"] input[name="page"][value="2"]',
        ),
    ).toBe(true);
    expect(
        (
            await queue(actor, "/search", {
                q: "Queue fixture",
                state: "public",
                page: "2",
            })
        ).titles,
    ).toEqual(second.titles);
});

test("a claim is atomic, is replay-safe, and may only be released by its owner or an administrator", async () => {
    const left = await member("en"),
        right = await member("en"),
        admin = await staffFixture(env);
    const item = await story("en", "unpublished");
    await revision(item.id, anonymous());
    const other = await story("az", "unpublished");
    await revision(other.id, anonymous());
    const uri = route(item.id);
    const claim = { assignment: "claim" },
        release = { assignment: "release" };
    expect((await left.request(route(other.id), claim)).status).toBe(404);
    expect((await left.request(uri, { assignment: "invalid" })).status).toBe(
        422,
    );
    expect((await left.request(uri, { ...claim, _token: "" })).status).toBe(
        403,
    );
    const responses = await Promise.all([
        left.request(uri, claim),
        right.request(uri, claim),
    ]);
    expect(
        responses.every(
            (r) =>
                r.headers.get("location") === path + "/confessions/" + item.id,
        ),
    ).toBe(true);
    expect(await count("staff_audit WHERE action='assignment_claim'")).toBe(1);
    const id = await assignee(item.id);
    const winner = left.id === id ? left : right,
        loser = left.id === id ? right : left;
    expect(winner.id === id).toBe(true);
    expect((await queue(winner, "?assignment=mine")).titles.length).toBe(1);
    expect((await queue(loser, "?assignment=mine")).titles.length).toBe(0);
    expect(
        (await queue(admin, "?assignment=staff-" + winner.id)).titles.length,
    ).toBe(1);
    expect((await queue(admin, "?assignment=unassigned")).titles.length).toBe(
        1,
    );
    await winner.request(uri, claim);
    await loser.request(uri, release);
    expect(await count("staff_audit WHERE action='assignment_claim'")).toBe(1);
    expect(await count("staff_audit WHERE action='assignment_release'")).toBe(
        0,
    );
    expect(await assignee(item.id)).toBe(winner.id);
    const detail = await winner.request(
        path +
            "/confessions/" +
            item.id +
            "?revision_id=1&back[language]=en&back[q]=unsafe",
    );
    const form = parse(await detail.text()).querySelector(
        ".workspace-assignment form",
    );
    expect(form?.querySelector("button")?.getAttribute("value")).toBe(
        "release",
    );
    expect(form?.getAttribute("action")?.includes("unsafe")).toBe(false);
    await env.db
        .prepare("UPDATE staff_grants SET active=0 WHERE user_id=?")
        .bind(winner.id)
        .run();
    expect((await winner.request(uri, release)).headers.get("location")).toBe(
        path + "/login",
    );
    const answer = await admin.request(
        uri + "?revision_id=1&back[language]=en&back[q]=secret",
        release,
    );
    const destination = answer.headers.get("location")!;
    expect(
        destination.includes("revision_id=1") &&
            destination.includes("language") &&
            !destination.includes("secret"),
    ).toBe(true);
    expect(await assignee(item.id)).toBeNull();
    expect(await count("staff_audit WHERE action='assignment_release'")).toBe(
        1,
    );
    await env.db
        .prepare("UPDATE write_revisions SET status='rejected' WHERE story=?")
        .bind(item.id)
        .run();
    await loser.request(uri, claim);
    expect(await assignee(item.id)).toBeNull();
    expect(await count("staff_audit WHERE action='assignment_claim'")).toBe(1);
});

test("SLA counts, durable report identities and assignments are scoped to the parent language", async () => {
    const actor = await member("en"),
        other = await member("az");
    const item = await story("en"),
        outside = await story("az");
    async function group(id: string) {
        await env.db
            .prepare(
                "INSERT INTO reader_report_groups(target_type,target_id,story,channel,priority,last_reason_code,first_reported_at,last_reported_at,review_started_at) VALUES('confession',?,?,'community','urgent','privacy',?,?,datetime(?,?))",
            )
            .bind(
                id,
                id,
                now,
                now,
                now,
                "-" + (catalog.staff.reviewHours.urgent + 1) + " hours",
            )
            .run();
        return (await env.db
            .prepare(
                "SELECT CAST(id AS TEXT) n FROM staff_report_keys WHERE target_id=?",
            )
            .bind(id)
            .first<string>("n"))!;
    }
    const gid = await group(item.id);
    await group(outside.id);
    const dashboard = await queue(actor);
    const urgent = dashboard.doc.querySelector(
        ".queue-snapshot [data-kind='urgent']",
    );
    expect(urgent?.querySelectorAll("time").length).toBe(2);
    expect(urgent?.getAttribute("data-overdue")).toBe("1");
    expect(urgent?.querySelector("strong")?.textContent).toBe("1");
    expect(
        dashboard.doc.querySelector("[data-kind='reports'] strong")
            ?.textContent,
    ).toBe("1");
    expect(dashboard.doc.querySelector("[data-kind='ads']")).toBeNull();
    const uri = route(gid, "report_group"),
        claim = { assignment: "claim" };
    expect((await other.request(uri, claim)).status).toBe(404);
    expect((await actor.request(uri, claim)).headers.get("location")).toBe(
        path + "/reports/" + gid,
    );
    expect(
        await count("reader_report_groups WHERE staff_assignee_id=?", actor.id),
    ).toBe(1);
    expect(
        (await queue(actor, "?assignment=unassigned")).doc.querySelector(
            "[data-kind='urgent'] strong",
        )?.textContent,
    ).toBe("0");
    await actor.request(uri, { assignment: "release" });
    await env.db
        .prepare("DELETE FROM reader_report_groups WHERE target_id=?")
        .bind(item.id)
        .run();
    expect(await group(item.id)).not.toBe(gid);
    expect((await actor.request(uri, claim)).status).toBe(404);
    await env.db
        .prepare(
            "INSERT INTO moderation_decisions(target_type,target_id,story,decision,resulting_lock_version,created_at) VALUES('confession',?,?,'hide',2,?)",
        )
        .bind(item.id, item.id, now)
        .run();
    await env.db
        .prepare(
            "INSERT INTO reader_appeals(target_type,target_id,story,hide_audit_id,owner_hash,idempotency_hash,payload_fingerprint,encrypted_details,created_at) VALUES('confession',?,?,1,?,?,?,randomblob(32),?)",
        )
        .bind(item.id, item.id, anonymous(), anonymous(), anonymous(), now)
        .run();
    const appeal = route("1", "appeal");
    expect((await other.request(appeal, claim)).status).toBe(404);
    expect((await actor.request(appeal, claim)).headers.get("location")).toBe(
        path + "/appeals/1",
    );
    expect(
        await count("reader_appeals WHERE staff_assignee_id=?", actor.id),
    ).toBe(1);
    await env.db.prepare("UPDATE reader_appeals SET status='resolved'").run();
    await actor.request(appeal, { assignment: "release" });
    expect(
        await count("reader_appeals WHERE staff_assignee_id=?", actor.id),
    ).toBe(1);
});

test("approve and next keeps the authorized filtered position, skips other languages and recovers after the last row", async () => {
    const actor = await member("en");
    for (const locale of ["en", "az", "en"]) {
        const item = await story(locale, "unpublished");
        await revision(item.id, anonymous());
    }
    const listing = await queue(actor, "?language=en&topic=family");
    expect(listing.urls).toHaveLength(2);
    const doc = parse(await (await actor.request(listing.urls[0]!)).text());
    const approve = doc
        .querySelector('button[name="next"][value="1"]')
        ?.closest("form");
    expect(approve).not.toBeNull();
    const inputs = Object.fromEntries(
        Array.from(approve!.querySelectorAll("input[type=hidden]"), (node) => [
            node.getAttribute("name")!,
            node.getAttribute("value")!,
        ]),
    );
    delete inputs._token;
    const decided = await actor.request(approve!.getAttribute("action")!, {
        ...inputs,
        next: "1",
        category_key: "family",
    });
    expect(decided.status).toBe(303);
    const returned = decided.headers.get("Location")!;
    expect(returned).toContain("next=1");
    const next = await actor.request(returned);
    expect(next.status).toBe(302);
    const destination = new URL(next.headers.get("Location")!, origin);
    expect(destination.pathname).toBe(
        new URL(listing.urls[1]!, origin).pathname,
    );
    expect(destination.searchParams.get("back[position]")).toBe("1");
    expect(destination.searchParams.get("back[topic]")).toBe("family");
    expect(destination.searchParams.get("back[language]")).toBe("en");
    const stale = await actor.request(
        path + "?state=review&queue_page=2&position=1&next=1",
    );
    expect(stale.status).toBe(302);
    expect(stale.headers.get("Location")).toContain("queue_page=1");
    expect(
        (await actor.request(path + "?next=https%3A%2F%2Fexample.invalid"))
            .status,
    ).toBe(404);
});
