import { afterEach, expect, test } from "vitest";
import { randomBytes, randomUUID, createHmac } from "node:crypto";
import { parseHTML } from "linkedom";
import catalog from "../.generated/catalog.json";
import { staffFixture, staffPath } from "./staff-fixture";
import { lab, now } from "./lab";
import {
    automationJobs,
    calendar,
    controls,
    plan,
    spending,
    ready,
    reviewScope,
    summary,
    dates,
    type AutomationFixture,
} from "../src/automation-jobs";

let env: Awaited<ReturnType<typeof lab>>;
const route = staffPath + "/automation";
const models = {
    model_profile: Object.keys(catalog.automation.profiles)[0]!,
    story_model: Object.keys(catalog.automation.story_profiles)[0]!,
};
async function setup(on = true) {
    const TEST_KEY = "base64:" + randomBytes(32).toString("base64");
    env = await lab(
        [],
        true,
        TEST_KEY,
        "compare",
        undefined,
        undefined,
        on ? "synthetic" : undefined,
    );
    return {
        DB: env.db as unknown as D1Database,
        TEST_KEY,
        LAB: "synthetic",
        CLOCK: now,
        ...(on
            ? {
                  AUTOMATION_LAB: "synthetic" as const,
                  AUTOMATION_LAB_MONTHLY_CENTS: 100,
                  AUTOMATION_LAB_NOTICE_SINCE: "2026-12-01 00:00:00",
              }
            : {}),
    };
}
afterEach(async () => {
    await env?.mf.dispose();
});
const run = (sql: string) => env.db.prepare(sql).run();
const count = (table: string) =>
    env.db.prepare("SELECT count(*) n FROM " + table).first<number>("n");
async function enable(limit = 1) {
    await env.db
        .prepare(
            "UPDATE automation_controls SET generate=1,review=1,model_profile=?,story_model=?,generation_budget=50,review_budget=15,monthly_budget=100,languages=?,pilot=?",
        )
        .bind(
            models.model_profile,
            models.story_model,
            JSON.stringify(["en"]),
            JSON.stringify(["en|confession"]),
        )
        .run();
    await env.db
        .prepare(
            "INSERT INTO ai_production_rules(kind,locale,category,minimum,maximum,ceiling) VALUES('confession','en','family',?,?,?)",
        )
        .bind(limit, limit, limit)
        .run();
}
const settings = {
    version: "1",
    action: "save",
    ...models,
    generation_budget: "20",
    review_budget: "20",
    monthly_budget: "100",
    "languages[]": "en",
    "purposes[]": "generate",
};
const body =
    "sometimes i walk home the long way just to hear the birds in the garden";
const fixture: AutomationFixture = async (meta) =>
    meta.purpose === "generate"
        ? {
              input: 90,
              output: 90,
              title: "a quieter walk",
              body,
              premise: "garden birds evening walk",
          }
        : { verdict: "safe", reason: "acceptable", input: 20, output: 9 };

test("disabled by default even with restored settings. No jobs, credentials, or external client", async () => {
    const b = await setup(false);
    expect(await controls(b)).toMatchObject({
        generate: 0,
        review: 0,
        approve: 0,
        publish: 0,
        generation_budget: 0,
        review_budget: 0,
        monthly_budget: 0,
    });
    await enable();
    expect(ready(b, await controls(b))).toBe(false);
    let calls = 0;
    expect(
        await automationJobs(b, now, async () => {
            calls++;
            return null;
        }),
    ).toEqual({ ai_review: 0, ai_generation: 0, ai_expiry: 0 });
    expect(calls).toBe(0);
    expect(await count("automation_usage")).toBe(0);
    const admin = await staffFixture(env);
    expect((await admin.request(route + "?section=settings")).status).toBe(200);
    expect((await admin.request(route + "/settings", settings)).status).toBe(
        422,
    );
});

