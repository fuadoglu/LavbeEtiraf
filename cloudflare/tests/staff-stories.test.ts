import { redact } from "../src/retention";
import { randomBytes, randomUUID } from "node:crypto";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import catalog from "../.generated/catalog.json";
import { lang } from "../src/data";
import { classify } from "../src/staff-subtopics";
import { hash, lab, now, origin } from "./lab";
import { staffFixture, staffBrowser } from "./staff-fixture";

const item = "/az/moderation/confessions/1";
const decision = item + "/decision";
const key = () => randomBytes(catalog.reader.keyLength / 2).toString("hex");
const title = "Synthetic edition";
const body = "This is a synthetic private draft about jealousy.";
const internal = "INTERNAL FIXTURE TEXT";
const feedback = "Synthetic private feedback";
const publicId = randomUUID();
const publicUrl = "/en/confession/" + publicId;
let env: Awaited<ReturnType<typeof lab>>;
type Staff = Awaited<ReturnType<typeof staffFixture>>;
const rows = (table: string) =>
    env.db.prepare("SELECT count(*) AS n FROM " + table).first<number>("n");
function command(action: string, expected = 1, revision = 1) {
    return {
        decision: action,
        revision_id: String(revision),
        expected_lock_version: String(expected),
        idempotency_key: key(),
        reason_code:
            action === "terminal_delete"
                ? "legal"
                : ["approve", "restore"].includes(action)
                  ? "acceptable"
                  : "privacy",
    };
}
async function issue(revision = 1, text = body, topic = "relationships") {
    await env.db
        .prepare(
            "INSERT INTO write_revisions(story,revision,title,body,category_key,reviews_open,submitted_at,age_confirmed_at,submission_key_hash,payload_fingerprint) VALUES(1,?,?,?,?,0,?,?,?,?)",
        )
        .bind(revision, title, text, topic, now, now, hash(key()), hash(key()))
        .run();
}
async function story() {
    return (await env.db.prepare("SELECT * FROM stories WHERE id=1").first())!;
}
async function userView(path = publicUrl) {
    return env.mf.dispatchFetch(origin + path, { redirect: "manual" });
}
async function review(staff: Staff, path = item) {
    const response = await staff.request(path);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("x-robots-tag")).toContain("noindex");
    const html = await response.text();
    expect(html.includes(internal) || html.includes(feedback)).toBe(false);
    return parseHTML(html).document;
}
async function approve(staff: Staff) {
    const response = await staff.request(decision, command("approve"));
    expect(response.status).toBe(303);
    const row = await story();
    expect(row.status).toBe("public");
    expect(row.version).toBe(2);
    return row;
}

