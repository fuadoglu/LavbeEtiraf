import { randomBytes, randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, test } from "vitest";
import { parseHTML } from "linkedom";
import catalog from "../.generated/catalog.json";
import { lab, migrateLab, origin, now } from "./lab";
import { staffFixture } from "./staff-fixture";

type Actor = Awaited<ReturnType<typeof staffFixture>>;
type Kind = "comment" | "response" | "continuation";
type Action = "approve" | "reject" | "hide" | "restore";
const queue = "/az/moderation/participation";
const id = randomUUID();
const url = origin + "/en/confession/" + id;
const fixture = (locale: string, public_id = randomUUID()) => ({
    locale,
    public_id,
    status: "public",
    category_key: "family",
    subtopic: "mother",
    title: "Fixture " + locale,
    body: "Synthetic public source",
    published_at: now,
});
let env: Awaited<ReturnType<typeof lab>>;
beforeEach(async () => {
    env = await lab([fixture("en", id), fixture("de")]);
});
afterEach(async () => {
    await env?.mf.dispose();
});

const key = () => randomBytes(catalog.reader.keyLength / 2).toString("hex");
const story = async () =>
    (await env.db
        .prepare(
            "SELECT version,commenters,public_updated_at FROM stories WHERE id=1",
        )
        .first<{
            version: number;
            commenters: number;
            public_updated_at: string | null;
        }>())!;
async function comment(
    id: number,
    status = "unpublished",
    parent: number | null = null,
    story = 1,
) {
    const live = status === "public";
    await env.db
        .prepare(
            "INSERT INTO reader_comments(id,story,public_id,parent,author_alias,status,approved,body,published_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
        )
        .bind(
            id,
            story,
            randomUUID(),
            parent,
            "Synthetic " + id,
            status,
            +live,
            "Comment fixture " + id,
            live ? now : null,
            now,
        )
        .run();
}
async function reply(id: number, comment: number, revision = 1) {
    await env.db
        .prepare(
            "INSERT INTO reader_response_revisions(id,comment,command,revision,body,submitted_at) VALUES(?,?,?,?,?,?)",
        )
        .bind(id, comment, key(), revision, "Reply fixture " + id, now)
        .run();
}
async function continuation(id = 1) {
    await env.db
        .prepare(
            "INSERT INTO reader_continuations(id,story,status,body,command,submitted_at) VALUES(?,1,'unpublished',?,?,?)",
        )
        .bind(id, "Continuation fixture " + id, key(), now)
        .run();
}
async function row(id: number) {
    return (await env.db
        .prepare(
            "SELECT status,version,approved,body,response,response_approved,response_version FROM reader_comments WHERE id=?",
        )
        .bind(id)
        .first())!;
}
async function page(staff: Actor, suffix = "") {
    const response = await staff.request(queue + suffix);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("x-robots-tag")).toContain("noindex");
    const text = await response.text();
    return parseHTML(text).document;
}
async function form(
    staff: Actor,
    kind: Kind,
    target: number,
    decision: Action,
    extra = "",
) {
    const state =
        decision === "hide"
            ? "public"
            : decision === "restore"
              ? "hidden"
              : "pending";
    const doc = await page(staff, "?type=" + kind + "&state=" + state + extra);
    const button = doc.querySelector(
        "#case-" +
            target +
            ' button[name="decision"][value="' +
            decision +
            '"]',
    );
    expect(!!button).toBe(true);
    const node = button!.closest("form")!;
    const fields: Record<string, string> = { decision, reason_code: "privacy" };
    for (const input of node.querySelectorAll('input[type="hidden"]')) {
        const name = input.getAttribute("name")!;
        if (name !== "_token") fields[name] = input.getAttribute("value")!;
    }
    return { path: node.getAttribute("action")!, fields };
}
async function save(
    staff: Actor,
    kind: Kind,
    target: number,
    decision: Action,
) {
    const { path, fields } = await form(staff, kind, target, decision);
    const response = await staff.request(path, fields);
    expect(response.status).toBe(303);
    return response;
}
const read = async () => (await env.mf.dispatchFetch(url)).text();