test("localized private staff controls, exact role split, signed plan, stale edits, MFA and emergency stop", async () => {
    const b = await setup(),
        admin = await staffFixture(env),
        mod = await staffFixture(env, { admin: false });
    for (const l of catalog.languages) {
        const r = await admin.request(
            "/" + l.segment + "/moderation/automation?section=settings",
        );
        expect(r.status).toBe(200);
        expect(r.headers.get("cache-control")).toContain("no-store");
        expect(await r.text()).toContain(l.automation.title);
    }
    for (const section of ["plan", "drafts", "review", "settings"]) {
        expect(
            (await admin.request(route + "?section=" + section)).status,
        ).toBe(200);
        expect((await mod.request(route + "?section=" + section)).status).toBe(
            section === "review" ? 200 : 404,
        );
    }
    expect((await mod.request(route + "?language=de")).status).toBe(404);
    expect((await mod.request(route + "/settings", settings)).status).toBe(404);
    const fields = {
        version: "1",
        language: "en",
        topic: "family",
        kind: "confession",
        scope: "pair",
        minimum: "1",
        maximum: "2",
        ceiling: "1",
        action: "preview",
    };
    expect((await mod.request(route + "/rule", fields)).status).toBe(404);
    const page = await admin.request(route + "/rule", fields);
    expect(page.status).toBe(200);
    const signature = parseHTML(await page.text())
        .document.querySelector('[name="signature"]')
        ?.getAttribute("value")!;
    expect(signature).toMatch(/^[a-f0-9]{64}$/);
    const apply = { ...fields, action: "apply", signature };
    expect(
        (await admin.request(route + "/rule", { ...apply, topic: "money" }))
            .status,
    ).toBe(409);
    expect(await count("ai_production_rules")).toBe(0);
    expect((await admin.request(route + "/rule", apply)).status).toBe(303);
    expect((await admin.request(route + "/rule", apply)).status).toBe(409);
    expect(await count("ai_production_rules")).toBe(1);
    expect((await admin.request(route + "/settings", settings)).status).toBe(
        409,
    );
    const next = { ...settings, version: "2" };
    for (const patch of [
        { monthly_budget: "101" },
        { model_profile: "other" },
        { "purposes[]": "publish" },
        { "languages[]": "xx" },
        { "pilot[]": "de|confession" },
    ]) {
        expect(
            (await admin.request(route + "/settings", { ...next, ...patch }))
                .status,
        ).toBe(422);
    }
    expect((await admin.request(route + "/settings", next)).status).toBe(303);
    expect(await controls(b)).toMatchObject({
        version: 3,
        generate: 1,
        languages: ["en"],
    });
    await env.db
        .prepare(
            "UPDATE staff_sessions SET mfa_at=unixepoch()-310 WHERE user_id=?",
        )
        .bind(admin.id)
        .run();
    expect(
        (
            await admin.request(route + "/settings", {
                ...settings,
                version: "3",
            })
        ).headers.get("location"),
    ).toContain("/mfa/challenge");
    expect(
        (
            await admin.request(route + "/settings", {
                action: "stop",
                version: "1",
            })
        ).status,
    ).toBe(303);
    expect(await controls(b)).toMatchObject({ version: 4, generate: 0 });
    expect(
        await count(
            "staff_audit WHERE action IN ('automation_change','automation_stop','production_rule')",
        ),
    ).toBe(3);
});

