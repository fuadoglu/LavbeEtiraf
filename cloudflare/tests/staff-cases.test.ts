import { readFileSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, expect, test } from "vitest";
import catalog from "../.generated/catalog.json";
import { hash, lab, now } from "./lab";
import { redact } from "../src/retention";
import { epoch, sqlTime } from "../src/staff-calendar";
import { staffBrowser, staffFixture, staffPath } from "./staff-fixture";
const key = "base64:" + randomBytes(32).toString("base64");
const token = () => randomBytes(32).toString("base64url");
const command = () => randomBytes(catalog.reader.keyLength / 2).toString("hex");
const story = randomUUID(),
    comment = randomUUID(),
    reviewer = () => staffFixture(env, { admin: false, locales: ["en"] });
const reportPath = staffPath + "/reports",
    appealPath = staffPath + "/appeals";
const report = reportPath + "/1",
    appeal = appealPath + "/1";
const owner = token(),
    ownerHash = hash("session:" + owner);
const byline = "Synthetic alias",
    explanation = "Test report " + randomUUID(),
    appealText = "Test restoration " + randomUUID(),
    body = "Test copy " + randomUUID(),
    text = "Test reply " + randomUUID();
const parse = (html: string) => parseHTML(html).document;
let env: Awaited<ReturnType<typeof lab>>;
type Actor = Awaited<ReturnType<typeof staffFixture>>;
beforeEach(async () => {
    env = await lab(
        [
            {
                public_id: story,
                status: "public",
                locale: "en",
                category_key: "family",
                subtopic: "mother",
                title: "Synthetic title",
                body,
                published_at: now,
            },
        ],
        true,
        key,
    );
    await env.db.batch([
        env.db
            .prepare(
                "INSERT INTO ownership(story,session_hash,recovery_hash) VALUES(1,?,?)",
            )
            .bind(ownerHash, hash(token())),
        env.db
            .prepare(
                "INSERT INTO reader_comments(story,public_id,author_alias,body,status,approved,published_at,owner_hash) VALUES(1,?,?,?,'public',1,?,?)",
            )
            .bind(comment, byline, text, now, ownerHash),
    ]);
});
afterEach(async () => {
    await env?.mf.dispose();
});
async function count(source: string, ...args: string[]) {
    return env.db
        .prepare("SELECT COUNT(*) AS n FROM " + source)
        .bind(...args)
        .first<number>("n");
}
async function submit(
    target: "confession" | "comment" = "confession",
    legal = false,
    details = explanation,
    reason = "privacy",
    visitor = staffBrowser(env),
    expected = 202,
) {
    const suffix =
        "/" + target + "/" + (target === "comment" ? comment : story);
    const opened = await visitor.request(
        "/en/" + (legal ? "legal/" : "") + "report" + suffix,
    );
    expect(opened.status).toBe(200);
    const res = await visitor.request(
        "/en/report/" + (legal ? "legal" : "community") + suffix,
        { idempotency_key: command(), details, reason_code: reason },
    );
    expect(res.status).toBe(expected);
    if (details) expect((await res.text()).includes(details)).toBe(false);
}
async function challenge(target: "confession" | "comment" = "confession") {
    const visitor = staffBrowser(env, {
        "__Host-lavbe-session": owner,
        "__Host-lavbe-csrf": token(),
    });
    const res = await visitor.request(
        "/en/appeal/" + target + "/" + (target === "comment" ? comment : story),
        { idempotency_key: command(), details: appealText },
    );
    expect(res.status).toBe(202);
    expect((await res.text()).includes(appealText)).toBe(false);
}
async function detail(actor: Actor, path: string) {
    const res = await actor.request(path);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    const html = await res.text();
    expect(
        html.includes(ownerHash) ||
            html.includes(owner) ||
            html.includes(actor.secret),
    ).toBe(false);
    const doc = parse(html),
        form = doc.querySelector(".moderation-decision-form");
    const fields = Object.fromEntries(
        [...(form?.querySelectorAll('input[type="hidden"]') ?? [])]
            .filter((x) => x.getAttribute("name") !== "_token")
            .map((x) => [x.getAttribute("name")!, x.getAttribute("value")!]),
    );
    return {
        doc,
        html,
        form,
        fields,
        action: form?.getAttribute("action") ?? "",
    };
}
const decide = (
    fields: Record<string, string>,
    decision: string,
    reason_code = "privacy",
) => ({ ...fields, decision, reason_code });
test("report visibility, encrypted payload binding, queue priorities and private assignment links follow current language grants", async () => {
    await submit("comment", false, explanation, "spam");
    await submit("confession", true, "Synthetic legal grounds", "copyright");
    await submit("confession", false, "Synthetic urgent grounds", "threat");
    const actor = await reviewer(),
        other = await staffFixture(env, { admin: false, locales: ["az"] });
    const queue = await detail(actor, reportPath);
    expect(
        queue.html.includes(explanation) ||
            queue.html.includes(text) ||
            queue.html.includes(body),
    ).toBe(false);
    const links = [...queue.doc.querySelectorAll(".moderation-open")].map((a) =>
        a.getAttribute("href"),
    );
    expect(links).toEqual([reportPath + "/3", reportPath + "/2", report]);
    expect(
        (
            await detail(actor, reportPath + "?priority=urgent")
        ).doc.querySelectorAll(".moderation-open").length,
    ).toBe(1);
    expect(
        (await detail(other, reportPath)).doc.querySelectorAll(
            ".moderation-open",
        ).length,
    ).toBe(0);
    expect((await other.request(reportPath + "?language=en")).status).toBe(404);
    expect((await other.request(report)).status).toBe(404);
    expect((await actor.request(reportPath + "?priority=x")).status).toBe(404);
    const target = await detail(
        actor,
        report + "?back[priority]=normal&back[q]=private",
    );
    expect(
        target.html.includes(explanation) &&
            target.html.includes(text) &&
            !target.html.includes(body),
    ).toBe(true);
    expect(
        target.action.includes("normal") && !target.action.includes("private"),
    ).toBe(true);
    expect(
        (await other.request(target.action, decide(target.fields, "hide")))
            .status,
    ).toBe(404);
    const assignment = target.doc
        .querySelector(".workspace-assignment form")
        ?.getAttribute("action")!;
    expect(
        (await actor.request(assignment, { assignment: "claim" })).status,
    ).toBe(302);
    expect(
        (
            await detail(actor, reportPath + "?assignment=mine")
        ).doc.querySelectorAll(".moderation-open").length,
    ).toBe(1);
    await env.db
        .prepare(
            "UPDATE reader_report_submissions SET encrypted_details=(SELECT encrypted_details FROM reader_report_submissions WHERE id=2) WHERE id=1",
        )
        .run();
    const bad = await actor.request(report);
    expect(bad.status).toBe(409);
    expect((await bad.text()).includes(explanation)).toBe(false);
    await env.db
        .prepare("UPDATE staff_grants SET active=0 WHERE user_id=?")
        .bind(actor.id)
        .run();
    expect((await actor.request(report)).headers.get("location")).toBe(
        staffPath + "/login",
    );
    expect(await count("staff_case_commands")).toBe(0);
});