test("workspace filters and pagination are scoped to active language grants, and reject malformed queries", async () => {
    const staff = await staffFixture(env, { admin: false, locales: ["en"] });
    for (let i = 1; i <= catalog.staff.historySize + 1; i++) await comment(i);
    await comment(90, "unpublished", null, 2);
    const doc = await page(staff);
    expect(doc.querySelectorAll(".participation-card").length).toBe(
        catalog.staff.historySize,
    );
    expect(!!doc.querySelector("#case-90")).toBe(false);
    expect(!!doc.querySelector('select[name="language"]')).toBe(false);
    const last = await page(staff, "?page=2");
    expect(last.querySelectorAll(".participation-card").length).toBe(1);
    const target = await page(staff, "?target=2");
    expect(target.querySelectorAll(".participation-card").length).toBe(1);
    expect(target.querySelector(".participation-card")?.id).toBe("case-2");
    for (const query of [
        "?state=closed",
        "?language=de",
        "?target=0",
        "?page=3",
        "?type=invalid",
        "?page=1&page=2",
    ]) {
        expect((await staff.request(queue + query)).status).toBe(404);
    }
    const { path, fields } = await form(
        staff,
        "comment",
        catalog.staff.historySize + 1,
        "reject",
        "&page=2",
    );
    const result = await staff.request(path, fields);
    expect(result.status).toBe(303);
    expect(result.headers.get("location")).not.toContain("page=2");
    expect((await row(catalog.staff.historySize + 1)).status).toBe("rejected");
});

test("an approval is granted once under contention and retries cannot change the decision", async () => {
    await comment(1);
    const staff = await staffFixture(env);
    const { path, fields } = await form(staff, "comment", 1, "approve");
    expect((await read()).includes("Comment fixture 1")).toBe(false);
    expect(
        (await staff.request(path, { ...fields, reason_code: "privacy" }))
            .status,
    ).toBe(422);
    expect(
        (await staff.request(path, { ...fields, revision_id: "2" })).status,
    ).toBe(409);
    const attempts = await Promise.all([
        staff.request(path, fields),
        staff.request(path.replace("/az/", "/en/"), fields),
    ]);
    expect(attempts.map((r) => r.status)).toEqual([303, 303]);
    expect(
        (
            await staff.request(path, {
                ...fields,
                decision: "reject",
                reason_code: "spam",
            })
        ).status,
    ).toBe(409);
    expect((await row(1)).version).toBe(2);
    expect((await story()).version).toBe(2);
    expect((await story()).commenters).toBe(1);
    expect((await read()).includes("Comment fixture 1")).toBe(true);
    expect(
        await env.db
            .prepare(
                "SELECT count(*) AS n FROM staff_audit WHERE action='approve_comment'",
            )
            .first("n"),
    ).toBe(1);
});

test("hiding a thread masks children and author replies, cancels pending comments and restores each independently", async () => {
    await comment(1, "public");
    await comment(2, "public", 1);
    await comment(3, "unpublished", 1);
    await reply(4, 1);
    const staff = await staffFixture(env);
    await save(staff, "response", 1, "approve");
    expect((await read()).includes("Reply fixture 4")).toBe(true);
    await save(staff, "comment", 1, "hide");
    const main = await row(1),
        nested = await row(2);
    expect([
        main.status,
        main.approved,
        main.body,
        main.response,
        main.response_approved,
    ]).toEqual(["hidden", 0, "", null, 0]);
    expect([nested.status, nested.approved, nested.body]).toEqual([
        "hidden",
        0,
        "",
    ]);
    expect((await row(3)).status).toBe("rejected");
    const hidden = await page(staff, "?state=hidden");
    expect(!!hidden.querySelector("#case-2 button")).toBe(false);
    expect(!!hidden.querySelector("#case-2 a[href*='target=1']")).toBe(true);
    expect(
        (
            await staff.request(queue + "/comment/2/decision", {
                revision_id: "2",
                expected_lock_version: String(nested.version),
                expected_parent_lock_version: String((await story()).version),
                decision: "restore",
                reason_code: "acceptable",
                idempotency_key: key(),
            })
        ).status,
    ).toBe(409);
    expect(
        (await page(staff, "?state=hidden&type=response")).querySelectorAll(
            ".participation-card",
        ).length,
    ).toBe(0);
    await save(staff, "comment", 1, "restore");
    const visible = await read();
    expect(
        visible.includes("Comment fixture 1") &&
            !visible.includes("Reply fixture 4") &&
            !visible.includes("Comment fixture 2"),
    ).toBe(true);
    await save(staff, "comment", 2, "restore");
    await save(staff, "response", 1, "restore");
    const restored = await read();
    expect(
        restored.includes("Reply fixture 4") &&
            restored.includes("Comment fixture 2"),
    ).toBe(true);
    expect(
        await env.db
            .prepare(
                "SELECT count(*) AS n FROM moderation_decisions WHERE target_type='comment'",
            )
            .first("n"),
    ).toBe(3);
});