test("job slots, ciphertext, manual publication, one-use consent and withdrawal", async () => {
    const b = await setup(),
        admin = await staffFixture(env),
        mod = await staffFixture(env, { admin: false });
    await enable();
    const p = await plan(b, now, await controls(b));
    expect(p.rows).toHaveLength(17 * 12 * 2);
    const races = await Promise.all([
        automationJobs(b, now, fixture, "ai_generation"),
        automationJobs(b, now, fixture, "ai_generation"),
    ]);
    expect(races.reduce((s, r) => s + r.ai_generation, 0)).toBe(1);
    expect(await count("automation_ticks")).toBe(1);
    expect(await count("automation_usage")).toBe(1);
    const task = await env.db
        .prepare("SELECT * FROM ai_production_tasks")
        .first<{ status: string; ciphertext: string; id: number }>();
    expect(task?.status).toBe("draft");
    expect(task?.ciphertext).toBeTruthy();
    expect(task).toMatchObject({ similarity: "57ab086173372503" });
    expect(JSON.stringify(task)).not.toContain(body);
    expect(await count("stories")).toBe(0);
    expect(
        await (await admin.request(route + "?section=drafts")).text(),
    ).toContain(body);
    const fields = {
        id: String(task!.id),
        language: "en",
        action: "publish",
        confirm: "1",
        assessment: "natural",
    };
    expect((await mod.request(route + "/drafts", fields)).status).toBe(404);
    expect(
        (await admin.request(route + "/drafts", { ...fields, confirm: "0" }))
            .status,
    ).toBe(422);
    expect((await admin.request(route + "/drafts", fields)).status).toBe(303);
    expect((await admin.request(route + "/drafts", fields)).status).toBe(409);
    expect(
        await count(
            "stories WHERE origin='ai' AND status='public' AND approved=1 AND public_revision=1",
        ),
    ).toBe(1);
    expect(
        await count(
            "ai_production_tasks WHERE status='published' AND ciphertext IS NULL",
        ),
    ).toBe(1);
    expect(
        (
            await admin.request(route + "/drafts", {
                ...fields,
                action: "withdraw",
                assessment: "",
            })
        ).status,
    ).toBe(303);
    expect(await count("stories WHERE status='public'")).toBe(0);
    expect(await count("ai_production_tasks WHERE status='withdrawn'")).toBe(1);
});

async function pending(text: string, submitted = now) {
    const id = await env.db
        .prepare(
            "INSERT INTO stories(public_id,locale,category_key,status,approved,ever_public,title,body,folded_title,folded_body,content_hash,origin) VALUES(?,'en','family','unpublished',0,0,'','','','','','guest') RETURNING id",
        )
        .bind(randomUUID())
        .first<number>("id");
    await env.db
        .prepare(
            "INSERT INTO write_revisions(story,revision,title,body,category_key,reviews_open,submitted_at,age_confirmed_at,submission_key_hash,payload_fingerprint) VALUES(?,1,'synthetic title',?,'family',1,?,?,?,?)",
        )
        .bind(id, text, submitted, submitted, randomUUID(), randomUUID())
        .run();
    return id!;
}
const later = "2026-12-16 12:15:00";
test("local threat, disclosure and age fences, metadata-only shadow, conflict during review", async () => {
    const b = await setup();
    await enable();
    const old = await pending("A much older notebook", "2026-12-16 10:00:00");
    const local = await pending("i heard a threat tomorrow");
    const held = await pending("i lost my notebook last night");
    const stale = await pending("i took a long nap");
    const calls: string[] = [];
    const check: AutomationFixture = async (meta) => {
        calls.push(...Object.keys(meta));
        if (calls.length > 5)
            await env.db
                .prepare("UPDATE stories SET version=version+1 WHERE id=?")
                .bind(stale)
                .run();
        return fixture(meta);
    };
    for (const notice of [undefined, "", "2026-12-18 12:00:00"]) {
        expect(
            (
                await automationJobs(
                    { ...b, AUTOMATION_LAB_NOTICE_SINCE: notice },
                    now,
                    check,
                    "ai_review",
                )
            ).ai_review,
        ).toBe(0);
    }
    expect(calls).toHaveLength(0);
    expect((await automationJobs(b, now, check, "ai_review")).ai_review).toBe(
        3,
    );
    expect(new Set(calls)).toEqual(
        new Set(["id", "locale", "kind", "category", "purpose"]),
    );
    expect(await count("ai_reviews WHERE target=" + old)).toBe(0);
    expect(
        await count(
            "ai_reviews WHERE target=" +
                local +
                " AND state='local' AND verdict='urgent'",
        ),
    ).toBe(1);
    expect(
        await count(
            "ai_reviews WHERE target=" +
                held +
                " AND state='shadow' AND verdict='safe'",
        ),
    ).toBe(1);
    expect(
        await count("ai_reviews WHERE target=" + stale + " AND state='stale'"),
    ).toBe(1);
    expect(await count("stories WHERE approved=1")).toBe(0);
    expect(await count("automation_usage")).toBe(2);
    expect(
        (await automationJobs(b, later, fixture, "ai_review")).ai_review,
    ).toBe(0);
    const mod = await staffFixture(env, { admin: false });
    const html = await (await mod.request(route)).text();
    expect(html).toContain("i heard a threat tomorrow");
    expect(html).not.toContain("i lost my notebook");
    const scope = await reviewScope(await controls(b), "en", "confession");
    expect(await summary(b, now, scope)).toMatchObject({
        qualified: false,
        compared: 0,
    });
    await env.db
        .prepare(
            "UPDATE ai_reviews SET human_decision='reject',wait_seconds=15 WHERE target=?",
        )
        .bind(held)
        .run();
    expect(await summary(b, now, scope)).toMatchObject({
        qualified: false,
        stopped: 1,
        compared: 1,
        disagreements: 1,
        median: 15,
        p95: 15,
    });
});