test("the Laravel classifier examples cover exact, near, ambiguous, unrelated and non-spaced text", () => {
    const cases = [
        [
            "az",
            "relationships",
            "MƏNİ ALDATDI… Bunu dünən öyrəndim.",
            "infidelity",
        ],
        ["az", "relationships", "Xəyanətdən sonra", "infidelity"],
        ["en", "relationships", "He doesn't love me back.", "unrequited-love"],
        ["de", "relationships", "Wir haben uns getrennt.", "breakup"],
        ["fr", "life-changes", "Mon ex me manque.", "after-breakup"],
        [
            "az",
            "family",
            "Qardaşımın toyuna gedəcəyimi yalnız dünən ona dedim.",
            "siblings",
        ],
        ["en", "relationships", "Divorce and jealousy", null],
        ["en", "relationships", "I saw some birds yesterday.", null],
        ["az", "family", "Məni aldatdı", null],
        [
            "nl",
            "life-changes",
            "Ik mis mijn ex vooral op zondagochtend.",
            "after-breakup",
        ],
        [
            "sv",
            "everyday",
            "Jag ville sjunka genom jorden när de läste upp meddelandet.",
            "embarrassing",
        ],
        [
            "nb",
            "relationships",
            "Jeg var utro og vet ikke hvordan jeg skal fortelle det.",
            "infidelity",
        ],
        [
            "da",
            "life-changes",
            "Jeg flyttede til udlandet sidste sommer for at få ro.",
            "migration",
        ],
        [
            "fi",
            "life-changes",
            "Kaipaan eksääni varsinkin sunnuntaisin.",
            "after-breakup",
        ],
        [
            "ja",
            "relationships",
            "昨日振られたけど、まだ信じられない。",
            "breakup",
        ],
        [
            "ko",
            "everyday",
            "밤에 문을 세 번 확인하는 이상한 버릇이 있어요.",
            "habits",
        ],
        [
            "es",
            "family",
            "Mi padre sigue esperando que estudie medicina.",
            "father",
        ],
        [
            "it",
            "relationships",
            "Mi ha tradito e mi vergogno ancora di dirlo agli amici.",
            "infidelity",
        ],
        [
            "pt-br",
            "relationships",
            "A gente terminou e não contei pra ninguém.",
            "breakup",
        ],
        [
            "pl",
            "relationships",
            "Rozstaliśmy się w maju i do dziś trzymam ten list.",
            "breakup",
        ],
        [
            "tr",
            "work",
            "Dün işten çıkarıldım, aileme hâlâ söylemedim.",
            "unemployment",
        ],
        [
            "ru",
            "relationships",
            "Мы расстались осенью, но он до сих пор мне пишет.",
            "breakup",
        ],
    ] as const;
    for (const [locale, category, text, expected] of cases)
        expect(classify(lang(locale)!, category, "", text)).toBe(expected);
    for (const code of ["ja", "ko"]) {
        const l = lang(code)!;
        const term = l.terms.relationships.jealousy[0]!;
        expect(classify(l, "relationships", "", term + term)).toBe("jealousy");
    }
    expect(
        classify(
            lang("en")!,
            "relationships",
            "A secret love!",
            "My secret relationship ended after a divorce.",
        ),
    ).toBe("secret-love");
});