test("a report hides the public projection exactly once and the original reviewer steps aside for a qualified appeal reviewer", async () => {
    await submit();
    const first = await reviewer(),
        second = await reviewer();
    const item = await detail(first, report);
    expect(item.html.includes(body) && item.html.includes(explanation)).toBe(
        true,
    );
    const hide = decide(item.fields, "hide");
    expect(
        (await first.request(item.action, { ...hide, _token: "" })).status,
    ).toBe(403);
    expect(
        (await first.request(item.action, { ...hide, decision: "close" }))
            .status,
    ).toBe(409);
    expect(
        (
            await first.request(item.action, {
                ...hide,
                reason_code: "no_violation",
            })
        ).status,
    ).toBe(422);
    const race = await Promise.all([
        first.request(item.action, hide),
        first.request(item.action.replace("/en/", "/az/"), hide),
    ]);
    expect(race.map((r) => r.status)).toEqual([303, 303]);
    expect(
        (await first.request(item.action, { ...hide, reason_code: "spam" }))
            .status,
    ).toBe(409);
    expect(await count("staff_case_commands")).toBe(1);
    expect(
        await count(
            "reader_report_groups WHERE resolution='hidden' AND status='resolved' AND staff_assignee_id IS NULL AND reviewer_id=?",
            first.id,
        ),
    ).toBe(1);
    expect(await count("staff_audit WHERE action='hide_report'")).toBe(1);
    expect(
        await count(
            "moderation_decisions WHERE decision='hide' AND actor_id=?",
            first.id,
        ),
    ).toBe(1);
    expect(await count("effects WHERE kind='hide'")).toBe(1);
    expect(
        await count(
            "stories WHERE status='hidden' AND version=2 AND public_before_hide=1",
        ),
    ).toBe(1);
    expect((await detail(second, report)).form).toBeNull();
    expect(
        (
            await detail(second, reportPath + "?state=resolved")
        ).doc.querySelectorAll(".moderation-open").length,
    ).toBe(1);
    const guest = staffBrowser(env);
    expect(
        (
            await (await guest.request("/en/confession/" + story)).text()
        ).includes(body),
    ).toBe(false);
    await challenge();
    expect((await detail(first, appealPath)).html.includes(appealText)).toBe(
        false,
    );
    const review = await detail(first, appeal);
    expect(review.html.includes(appealText) && review.html.includes(body)).toBe(
        true,
    );
    const restore = decide(review.fields, "restore");
    expect((await first.request(review.action, restore)).status).toBe(409);
    expect(
        (await second.request(review.action, { ...restore, decision: "close" }))
            .status,
    ).toBe(409);
    expect((await second.request(review.action, restore)).status).toBe(303);
    expect((await second.request(review.action, restore)).status).toBe(303);
    expect(
        await count(
            "reader_appeals WHERE status='resolved' AND resolution='restore' AND reviewed_by_user_id=?",
            second.id,
        ),
    ).toBe(1);
    expect(
        await count(
            "stories WHERE status='public' AND version=3 AND public_before_hide=0",
        ),
    ).toBe(1);
    expect(await count("effects WHERE kind='public'")).toBe(1);
    expect(await count("moderation_decisions WHERE decision='restore'")).toBe(
        1,
    );
    expect(
        (
            await (await guest.request("/en/confession/" + story)).text()
        ).includes(body),
    ).toBe(true);
    for (const table of [
        "staff_case_commands",
        "staff_audit",
        "moderation_decisions",
        "reader_report_submissions",
        "reader_appeals",
    ]) {
        const saved = JSON.stringify(
            (await env.db.prepare("SELECT * FROM " + table).all()).results,
        );
        expect(
            saved.includes(explanation) ||
                saved.includes(appealText) ||
                saved.includes(hide.idempotency_key) ||
                saved.includes(body),
        ).toBe(false);
    }
});