test("only measured pilot may approve. Human sample check is role scoped, single-use and audited. A hidden result pauses its own scope", async () => {
    const b = await setup();
    await enable();
    await run("UPDATE automation_controls SET approve=1");
    const held = await pending("the lamp in the corridor flickered yesterday");
    const scope = await reviewScope(await controls(b), "en", "confession");
    const draw = (prefix: string, id: number) =>
        (createHmac("sha256", b.TEST_KEY)
            .update(prefix + "|" + id)
            .digest()
            .readUInt32BE() /
            2 ** 32) *
        100;
    let id = catalog.review.min_safe_comparisons + 1;
    while (
        draw("pilot", id) >= catalog.review.pilot_percent ||
        draw("sample", id) >= catalog.review.sample_percent
    )
        id++;
    await env.db
        .prepare(
            "INSERT INTO ai_reviews(id,story,kind,target,version,parent_version,locale,scope,state,verdict,reason,submitted_at,created_at,human_decision,wait_seconds) WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<?) SELECT i+?,?,'confession',i+1000,1,1,'en',?,'shadow','safe','acceptable',?,?,'approve',1 FROM n",
        )
        .bind(
            catalog.review.min_safe_comparisons,
            id - 1 - catalog.review.min_safe_comparisons,
            held,
            scope,
            now,
            now,
        )
        .run();
    expect(await summary(b, now, scope)).toMatchObject({ qualified: true });
    expect((await automationJobs(b, now, fixture, "ai_review")).ai_review).toBe(
        1,
    );
    expect(
        await count(
            "stories WHERE approved=1 AND public_revision=1 AND status='public'",
        ),
    ).toBe(1);
    expect(await count("write_revisions WHERE status='approved'")).toBe(1);
    expect(await count("staff_audit WHERE action='ai_approve'")).toBe(1);
    expect(await count("ai_cases WHERE bucket='sample'")).toBe(1);
    const allowed = await staffFixture(env, { admin: false }),
        other = await staffFixture(env, { admin: false, locales: ["de"] });
    const path = route + "/samples/" + id,
        fields = { kind: "confession", language: "en" };
    const html = await (await allowed.request(route + "?state=sample")).text();
    expect(html).toContain("the lamp in the corridor");
    expect((await other.request(path, fields)).status).toBe(404);
    expect(
        (await allowed.request(path, { ...fields, kind: "comment" })).status,
    ).toBe(404);
    expect((await allowed.request(path, fields)).status).toBe(303);
    expect((await allowed.request(path, fields)).status).toBe(404);
    expect(await count("staff_audit WHERE action='sample_ok'")).toBe(1);
    await env.db
        .prepare(
            "INSERT INTO moderation_decisions(target_type,target_id,story,decision,resulting_lock_version,created_at) VALUES('confession',?,?,'hide',3,?)",
        )
        .bind(held, held, now)
        .run();
    expect(await summary(b, now, scope)).toMatchObject({
        qualified: false,
        approved: 1,
        hidden: 1,
        stopped: 1,
    });
    expect(
        await summary(
            b,
            now,
            await reviewScope(await controls(b), "de", "confession"),
        ),
    ).toMatchObject({ stopped: 0 });
});