describe("staff story decisions", () => {
    beforeEach(async () => {
        env = await lab();
        await env.db
            .prepare(
                "INSERT INTO stories(public_id,author_alias,locale,category_key,status,title,body,folded_title,folded_body,content_hash,reviews_open) VALUES(?,'Lavbe #ABC00001','en','relationships','unpublished','','','','','',0)",
            )
            .bind(publicId)
            .run();
        await issue();
    });
    afterEach(async () => {
        await env?.mf.dispose();
    });

    test("reject permits only expired, unheld redaction and retains the audit chain", async () => {
        const staff = await staffFixture(env);
        const db = env.db;
        const rewrite = () =>
            db
                .prepare(
                    "UPDATE write_revisions SET body='different' WHERE story=1",
                )
                .run();
        await expect(rewrite()).rejects.toThrow();
        expect(
            (
                await staff.request(decision, {
                    ...command("reject"),
                    author_message: feedback,
                })
            ).status,
        ).toBe(303);
        await expect(rewrite()).rejects.toThrow();
        const e = {
            DB: db,
            LAB: "synthetic",
            TEST_RETENTION: { rejected: 30 },
        };
        const future = "2027-02-01 00:00:00";
        const state = () =>
            db
                .prepare(
                    "SELECT title,body,status,moderator_message FROM write_revisions WHERE story=1",
                )
                .first();
        expect(await redact(e, now)).toBe(0);
        await db.prepare("INSERT INTO retention_hold VALUES(1,1)").run();
        expect(await redact(e, future)).toBe(0);
        expect(await state()).toMatchObject({
            title,
            body,
            status: "rejected",
            moderator_message: feedback,
        });
        await db.prepare("DELETE FROM retention_hold").run();
        expect(await redact(e, future)).toBeGreaterThan(0);
        expect(await state()).toEqual({
            title: "…",
            body: "…",
            status: "rejected",
            moderator_message: null,
        });
        expect(await redact(e, future)).toBe(0);
        await expect(rewrite()).rejects.toThrow();
        expect(await rows("staff_story_commands")).toBe(1);
    });
    test("pending content stays private and an approval is atomic across parallel submissions and languages", async () => {
        const staff = await staffFixture(env);
        const doc = await review(staff);
        expect(
            doc.querySelector(".moderation-story")?.textContent?.includes(body),
        ).toBe(true);
        expect((await userView()).status).toBe(404);
        const request = { ...command("approve"), internal_note: internal };
        const responses = await Promise.all([
            staff.request(decision, request),
            staff.request(decision, request),
        ]);
        expect(responses.map((r) => r.status)).toEqual([303, 303]);
        expect(
            (await staff.request(decision.replace("/az/", "/de/"), request))
                .status,
        ).toBe(303);
        expect(
            (
                await staff.request(decision, {
                    ...request,
                    internal_note: "changed",
                })
            ).status,
        ).toBe(409);
        const updated = await story();
        expect(updated.status).toBe("public");
        expect(updated.version).toBe(2);
        expect(updated.subtopic).toBe("jealousy");
        expect(updated.content_hash).toBe(
            hash("this is a synthetic private draft about jealousy"),
        );
        expect(updated.ad_decision).toBe("pending");
        expect(await rows("staff_story_commands")).toBe(1);
        expect(await rows("effects")).toBe(1);
        expect(
            await env.db
                .prepare(
                    "SELECT count(*) AS n FROM staff_audit WHERE action='approve'",
                )
                .first("n"),
        ).toBe(1);
        expect(
            await env.db
                .prepare(
                    "SELECT count(*) AS n FROM terms WHERE terms MATCH 'jealousy'",
                )
                .first("n"),
        ).toBe(1);
        expect(
            JSON.stringify(
                await env.db
                    .prepare("SELECT * FROM staff_story_commands")
                    .first(),
            ).includes(internal),
        ).toBe(false);
        const html = await (await userView()).text();
        expect(html.includes(body)).toBe(true);
        expect(html.includes(internal)).toBe(false);
    });

    test("language and role fences protect the actual content and its initial corrected language", async () => {
        const staff = await staffFixture(env, {
            admin: false,
            locales: ["en"],
        });
        const outsider = await staffFixture(env, {
            admin: false,
            locales: ["az"],
        });
        expect((await outsider.request(item)).status).toBe(404);
        expect(
            (await outsider.request(decision, command("approve"))).status,
        ).toBe(404);
        const request = {
            ...command("approve"),
            content_locale: "de",
            category_key: "family",
            subtopic_key: "mother",
        };
        expect((await staff.request(decision, request)).status).toBe(404);
        expect(
            (
                await staff.request(decision, {
                    ...command("terminal_delete"),
                    confirm_terminal_delete: "1",
                })
            ).status,
        ).toBe(404);
        await env.db
            .prepare(
                "INSERT INTO staff_grants(user_id,role,locale,reason) VALUES(?,'moderator','de','Synthetic')",
            )
            .bind(staff.id)
            .run();
        expect(
            (
                await staff.request(decision, {
                    ...request,
                    subtopic_key: "jealousy",
                })
            ).status,
        ).toBe(422);
        expect((await staff.request(decision, request)).status).toBe(303);
        const row = await story();
        expect([
            row.locale,
            row.category_key,
            row.subtopic,
            row.public_revision,
        ]).toEqual(["de", "family", "mother", 2]);
        expect((await userView()).status).toBe(404);
        expect((await userView("/de/confession/" + publicId)).status).toBe(200);
        const revisions = await env.db
            .prepare(
                "SELECT status,category_key FROM write_revisions ORDER BY revision",
            )
            .all();
        expect(revisions.results).toEqual([
            { status: "cancelled", category_key: "relationships" },
            { status: "approved", category_key: "family" },
        ]);
        expect(
            (
                await staff.request(item + "/ads", {
                    expected_decision: "pending",
                    eligible: "1",
                    expected_visibility_version: "2",
                })
            ).status,
        ).toBe(404);
        await env.db
            .prepare(
                "UPDATE staff_grants SET active=0 WHERE user_id=? AND locale='de'",
            )
            .bind(staff.id)
            .run();
        expect((await staff.request(item)).status).toBe(404);
        expect((await staff.request(decision, request)).status).toBe(404);
    });

    test("only the owner sees sanitized private revision feedback; another pending edit cannot displace approved text", async () => {
        const staff = await staffFixture(env);
        const session = randomBytes(32).toString("base64url");
        await env.db
            .prepare(
                "INSERT INTO ownership(story,session_hash,recovery_hash) VALUES(1,?,?)",
            )
            .bind(hash("session:" + session), hash(key()))
            .run();
        const data = command("request_changes");
        expect((await staff.request(decision, data)).status).toBe(422);
        expect(
            (
                await staff.request(decision, {
                    ...data,
                    author_message: "<i></i>",
                })
            ).status,
        ).toBe(422);
        expect(
            (
                await staff.request(decision, {
                    ...data,
                    author_message: "<b>" + feedback + "</b>",
                    internal_note: internal,
                })
            ).status,
        ).toBe(303);
        const path = "/en/my/" + publicId;
        const owner = staffBrowser(env, { "__Host-lavbe-session": session });
        const html = await (await owner.request(path)).text();
        expect(html.includes(feedback)).toBe(true);
        expect(
            html.includes("<b>" + feedback + "</b>") || html.includes(internal),
        ).toBe(false);
        expect((await userView(path)).status).toBe(404);
        expect((await userView()).status).toBe(404);
        await issue(2, "Approved text");
        expect(
            (await staff.request(decision, command("approve", 2, 2))).status,
        ).toBe(303);
        await issue(3, "Confidential new text");
        const doc = await review(staff);
        expect(
            doc
                .querySelector(".moderation-story--previous")
                ?.textContent?.includes("Approved text"),
        ).toBe(true);
        const edit = command("approve", 3, 3);
        expect(
            (await staff.request(decision, { ...edit, content_locale: "fr" }))
                .status,
        ).toBe(409);
        expect(
            (
                await staff.request(decision, {
                    ...command("reject", 3, 3),
                    author_message: feedback,
                })
            ).status,
        ).toBe(303);
        const visible = await (await userView()).text();
        expect(visible.includes("Approved text")).toBe(true);
        expect(
            visible.includes(feedback) ||
                visible.includes("Confidential new text"),
        ).toBe(false);
    });

    test("a public snapshot without revision history remains reviewable beside an unapproved edit", async () => {
        const staff = await staffFixture(env);
        await env.db
            .prepare(
                "UPDATE stories SET status='public',approved=1,ever_public=1,published_at=?,title='Visible edition',body='Visible fixture' WHERE id=1",
            )
            .bind(now)
            .run();
        const pending = await review(staff);
        expect(
            pending
                .querySelector(".moderation-story")
                ?.textContent?.includes(body),
        ).toBe(true);
        const published = await review(
            staff,
            item + "?published=1&back[state]=public&back[language]=en",
        );
        expect(
            published
                .querySelector(".moderation-story")
                ?.textContent?.includes("Visible fixture"),
        ).toBe(true);
        expect(
            published
                .querySelector(".moderation-story")
                ?.textContent?.includes(body),
        ).toBe(false);
        const id = Number(
            published
                .querySelector('input[name="revision_id"]')
                ?.getAttribute("value"),
        );
        expect(id > 1).toBe(true);
        expect(
            (await staff.request(decision, command("hide", 1, 1))).status,
        ).toBe(409);
        expect(
            (await staff.request(decision, command("hide", 1, id))).status,
        ).toBe(303);
        expect((await userView()).status).toBe(404);
        expect(
            (
                await staff.request(decision, {
                    ...command("restore", 2, id),
                    restore_reviewed: "1",
                })
            ).status,
        ).toBe(303);
        const html = await (await userView()).text();
        expect(html.includes("Visible fixture") && !html.includes(body)).toBe(
            true,
        );
    });

    test("stale versions and competing decisions produce one winner and one audit", async () => {
        const staff = await staffFixture(env);
        expect(
            (
                await staff.request(decision, {
                    ...command("approve"),
                    reason_code: "legal",
                })
            ).status,
        ).toBe(422);
        expect(
            (await staff.request(decision, command("approve", 3))).status,
        ).toBe(409);
        expect(
            (await staff.request(decision, command("approve", 1, 2))).status,
        ).toBe(404);
        const results = await Promise.all([
            staff.request(decision, command("approve")),
            staff.request(decision, {
                ...command("reject"),
                author_message: feedback,
            }),
        ]);
        expect(results.map((r) => r.status).sort()).toEqual([303, 409]);
        expect(await rows("staff_story_commands")).toBe(1);
        expect((await story()).version).toBe(2);
    });

    test("editorial subtopic decisions preserve immutable author choice and do not imply advertising consent", async () => {
        const staff = await staffFixture(env);
        await approve(staff);
        const token = async () =>
            (await review(staff))
                .querySelector('input[name="previous"]')!
                .getAttribute("value")!;
        const previous = await token();
        const subpath = item + "/subtopic";
        const data = { revision_id: "1", selection: "none", previous };
        expect(
            (await staff.request(subpath, { ...data, selection: "mother" }))
                .status,
        ).toBe(422);
        expect((await staff.request(subpath, data)).status).toBe(303);
        expect((await story()).subtopic).toBe(null);
        expect(
            (await staff.request(subpath, { ...data, selection: "divorce" }))
                .status,
        ).toBe(409);
        expect(
            (
                await staff.request(subpath, {
                    ...data,
                    selection: "divorce",
                    previous: await token(),
                })
            ).status,
        ).toBe(303);
        expect((await story()).subtopic).toBe("divorce");
        expect(
            (
                await staff.request(subpath, {
                    ...data,
                    selection: "auto",
                    previous: await token(),
                })
            ).status,
        ).toBe(303);
        const updated = await story();
        expect([
            updated.subtopic,
            updated.version,
            updated.ad_decision,
        ]).toEqual(["jealousy", 2, "pending"]);
        expect(
            await env.db
                .prepare(
                    "SELECT subtopic_key FROM write_revisions WHERE story=1",
                )
                .first("subtopic_key"),
        ).toBe(null);
        expect((await staff.request(subpath, data)).status).toBe(409);
    });

    test("ad approval is independent, scoped to visible content and invalidated by a new edition", async () => {
        const staff = await staffFixture(env);
        const ads = item + "/ads";
        const data = {
            expected_visibility_version: "1",
            expected_decision: "pending",
            eligible: "1",
        };
        expect((await staff.request(ads, data)).status).toBe(404);
        await approve(staff);
        await env.db.prepare("UPDATE stories SET reviews_open=1").run();
        data.expected_visibility_version = String(
            (await story()).visibility_version,
        );
        expect((await staff.request(ads, data)).status).toBe(409);
        await env.db
            .prepare("UPDATE stories SET reviews_open=0,locale='az'")
            .run();
        data.expected_visibility_version = String(
            (await story()).visibility_version,
        );
        expect((await staff.request(ads, data)).status).toBe(409);
        await env.db.prepare("UPDATE stories SET locale='en'").run();
        expect((await staff.request(ads, data)).status).toBe(409);
        data.expected_visibility_version = String(
            (await story()).visibility_version,
        );
        expect((await staff.request(ads, data)).status).toBe(303);
        expect((await story()).ad_decision).toBe("approved");
        expect(
            (await staff.request(ads, { ...data, eligible: "0" })).status,
        ).toBe(409);
        await issue(2, "Further synthetic revision");
        expect(
            (await staff.request(decision, command("approve", 2, 2))).status,
        ).toBe(303);
        const updated = await story();
        expect([updated.body, updated.ad_decision, updated.version]).toEqual([
            "Further synthetic revision",
            "pending",
            3,
        ]);
        expect(await rows("effects")).toBe(2);
        expect((await staff.request(ads, data)).status).toBe(409);
        expect(
            (
                await staff.request(ads, {
                    ...data,
                    expected_visibility_version: String(
                        updated.visibility_version,
                    ),
                    eligible: "0",
                })
            ).status,
        ).toBe(303);
        expect((await story()).ad_decision).toBe("rejected");
        expect((await userView()).status).toBe(200);
    });

    test("hide cancels open edits, restore requires explicit review, and neither action undoes withdrawal", async () => {
        const staff = await staffFixture(env);
        await approve(staff);
        await issue(2, "Never visible pending text");
        expect((await staff.request(decision, command("hide", 2))).status).toBe(
            303,
        );
        expect((await userView()).status).toBe(404);
        expect(
            await env.db
                .prepare("SELECT status FROM write_revisions WHERE revision=2")
                .first("status"),
        ).toBe("cancelled");
        expect(
            (await staff.request(decision, command("restore", 3))).status,
        ).toBe(422);
        expect(
            (
                await staff.request(decision, {
                    ...command("restore", 3),
                    restore_reviewed: "1",
                })
            ).status,
        ).toBe(303);
        expect((await userView()).status).toBe(200);
        await env.db
            .prepare(
                "INSERT INTO owner_actions(command,story,action,expected,occurred_at) VALUES(?,1,'withdraw',4,?)",
            )
            .bind(key(), now)
            .run();
        expect((await staff.request(decision, command("hide", 5))).status).toBe(
            303,
        );
        expect(
            (
                await staff.request(decision, {
                    ...command("restore", 6),
                    restore_reviewed: "1",
                })
            ).status,
        ).toBe(303);
        expect((await story()).status).toBe("withdrawn");
        expect((await userView()).status).toBe(404);
        expect(await rows("moderation_decisions")).toBe(4);
    });

    test("terminal erasure needs a fresh confirmed administrator and clears ownership, published and private text once", async () => {
        const staff = await staffFixture(env);
        await approve(staff);
        await env.db
            .prepare("INSERT INTO ownership(story,recovery_hash) VALUES(1,?)")
            .bind(hash(key()))
            .run();
        await env.db
            .prepare(
                "INSERT INTO reader_uniques(story,reader_hash,last_seen_at) VALUES(1,?,?)",
            )
            .bind(hash(key()), now)
            .run();
        const remove = command("terminal_delete", 2);
        expect((await staff.request(decision, remove)).status).toBe(422);
        const confirmed = { ...remove, confirm_terminal_delete: "1" };
        await env.db
            .prepare("UPDATE staff_sessions SET mfa_at=unixepoch()-600")
            .run();
        expect(
            (await staff.request(decision, confirmed)).headers.get("location"),
        ).toBe("/az/moderation/mfa/challenge");
        expect((await story()).status).toBe("public");
        await staff.request("/az/moderation/mfa/verify", {
            code: staff.recovery[0]!,
        });
        expect((await staff.request(decision, confirmed)).status).toBe(303);
        expect((await staff.request(decision, confirmed)).status).toBe(303);
        const row = await story();
        expect([
            row.status,
            row.title,
            row.body,
            row.folded_body,
            row.author_alias,
            row.unique_read_count,
        ]).toEqual(["deleted", "", "", "", null, 0]);
        for (const table of ["ownership", "reader_uniques", "write_revisions"])
            expect(await rows(table)).toBe(0);
        expect(await rows("staff_story_commands")).toBe(2);
        expect(await rows("effects")).toBe(2);
        expect((await staff.request(item)).status).toBe(404);
        expect((await userView()).status).toBe(410);
        expect(
            (
                await staff.request(decision, {
                    ...command("restore", 3),
                    restore_reviewed: "1",
                })
            ).status,
        ).toBe(404);
    });
});