test("comment decisions recheck all versions, retain the approved snapshot and never expose unpublished replies", async () => {
    await submit("comment");
    const actor = await reviewer();
    const id = randomUUID(),
        privateReply = randomUUID();
    await env.db
        .prepare(
            "INSERT INTO reader_comments(story,parent,public_id,author_alias,body,status,approved,published_at) VALUES(1,1,?,?,?,'unpublished',0,NULL)",
        )
        .bind(id, byline, privateReply)
        .run();
    const item = await detail(actor, report);
    const hide = decide(item.fields, "hide");
    for (const field of [
        "revision_id",
        "expected_parent_lock_version",
        "expected_target_lock_version",
        "expected_group_lock_version",
    ]) {
        expect(
            (await actor.request(item.action, { ...hide, [field]: "99" }))
                .status,
        ).toBe(409);
    }
    expect((await actor.request(item.action, hide)).status).toBe(303);
    expect(
        await count(
            "reader_comments WHERE id=1 AND status='hidden' AND version=2 AND approved=0 AND body='' AND approved_body=?",
            text,
        ),
    ).toBe(1);
    expect(
        await count("reader_comments WHERE id=2 AND status='rejected'"),
    ).toBe(1);
    expect(await count("stories WHERE version=2 AND status='public'")).toBe(1);
    await challenge("comment");
    const review = await detail(actor, appeal);
    expect(
        review.html.includes(text) && !review.html.includes(privateReply),
    ).toBe(true);
    expect(
        (await actor.request(review.action, decide(review.fields, "restore")))
            .status,
    ).toBe(303);
    expect(
        await count(
            "reader_comments WHERE id=1 AND status='public' AND version=3 AND approved=1 AND body=?",
            text,
        ),
    ).toBe(1);
    expect(
        await count("reader_comments WHERE id=2 AND status='rejected'"),
    ).toBe(1);
    expect(await count("stories WHERE version=3 AND status='public'")).toBe(1);
    expect(
        await count("moderation_decisions WHERE target_type='comment'"),
    ).toBe(2);
});