test("failed response keeps its full reservation, no room under daily or monthly caps, old tick cannot repeat", async () => {
    const b = await setup();
    await enable(3);
    let calls = 0;
    const fail: AutomationFixture = async () => {
        calls++;
        throw new Error("Synthetic transport failure");
    };
    await automationJobs(b, now, fail, "ai_generation");
    const cost = await spending(b, now, await controls(b));
    expect(calls).toBe(1);
    expect(cost.grouped[0]).toMatchObject({ status: "failed", estimate: null });
    expect(cost.committed).toBe(cost.grouped[0]!.held);
    expect(cost.generation).toBe(cost.committed);
    await env.db
        .prepare("UPDATE automation_controls SET monthly_budget=?")
        .bind(cost.committed)
        .run();
    await run("UPDATE automation_ticks SET status='failed'");
    await automationJobs(b, now, fail, "ai_generation");
    expect(await count("automation_ticks WHERE status='complete'")).toBe(1);
    expect((await spending(b, now, await controls(b))).threshold).toBe(100);
    await run(
        "UPDATE automation_controls SET monthly_budget=100,generation_budget=0",
    );
    await automationJobs(b, later, fail, "ai_generation");
    expect(calls).toBe(1);
    expect(await count("automation_usage")).toBe(1);
    expect(await count("ai_production_tasks WHERE status='draft'")).toBe(0);
    expect(
        (await automationJobs(b, now, fail, "ai_generation")).ai_generation,
    ).toBe(0);
});

test("fresh human submission reduces capacity. Duplicate content, tampering and stop mid-flight fail closed. Encrypted draft expires at Baku rollover even if generation is off", async () => {
    const b = await setup();
    await enable(2);
    const human = await pending("i brought a library book home");
    const find = async () =>
        (await plan(b, now, await controls(b))).rows.find(
            (r) =>
                r.locale === "en" &&
                r.category === "family" &&
                r.kind === "confession",
        );
    expect(await find()).toMatchObject({ pending: 1, target: 2, capacity: 1 });
    await automationJobs(b, now, fixture, "ai_generation");
    expect(await find()).toMatchObject({ remaining: 0 });
    await env.db
        .prepare("UPDATE write_revisions SET status='rejected' WHERE story=?")
        .bind(human)
        .run();
    expect(await find()).toMatchObject({ remaining: 1 });
    await automationJobs(b, later, fixture, "ai_generation");
    expect(await count("ai_production_tasks WHERE status='draft'")).toBe(1);
    expect(await count("ai_production_tasks WHERE status='failed'")).toBe(1);
    const admin = await staffFixture(env);
    await run(
        "UPDATE ai_production_tasks SET ciphertext='bad.tag' WHERE status='draft'",
    );
    expect(
        (
            await admin.request(route + "/drafts", {
                language: "en",
                action: "publish",
                confirm: "1",
                id: "1",
            })
        ).status,
    ).toBe(409);
    const stop: AutomationFixture = async (meta) => {
        await run(
            "UPDATE automation_controls SET generate=0,version=version+1",
        );
        return fixture(meta);
    };
    await automationJobs(b, "2026-12-16 12:30:00", stop, "ai_generation");
    expect(await count("ai_production_tasks WHERE status='skipped'")).toBe(1);
    expect(await count("stories WHERE status='public'")).toBe(0);
    const midnight = "2026-12-16 20:05:00";
    expect(dates(midnight).day).toBe("2026-12-17");
    expect(
        (
            await automationJobs(
                { ...b, AUTOMATION_LAB: undefined },
                midnight,
                undefined,
                "ai_expiry",
            )
        ).ai_expiry,
    ).toBe(1);
    expect(
        await count("ai_production_tasks WHERE ciphertext IS NOT NULL"),
    ).toBe(0);
    expect(
        (await automationJobs(b, midnight, undefined, "ai_expiry")).ai_expiry,
    ).toBe(0);
});