test("continuation publication, masking and restoration update public time and issue one discoverability event each", async () => {
    await continuation(4);
    await continuation(5);
    const staff = await staffFixture(env);
    const approved = await save(staff, "continuation", 4, "approve");
    expect(approved.headers.get("location")).toContain("type=continuation");
    expect((await story()).public_updated_at).toBe(now);
    expect((await read()).includes("Continuation fixture 4")).toBe(true);
    await save(staff, "continuation", 4, "hide");
    expect((await read()).includes("Continuation fixture 4")).toBe(false);
    await save(staff, "continuation", 4, "restore");
    await save(staff, "continuation", 5, "reject");
    const html = await read();
    expect(
        html.includes("Continuation fixture 4") &&
            !html.includes("Continuation fixture 5"),
    ).toBe(true);
    expect(
        await env.db
            .prepare(
                "SELECT count(*) AS n FROM effects WHERE kind='update_continuation'",
            )
            .first("n"),
    ).toBe(3);
});

test("superseded replies and stale parent versions cannot publish, and a projected reply can be hidden independently", async () => {
    await comment(1, "public");
    await comment(2, "public");
    await env.db
        .prepare(
            "UPDATE reader_comments SET response='Projected answer',response_approved=1 WHERE id=2",
        )
        .run();
    await reply(5, 1);
    const staff = await staffFixture(env);
    const old = await form(staff, "response", 1, "approve");
    await reply(6, 1, 2);
    expect((await staff.request(old.path, old.fields)).status).toBe(409);
    const latest = await form(staff, "response", 1, "approve");
    expect(latest.fields.revision_id).toBe("6");
    await save(staff, "response", 2, "hide");
    expect((await row(2)).response).toBe(null);
    expect((await staff.request(latest.path, latest.fields)).status).toBe(409);
    await save(staff, "response", 2, "restore");
    expect((await row(2)).response).toBe("Projected answer");
    await save(staff, "response", 1, "approve");
    expect((await row(1)).response).toBe("Reply fixture 6");
    await save(staff, "response", 1, "hide");
    expect((await row(1)).response).toBe(null);
    await save(staff, "response", 1, "restore");
    expect((await row(1)).response).toBe("Reply fixture 6");
});

test("closed parents, withdrawn controls and lost content-language grants refuse the original form", async () => {
    await comment(1);
    const staff = await staffFixture(env, {
        admin: false,
        locales: ["en", "de"],
    });
    const { path, fields } = await form(staff, "comment", 1, "approve");
    await env.db.prepare("UPDATE stories SET status='hidden' WHERE id=1").run();
    expect((await staff.request(path, fields)).status).toBe(409);
    await env.db
        .prepare(
            "UPDATE stories SET status='public',version=version+1 WHERE id=1",
        )
        .run();
    await env.db
        .prepare("UPDATE staff_grants SET active=0 WHERE locale='en'")
        .run();
    expect((await staff.request(path, fields)).status).toBe(404);
    expect(
        await env.db
            .prepare("SELECT count(*) AS n FROM staff_participation_commands")
            .first("n"),
    ).toBe(0);
    expect((await row(1)).status).toBe("unpublished");
});