const expireReports = (seconds = 0) =>
    redact(
        {
            DB: env.db,
            LAB: "synthetic",
            TEST_KEY: key,
            TEST_RETENTION: { resolved: 90 },
        },
        sqlTime(epoch(now) + (90 * 86400 + seconds) * 1000),
    );

async function dismissReport(actor: Actor) {
    const item = await detail(actor, report);
    expect(
        (
            await actor.request(
                item.action,
                decide(item.fields, "dismiss", "no_violation"),
            )
        ).status,
    ).toBe(303);
}

test("a retained group keeps its history, suppresses duplicates and accepts a decision on fresh evidence", async () => {
    const actor = await reviewer(),
        other = await staffFixture(env, { admin: false, locales: ["az"] }),
        reporter = staffBrowser(env),
        original = (expected: number) =>
            submit(
                "confession",
                false,
                explanation,
                "privacy",
                reporter,
                expected,
            );
    await original(202);
    await submit("confession", false, "", "spam");
    await dismissReport(actor);
    expect(await expireReports(-1)).toBe(0);
    expect((await detail(actor, report)).html.includes(explanation)).toBe(true);
    await env.db
        .prepare("INSERT INTO retention_hold(story,held) VALUES(1,1)")
        .run();
    expect(await expireReports()).toBe(0);
    await env.db
        .prepare("UPDATE retention_hold SET held=0 WHERE story=1")
        .run();
    expect(await expireReports()).toBe(1);
    expect(await expireReports()).toBe(0);
    const closed = await detail(actor, report);
    expect(closed.html.includes(explanation)).toBe(false);
    expect(closed.doc.querySelectorAll(".moderation-submission").length).toBe(
        2,
    );
    expect(
        closed.doc.querySelectorAll(".moderation-submission .muted").length,
    ).toBe(1);
    expect(
        closed.doc.querySelector(".moderation-submission .muted")?.textContent,
    ).toBe("The explanation was deleted when its retention period ended.");
    expect((await other.request(report)).status).toBe(404);
    await original(200);
    expect(
        await count(
            "reader_report_groups WHERE status='resolved' AND report_count=2",
        ),
    ).toBe(1);
    const latest = "Synthetic updated evidence";
    await submit("confession", false, latest, "threat");
    expect(await expireReports(1)).toBe(0);
    const reopened = await detail(actor, report);
    expect(
        reopened.html.includes(latest) && !reopened.html.includes(explanation),
    ).toBe(true);
    expect(
        reopened.doc.querySelectorAll(".moderation-submission .muted").length,
    ).toBe(1);
    expect((await other.request(report)).status).toBe(404);
    await dismissReport(actor);
    expect(
        await count(
            "reader_report_groups WHERE status='resolved' AND report_count=3",
        ),
    ).toBe(1);
    expect(await count("staff_case_commands WHERE decision='dismiss'")).toBe(2);
});

