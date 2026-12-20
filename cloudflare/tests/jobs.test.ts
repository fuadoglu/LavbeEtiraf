import { afterEach, expect, test } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import catalog from "../.generated/catalog.json";
import {
    controls,
    reserveAutomationUsage,
    spending,
    type AutomationFixture,
} from "../src/automation-jobs";
import type { Bindings } from "../src/data";
import { scheduled, deliver } from "../src/scheduler";
import { freshToken } from "../src/session";
import { epoch, sqlTime } from "../src/staff-calendar";
import { lab, now } from "./lab";
import { staffFixture, staffPath } from "./staff-fixture";

const rounds = 10,
    parallel = 20;
let site: Awaited<ReturnType<typeof lab>>;
async function setup(): Promise<Bindings> {
    const TEST_KEY = "base64:" + randomBytes(32).toString("base64");
    site = await lab([], true, TEST_KEY);
    return { DB: site.db, TEST_KEY, LAB: "synthetic", CLOCK: now };
}
afterEach(async () => site?.mf.dispose());

test("automation reservation races: 10 rounds of 20 independent requests respect daily and shared monthly caps", async () => {
    const daily = 5,
        monthly = 47;
    const env: Bindings = {
        ...(await setup()),
        AUTOMATION_LAB: "synthetic",
        AUTOMATION_LAB_MONTHLY_CENTS: monthly,
        AUTOMATION_LAB_NOTICE_SINCE: "2026-12-01 00:00:00",
    };
    const db = env.DB;
    // Choose a profile whose synthetic 128-byte review reserves exactly one cent.
    const model = Object.entries(catalog.automation.profiles).find(
        ([, p]) =>
            (128 + 1024) * p.input +
                catalog.automation.max_output_tokens.review * p.output <=
            1_000_000,
    )?.[0];
    expect(model).toBeTruthy();
    await db
        .prepare(
            "UPDATE automation_controls SET review=1,model_profile=?,review_budget=?,monthly_budget=100,languages=?",
        )
        .bind(model!, daily, JSON.stringify(["en"]))
        .run();
    const config = await controls(env);
    const calls: number[] = [];
    // An ambiguous transport failure retains the full hold. Fast settlement
    // must not let later requests spend it again during this race.
    const transport: AutomationFixture = async ({ id }) => {
        calls.push(id);
        return null;
    };
    for (let round = 0; round < rounds; round++) {
        const time = sqlTime(epoch(now) + round * 86_400_000);
        const [, , claims] = await db.batch<{ id: number }>([
            db
                .prepare(
                    "INSERT INTO stories(public_id,locale,category_key,status,title,body,folded_title,folded_body,content_hash,origin) SELECT value,'en','family','unpublished','','','','',value,'guest' FROM json_each(?)",
                )
                .bind(
                    JSON.stringify(
                        Array.from({ length: parallel }, () => randomUUID()),
                    ),
                ),
            db
                .prepare(
                    "INSERT INTO write_revisions(story,revision,title,body,category_key,reviews_open,submitted_at,age_confirmed_at,submission_key_hash,payload_fingerprint) SELECT s.id,1,'Synthetic','Synthetic review fixture','family',1,?,?,s.public_id,s.public_id FROM stories s WHERE NOT EXISTS(SELECT 1 FROM write_revisions r WHERE r.story=s.id)",
                )
                .bind(time, time),
            db
                .prepare(
                    "INSERT INTO ai_reviews(story,kind,target,version,parent_version,locale,scope,state,submitted_at,created_at) SELECT story,kind,target,version,parent_version,locale,'synthetic','working',submitted_at,? FROM ai_candidates WHERE submitted_at=? RETURNING id",
                )
                .bind(time, time),
        ]);
        expect(claims!.results).toHaveLength(parallel);
        const reserve = (id: number) =>
            reserveAutomationUsage(
                env,
                time,
                config,
                {
                    id,
                    purpose: "review",
                    kind: "confession",
                    category: "family",
                    locale: "en",
                },
                128,
                transport,
            );
        // Go below the tick lock: 20 different, claimed review IDs, using the
        // same conditional D1 reservation and settlement as the job runner.
        await Promise.all(claims!.results.map(({ id }) => reserve(id)));
        const expected = Math.min(monthly, (round + 1) * daily);
        expect(calls).toHaveLength(expected);
        expect(new Set(calls).size).toBe(expected);
        const cost = await spending(env, time, config);
        expect(cost).toMatchObject({
            cap: monthly,
            review: expected - round * daily,
            committed: expected,
            generation: 0,
        });
        expect(cost.grouped).toEqual([
            expect.objectContaining({
                purpose: "review",
                status: "failed",
                calls: expected,
                held: expected,
                committed: expected * 1_000_000,
            }),
        ]);
        await db
            .prepare(
                "UPDATE ai_reviews SET state='failed' WHERE state='working'",
            )
            .run();
    }
}, 120_000);

test("calendar scheduler races: 10 rounds of 20 simultaneous wake-ups publish and audit each due item once", async () => {
    const env: Bindings = { ...(await setup()), SCHEDULER_OWNER: "worker-lab" };
    const db = env.DB,
        admin = await staffFixture(site);
    const base = epoch(now) + 3_600_000;
    for (let round = 0; round < rounds; round++) {
        const result = await admin.request(staffPath + "/calendar", {
            idempotency_key: freshToken(),
            content_locale: "az",
            title: "Synthetic calendar " + round,
            body: "Scheduled synthetic " + randomUUID(),
            category_key: "family",
            subtopic_key: "mother",
            age_confirmed: "1",
            reviews_open: "1",
            publish_at: sqlTime(base + round * 60_000)
                .slice(0, 16)
                .replace(" ", "T"),
        });
        expect(result.status).toBe(303);
    }
    const total = (table: string) =>
        db.prepare("SELECT count(*) n FROM " + table).first<number>("n");
    expect(await total("staff_calendar WHERE status='scheduled'")).toBe(rounds);
    for (let round = 0; round < rounds; round++) {
        const scheduledTime = base + round * 60_000,
            tick = scheduledTime / 1000;
        const active = { ...env, CLOCK: sqlTime(scheduledTime) };
        await Promise.all(
            Array.from({ length: parallel }, () =>
                scheduled({ cron: "* * * * *", scheduledTime }, active),
            ),
        );
        expect(await deliver(active, { job: "calendar", tick }, tick)).toBe(
            "ignored",
        );
        expect(
            await total(
                "job_queue WHERE job='calendar' AND state='done' AND attempts=1",
            ),
        ).toBe(round + 1);
        expect(await total("staff_calendar WHERE status='scheduled'")).toBe(
            rounds - round - 1,
        );
        expect(
            await total(
                "staff_calendar x JOIN stories s ON s.id=x.story WHERE x.status='published' AND x.payload IS NULL AND s.published_at=x.publish_at AND s.status='public' AND s.approved=1",
            ),
        ).toBe(round + 1);
        expect(await total("stories")).toBe(round + 1);
        expect(
            await total("staff_audit WHERE action='calendar_published'"),
        ).toBe(round + 1);
    }
}, 120_000);