test("a failed final publication event rolls back the decision, receipt, revision and audit, allowing the original retry", async () => {
    await continuation();
    const staff = await staffFixture(env);
    const pending = await form(staff, "continuation", 1, "approve");
    const before = await story();
    await env.db
        .prepare(
            "CREATE TRIGGER block_event BEFORE INSERT ON effects WHEN new.kind='update_continuation' BEGIN SELECT RAISE(ABORT,'Synthetic event unavailable'); END",
        )
        .run();
    const failed = await staff.request(pending.path, pending.fields);
    expect(failed.status).toBe(503);
    expect(await failed.text()).toBe("");
    expect(await story()).toEqual(before);
    expect(
        await env.db
            .prepare("SELECT status FROM reader_continuations WHERE id=1")
            .first("status"),
    ).toBe("unpublished");
    expect(
        await env.db
            .prepare("SELECT count(*) AS n FROM staff_participation_commands")
            .first("n"),
    ).toBe(0);
    expect(
        await env.db
            .prepare(
                "SELECT count(*) AS n FROM staff_audit WHERE action='approve_continuation'",
            )
            .first("n"),
    ).toBe(0);
    await env.db.prepare("DROP TRIGGER block_event").run();
    expect((await staff.request(pending.path, pending.fields)).status).toBe(
        303,
    );
    expect(
        await env.db.prepare("SELECT count(*) AS n FROM effects").first("n"),
    ).toBe(1);
});

test("competing decisions cannot reopen a withdrawn thread or unpublished parent", async () => {
    await comment(1, "public");
    await comment(2, "public", 1);
    const staff = await staffFixture(env);
    const { path, fields } = await form(staff, "comment", 1, "hide");
    const replies = await Promise.all([
        staff.request(path, fields),
        staff.request(path, { ...fields, idempotency_key: key() }),
    ]);
    expect(replies.map((r) => r.status).sort()).toEqual([303, 409]);
    expect((await row(2)).version).toBe(2);
    const restore = await form(staff, "comment", 1, "restore");
    await env.db
        .prepare(
            "UPDATE reader_comments SET status='withdrawn',approved=0 WHERE id=1",
        )
        .run();
    expect((await staff.request(restore.path, restore.fields)).status).toBe(
        409,
    );
    expect(
        await env.db
            .prepare(
                "SELECT count(*) AS n FROM reader_comments WHERE approved_body IS NOT NULL",
            )
            .first("n"),
    ).toBe(0);
    expect((await read()).includes("Comment fixture")).toBe(false);
});

test("MOD-05: hiding a thread cancels its pending author responses across independent restores", async () => {
    await comment(1, "public");
    await comment(2, "public", 1);
    await comment(3, "public");
    await reply(4, 1);
    await reply(5, 2);
    await reply(6, 3);
    const staff = await staffFixture(env);
    const old = await form(staff, "response", 1, "approve");
    await save(staff, "comment", 1, "hide");
    expect(
        await env.db
            .prepare(
                "SELECT id,status FROM reader_response_revisions ORDER BY id",
            )
            .raw(),
    ).toEqual([
        [4, "cancelled"],
        [5, "cancelled"],
        [6, "pending"],
    ]);
    await save(staff, "comment", 1, "restore");
    await save(staff, "comment", 2, "restore");
    const pending = await page(staff, "?type=response&state=pending");
    expect(pending.querySelector("#case-1, #case-2")).toBeNull();
    expect(pending.querySelector("#case-3")).not.toBeNull();
    expect((await staff.request(old.path, old.fields)).status).toBe(409);
    expect(
        (
            await staff.request(old.path, {
                ...old.fields,
                expected_parent_lock_version: String((await story()).version),
            })
        ).status,
    ).toBe(409);
    expect((await row(1)).response).toBeNull();
    expect((await row(2)).response).toBeNull();
    expect(await read()).not.toContain("Reply fixture");
});

test("MOD-05: migration cancels pending responses on existing hidden comments only", async () => {
    await env.db.prepare("DROP TRIGGER staff_cancel_hidden_responses").run();
    await comment(1, "public");
    await comment(2, "public");
    await reply(1, 1);
    await reply(2, 2);
    await save(await staffFixture(env), "comment", 1, "hide");
    await migrateLab(env.db, ["0036_cancel_hidden_responses.sql"]);
    expect(
        await env.db
            .prepare(
                "SELECT id,status FROM reader_response_revisions ORDER BY id",
            )
            .raw(),
    ).toEqual([
        [1, "cancelled"],
        [2, "pending"],
    ]);
});