test("only an authenticated removal counts as expired, including beside fresh comment evidence", async () => {
    const actor = await reviewer();
    await submit("comment");
    await dismissReport(actor);
    expect(await expireReports()).toBe(1);
    await submit("comment", false, "Synthetic new report", "spam");
    const current = await detail(actor, report);
    expect(current.html.includes("Synthetic new report")).toBe(true);
    const changeReason = (reason: string) =>
        env.db
            .prepare(
                "UPDATE reader_report_submissions SET reason_code=? WHERE id=1",
            )
            .bind(reason)
            .run();
    await changeReason("spam");
    expect((await actor.request(report)).status).toBe(409);
    await changeReason("privacy");
    expect((await actor.request(report)).status).toBe(200);
    for (const value of [
        "NULL",
        "X''",
        "randomblob(48)",
        "(SELECT encrypted_details FROM reader_report_submissions WHERE id=1)",
    ]) {
        await env.db
            .prepare(
                "UPDATE reader_report_submissions SET encrypted_details=" +
                    value +
                    " WHERE id=2",
            )
            .run();
        const bad = await actor.request(report);
        expect(bad.status).toBe(409);
        expect((await bad.text()).includes("Synthetic new report")).toBe(false);
    }
});

test("dismissal, grouped reopening and closure of related evidence preserve visibility and invalidate old decisions", async () => {
    const actor = await reviewer();
    await submit();
    const initial = await detail(actor, report);
    const close = decide(initial.fields, "dismiss", "no_violation");
    await submit("confession", false, "Synthetic second report", "spam");
    expect((await actor.request(initial.action, close)).status).toBe(409);
    const current = await detail(actor, report);
    expect(current.doc.querySelectorAll(".moderation-submission").length).toBe(
        2,
    );
    const dismiss = decide(current.fields, "dismiss", "no_violation");
    expect((await actor.request(current.action, dismiss)).status).toBe(303);
    expect(
        await count("reader_report_groups WHERE resolution='dismissed'"),
    ).toBe(1);
    expect(await count("stories WHERE status='public' AND version=1")).toBe(1);
    await submit("confession", false, "Synthetic updated evidence", "threat");
    expect(
        await count(
            "reader_report_groups WHERE resolution IS NULL AND reviewer_id IS NULL AND priority='urgent'",
        ),
    ).toBe(1);
    expect((await actor.request(current.action, dismiss)).status).toBe(303);
    expect(await count("reader_report_groups WHERE status='pending'")).toBe(1);
    await submit("confession", true, "Synthetic legal notice", "copyright");
    const open = await detail(actor, report);
    expect(
        (await actor.request(open.action, decide(open.fields, "hide"))).status,
    ).toBe(303);
    const related = await detail(actor, reportPath + "/2");
    expect(!!related.form?.querySelector('button[value="close"]')).toBe(true);
    expect(
        (
            await actor.request(
                related.action,
                decide(related.fields, "hide", "legal"),
            )
        ).status,
    ).toBe(409);
    expect(
        (
            await actor.request(
                related.action,
                decide(related.fields, "close", "legal"),
            )
        ).status,
    ).toBe(303);
    expect(
        await count("reader_report_groups WHERE resolution='already_private'"),
    ).toBe(1);
    expect(await count("stories WHERE status='hidden' AND version=2")).toBe(1);
    expect(await count("moderation_decisions")).toBe(1);
});

test("an older appeal cannot restore a newer hide or bypass independent review on closure", async () => {
    const actor = await reviewer(),
        second = await reviewer();
    await submit();
    const initial = await detail(actor, report);
    await actor.request(initial.action, decide(initial.fields, "hide"));
    await challenge();
    const original = await detail(second, appeal);
    await env.db.batch([
        env.db.prepare(
            "UPDATE stories SET status='public',version=3,public_before_hide=0 WHERE id=1",
        ),
        env.db.prepare(
            "UPDATE stories SET status='hidden',version=4,public_before_hide=1 WHERE id=1",
        ),
        env.db
            .prepare(
                "INSERT INTO moderation_decisions(target_type,target_id,story,decision,resulting_lock_version,created_at,actor_id) VALUES('confession',1,1,'restore',3,?,?),('confession',1,1,'hide',4,?,?)",
            )
            .bind(now, second.id, now, second.id),
    ]);
    expect(
        (
            await second.request(
                original.action,
                decide(original.fields, "restore"),
            )
        ).status,
    ).toBe(409);
    const stale = await detail(second, appeal);
    expect(!!stale.form?.querySelector('button[value="close"]')).toBe(true);
    expect(!!stale.form?.querySelector('button[value="restore"]')).toBe(false);
    expect(
        (await second.request(stale.action, decide(stale.fields, "restore")))
            .status,
    ).toBe(409);
    expect(
        (await actor.request(stale.action, decide(stale.fields, "close")))
            .status,
    ).toBe(409);
    expect(
        (await second.request(stale.action, decide(stale.fields, "close")))
            .status,
    ).toBe(303);
    expect(
        await count(
            "reader_appeals WHERE resolution='close' AND status='resolved'",
        ),
    ).toBe(1);
    expect(await count("stories WHERE status='hidden' AND version=4")).toBe(1);
    expect(await count("moderation_decisions")).toBe(3);
});