test("every language rotates the complete set of subtopics without double booking, production proceeds only after independent editorial and quality gates", async () => {
    const b = await setup(),
        d = dates(now);
    for (const l of catalog.languages) {
        const cycle = Array.from({ length: 72 }, (_, i) =>
            calendar(l.code, d.date(i)),
        );
        expect(cycle.filter((s) => !s.size)).toHaveLength(12);
        expect(cycle.filter((s) => s.size === 2)).toHaveLength(12);
        const expected = Object.entries(l.categories).flatMap(([key, r]) =>
            Object.keys(r.subtopics).map((s) => key + "|" + s),
        );
        expect(
            new Set(cycle.flatMap((r) => [...r].map(([k, v]) => k + "|" + v))),
        ).toEqual(new Set(expected));
    }
    await enable(2);
    await run("UPDATE automation_controls SET publish=1");
    const called: string[] = [];
    const check: AutomationFixture = async (meta) => {
        called.push(meta.purpose);
        if (meta.purpose === "generate" && called.length > 1)
            return {
                title: "a loose drawer",
                body: "the handle came off while we were setting the kitchen table so we ate outside instead",
                premise: "kitchen drawer handle plate",
                input: 70,
                output: 85,
            };
        return fixture(meta);
    };
    await automationJobs(b, now, check, "ai_generation");
    expect(called).toEqual(["generate"]);
    expect(await count("stories WHERE status='public'")).toBe(0);
    const scope = await env.db
        .prepare("SELECT editor_scope FROM ai_production_tasks LIMIT 1")
        .first<string>("editor_scope");
    for (let i = 1; i <= catalog.production.editor_samples; i++) {
        const date = d.date(-i),
            time = date + " 12:00:00";
        await env.db
            .prepare(
                "INSERT INTO ai_production_tasks(day,batch,slot,kind,locale,category,status,editor_scope,created_at,updated_at,published_at,published_id,assessment) VALUES(?,?,1,'confession','en','family','published',?,?,?,?,?,'natural')",
            )
            .bind(date, randomUUID(), scope, time, time, time, 900 + i)
            .run();
    }
    await automationJobs(b, later, check, "ai_generation");
    expect(called).toEqual(["generate", "generate", "quality"]);
    expect(
        await count(
            "stories WHERE origin='ai' AND status='public' AND ad_decision='rejected'",
        ),
    ).toBe(1);
    expect(await count("automation_usage WHERE status='completed'")).toBe(3);
    expect(
        await count(
            "staff_audit WHERE actor='automation' AND action='ai_publish'",
        ),
    ).toBe(1);
});

test("questions only on eligible generated stories. Parent is rechecked on publish, one public question per story and batch withdrawal", async () => {
    const b = await setup(),
        admin = await staffFixture(env);
    await enable();
    await run("DELETE FROM ai_production_rules");
    await run(
        "INSERT INTO ai_production_rules(kind,locale,category,minimum,maximum,ceiling) VALUES('comment','en','family',1,1,1)",
    );
    const id = await pending("i heard the evening rain");
    await run("UPDATE write_revisions SET status='approved' WHERE story=" + id);
    await env.db
        .prepare(
            "UPDATE stories SET public_revision=1,status='public',version=2,title='rainy day',body='i heard the evening rain',approved=1,ever_public=1,published_at=?,reviews_open=1 WHERE id=?",
        )
        .bind(now, id)
        .run();
    const question: AutomationFixture = async () => ({
        input: 95,
        output: 14,
        body: "was it still raining in the morning?",
    });
    expect(
        (await automationJobs(b, now, question, "ai_generation")).ai_generation,
    ).toBe(0);
    await run("UPDATE stories SET origin='ai' WHERE id=" + id);
    expect(
        (await automationJobs(b, later, question, "ai_generation"))
            .ai_generation,
    ).toBe(1);
    const task = await env.db
        .prepare("SELECT id,batch,parent,status FROM ai_production_tasks")
        .first<{ id: number; batch: string; parent: number; status: string }>();
    expect(task).toMatchObject({ parent: id, status: "draft" });
    const fields = {
        language: "en",
        confirm: "1",
        id: String(task!.id),
        action: "publish",
    };
    await run("UPDATE stories SET reviews_open=0");
    expect((await admin.request(route + "/drafts", fields)).status).toBe(409);
    await run("UPDATE stories SET reviews_open=1");
    expect((await admin.request(route + "/drafts", fields)).status).toBe(303);
    expect(
        await count(
            "reader_comments WHERE status='public' AND approved=1 AND origin='ai'",
        ),
    ).toBe(1);
    expect(
        (
            await admin.request(route + "/drafts", {
                language: "en",
                action: "batch",
                batch: task!.batch,
                confirm: "1",
            })
        ).status,
    ).toBe(303);
    expect(await count("reader_comments WHERE status='public'")).toBe(0);
    expect(
        (
            await automationJobs(
                b,
                "2026-12-17 12:00:00",
                question,
                "ai_generation",
            )
        ).ai_generation,
    ).toBe(0);
});