test("private report history is paged separately and all localized controls render without secrets", async () => {
    const actor = await reviewer();
    await submit();
    await env.db.batch(
        Array.from({ length: catalog.staff.historySize }, () =>
            env.db
                .prepare(
                    "INSERT INTO reader_report_submissions(target_type,target_id,story,channel,reporter_hash,idempotency_hash,payload_fingerprint,reason_code,encrypted_details,created_at) SELECT target_type,target_id,story,channel,?,?,payload_fingerprint,reason_code,encrypted_details,created_at FROM reader_report_submissions WHERE id=1",
                )
                .bind(hash(token()), hash(token())),
        ),
    );
    const first = await detail(actor, report + "?back[priority]=urgent");
    expect(first.doc.querySelectorAll(".moderation-submission").length).toBe(
        catalog.staff.historySize,
    );
    const href = first.doc
        .querySelector(".pagination a")!
        .getAttribute("href")!;
    expect(href.includes("submissions_page=2") && href.includes("urgent")).toBe(
        true,
    );
    const last = await detail(actor, href);
    expect(last.doc.querySelectorAll(".moderation-submission").length).toBe(1);
    expect((await actor.request(report + "?submissions_page=3")).status).toBe(
        404,
    );
    expect((await actor.request(reportPath + "?reports_page=2")).status).toBe(
        404,
    );
    for (const l of catalog.languages) {
        const list = await detail(
            actor,
            "/" + l.segment + "/moderation/reports",
        );
        expect(
            list.doc.querySelector(".moderation-open")?.textContent?.trim(),
        ).toBe(l.moderation.open_report_action);
        expect(list.html.includes(explanation)).toBe(false);
    }
});

const unavailableCounts = () =>
    env.db
        .prepare(readFileSync("scripts/count_unavailable_cases.sql", "utf8"))
        .first();

test("erasure leaves metadata-only cases until independent closure and release of all holds", async () => {
    await submit("comment");
    await submit("confession", true, "Synthetic notice", "copyright");
    await submit("comment", true, "Secondary notice", "privacy");
    const first = await reviewer(),
        second = await reviewer(),
        admin = await staffFixture(env);
    const item = await detail(first, report);
    expect(
        (await first.request(item.action, decide(item.fields, "hide"))).status,
    ).toBe(303);
    await challenge("comment");
    const open = reportPath + "/2",
        nested = reportPath + "/3";
    const stale = await detail(second, open);
    expect(await unavailableCounts()).toEqual({ reports: 0, appeals: 0 });
    const removed = await admin.request(staffPath + "/confessions/1/decision", {
        decision: "terminal_delete",
        reason_code: "legal",
        revision_id: "1",
        expected_lock_version: stale.fields.expected_parent_lock_version!,
        confirm_terminal_delete: "1",
        idempotency_key: command(),
    });
    expect(removed.status).toBe(303);
    expect(await count("stories WHERE status='deleted'")).toBe(1);
    expect(await unavailableCounts()).toEqual({ reports: 2, appeals: 1 });
    expect(
        (await second.request(stale.action, decide(stale.fields, "hide")))
            .status,
    ).toBe(409);
    const other = await staffFixture(env, { admin: false, locales: ["az"] });
    expect((await other.request(open)).status).toBe(404);
    const prune = (days = 31) =>
        redact(
            {
                DB: env.db,
                LAB: "synthetic",
                TEST_KEY: key,
                TEST_RETENTION: { deleted: 30 },
            },
            sqlTime(epoch(now) + days * 86400000),
        );
    expect(await prune()).toBe(0);
    expect((await detail(second, reportPath)).html).toContain(open);
    expect((await detail(second, appealPath)).html).toContain(appeal);
    for (const path of [open, nested, appeal]) {
        const card = await detail(second, path);
        for (const value of [
            explanation,
            appealText,
            body,
            text,
            byline,
            "Synthetic notice",
            "Secondary notice",
        ])
            expect(card.html).not.toContain(value);
        expect(card.fields.expected_target_lock_version).toBe("0");
        expect(
            card.form?.querySelectorAll('button[name="decision"]'),
        ).toHaveLength(1);
        expect(card.form?.querySelector('button[value="close"]')).toBeTruthy();
        const close = decide(card.fields, "close");
        if (path === appeal) {
            expect(await unavailableCounts()).toEqual({
                reports: 0,
                appeals: 1,
            });
            expect(await prune()).toBe(0);
            expect((await first.request(card.action, close)).status).toBe(409);
            expect(
                (
                    await second.request(
                        card.action,
                        decide(card.fields, "restore"),
                    )
                ).status,
            ).toBe(409);
        } else {
            expect(
                (
                    await second.request(
                        card.action,
                        decide(card.fields, "dismiss", "no_violation"),
                    )
                ).status,
            ).toBe(409);
        }
        expect((await other.request(card.action, close)).status).toBe(404);
        expect((await second.request(card.action, close)).status).toBe(303);
        expect((await second.request(card.action, close)).status).toBe(303);
    }
    expect(await unavailableCounts()).toEqual({ reports: 0, appeals: 0 });
    expect(await count("staff_case_commands WHERE decision='close'")).toBe(3);
    expect(
        await count(
            "staff_audit WHERE action IN ('close_report','close_appeal')",
        ),
    ).toBe(3);
    expect(await count("stories WHERE status='deleted'")).toBe(1);
    expect(await prune(29)).toBe(0);
    await env.db
        .prepare("INSERT INTO retention_hold(story,held) VALUES(1,1)")
        .run();
    expect(await prune()).toBe(0);
    await env.db
        .prepare("UPDATE retention_hold SET held=0 WHERE story=1")
        .run();
    expect(await prune()).toBe(1);
    expect(
        await count("reader_comments WHERE body='' AND approved_body IS NULL"),
    ).toBe(1);
    expect(await prune()).toBe(0);
}, 90000);

test("MOD-05: restoring a reported comment never requeues its pending author response", async () => {
    await submit("comment");
    const actor = await reviewer();
    await env.db
        .prepare(
            "INSERT INTO reader_response_revisions(comment,command,revision,body,submitted_at) VALUES(1,?,1,?,?)",
        )
        .bind(command(), "Synthetic pending reply", now)
        .run();
    const item = await detail(actor, report);
    expect(
        (await actor.request(item.action, decide(item.fields, "hide"))).status,
    ).toBe(303);
    expect(
        await count("reader_response_revisions WHERE status='cancelled'"),
    ).toBe(1);
    await challenge("comment");
    const review = await detail(actor, appeal);
    expect(
        (await actor.request(review.action, decide(review.fields, "restore")))
            .status,
    ).toBe(303);
    expect(
        (
            await actor.request(
                staffPath + "/participation/response/1/decision",
                {
                    decision: "approve",
                    reason_code: "acceptable",
                    revision_id: "1",
                    expected_lock_version: "1",
                    expected_parent_lock_version:
                        item.fields.expected_parent_lock_version!,
                    idempotency_key: command(),
                },
            )
        ).status,
    ).toBe(409);
    expect(
        await count(
            "reader_response_revisions WHERE status IN ('pending','approved')",
        ),
    ).toBe(0);
    expect(
        await count(
            "reader_comments WHERE id=1 AND status='public' AND response IS NULL AND response_approved=0",
        ),
    ).toBe(1);
});