test("top-level comment review excludes replies, undiscoverable and assigned parents. Recheck after a correction stops the matching story pilot", async () => {
    const b = await setup(),
        admin = await staffFixture(env);
    await enable();
    const story = await pending("i put a flower on the windowsill");
    await automationJobs(b, now, fixture, "ai_review");
    await env.db
        .prepare(
            "INSERT INTO staff_story_commands(command,fingerprint,nonce,actor,story,revision,source_locale,destination_locale,expected,decision,reason,previous_state,result_state,created_at) VALUES(?,?,?,?,?,1,'en','en',1,'approve','test','unpublished','public',?)",
        )
        .bind(randomUUID(), randomUUID(), randomUUID(), admin.id, story, now)
        .run();
    await run(
        "UPDATE write_revisions SET status='cancelled' WHERE story=" + story,
    );
    expect(
        await count(
            "ai_reviews WHERE kind='confession' AND human_decision='request_changes'",
        ),
    ).toBe(1);
    expect(await count("ai_stops")).toBe(1);
    await env.db
        .prepare(
            "INSERT INTO write_revisions(story,revision,title,body,category_key,reviews_open,status,submitted_at,age_confirmed_at,submission_key_hash,payload_fingerprint) VALUES(?,2,'a red flower','i put a flower on the windowsill','everyday',1,'approved',?,?,?,?)",
        )
        .bind(story, now, now, randomUUID(), randomUUID())
        .run();
    await env.db
        .prepare(
            "UPDATE stories SET status='public',approved=1,ever_public=1,title='a red flower',body='i put a flower on the windowsill',category_key='everyday',published_at=?,version=2,reviews_open=1 WHERE id=?",
        )
        .bind(now, story)
        .run();
    const comment = async (parent: number | null) =>
        env.db
            .prepare(
                "INSERT INTO reader_comments(story,public_id,parent,author_alias,origin,status,body,created_at) VALUES(?,?,?,'reader','guest','unpublished','it must look lovely',?) RETURNING id",
            )
            .bind(story, randomUUID(), parent, now)
            .first<number>("id");
    await comment(await comment(null));
    expect(await count("ai_candidates")).toBe(0);
    await env.db
        .prepare(
            "UPDATE stories SET public_revision=2,version=version+1,staff_assignee_id=? WHERE id=?",
        )
        .bind(admin.id, story)
        .run();
    expect(await count("ai_candidates")).toBe(0);
    await run("UPDATE stories SET staff_assignee_id=NULL WHERE id=" + story);
    expect(
        (await automationJobs(b, later, fixture, "ai_review")).ai_review,
    ).toBe(1);
    expect(
        await count("ai_reviews WHERE kind='comment' AND state='shadow'"),
    ).toBe(1);
    expect(await count("reader_comments WHERE approved=1")).toBe(0);
});
