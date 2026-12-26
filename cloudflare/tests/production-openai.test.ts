import { readFileSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import { afterEach, expect, test, vi } from "vitest";
import production from "../src/production";
import { openAIApproval } from "../src/openai-approval";
import { readDraft, type Task } from "../src/automation-jobs";
import {
    authorizeProduction,
    productionOrigin,
} from "../src/workspace-runtime";
import type { Bindings } from "../src/data";
import { lab, now } from "./lab";

let site: Awaited<ReturnType<typeof lab>>;
const secret = () => "base64:" + randomBytes(32).toString("base64");
const fake = "sk-" + "x".repeat(38);
const model = "gpt-5.4-mini-2026-03-17";
const since = "2026-12-15 00:00:00";
const options = {
    mode: "draft-shadow-v1",
    model,
    dailyCents: 50,
    monthlyCents: 100,
    dailyDrafts: 1,
    privacy: "approved-v1",
    noticeSince: since,
    languages: ["en"],
};
const input = (change: Record<string, unknown> = {}) =>
    JSON.stringify({ ...options, ...change });
const time = (minute: number) =>
    Date.parse("2026-12-16T12:00:00Z") + minute * 60000;
const network = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const run = (sql: string, ...args: (string | number | null)[]) =>
    site.db
        .prepare(sql)
        .bind(...args)
        .run();
const count = (table: string) =>
    site.db.prepare("SELECT count(*) n FROM " + table).first<number>("n");
async function setup() {
    site = await lab();
    network.mockReset();
    vi.stubGlobal("fetch", network);
    const seal = randomBytes(32).toString("hex"),
        host = new URL(productionOrigin).hostname;
    await site.db
        .prepare(readFileSync("scripts/workspace-identity.sql", "utf8"))
        .run();
    await run("INSERT INTO workspace_identity VALUES(?,?,1)", host, seal);
    await run(
        "UPDATE automation_controls SET live_enabled=1,generate=1,review=1,languages=?,model_profile=?,generation_budget=30,review_budget=20,monthly_budget=100",
        JSON.stringify(["en"]),
        model,
    );
    await run(
        "INSERT INTO ai_production_rules(kind,locale,category,minimum,maximum,ceiling) VALUES('confession','en','family',1,1,1)",
    );
    return {
        PRODUCTION_MODE: "public-v1" as const,
        PRODUCTION_HOST: host,
        DB: site.db,
        APP_KEY: secret(),
        MFA_KEY: secret(),
        OPERATOR_EMAIL: "test@example.invalid",
        ASSETS: {} as Fetcher,
        DATABASE_SEAL: seal,
        OPENAI_API_KEY: fake,
        APPROVED_OPENAI: input(),
    };
}
type Env = Parameters<typeof production.scheduled>[1];
const tick = (env: Env, minute: number) =>
    production.scheduled(
        { scheduledTime: time(minute) } as ScheduledController,
        env,
    );
function response(value: unknown) {
    return Response.json({
        model,
        status: "completed",
        usage: { input_tokens: 200, output_tokens: 20 },
        output: [
            {
                type: "message",
                role: "assistant",
                status: "completed",
                content: [{ type: "output_text", text: JSON.stringify(value) }],
            },
        ],
    });
}
async function pending(
    body: string,
    consent: string | null = since,
    submitted = now,
) {
    const id = await site.db
        .prepare(
            "INSERT INTO stories(public_id,locale,category_key,status,approved,ever_public,title,body,folded_title,folded_body,content_hash,origin) VALUES(?,'en','family','unpublished',0,0,'','','','','','guest') RETURNING id",
        )
        .bind(randomUUID())
        .first<number>("id");
    await run(
        "INSERT INTO write_revisions(story,revision,title,body,category_key,reviews_open,submitted_at,age_confirmed_at,submission_key_hash,payload_fingerprint,ai_opt_in_since) VALUES(?,1,'a notebook',?,'family',1,?,?,?,?,?)",
        id,
        body,
        submitted,
        submitted,
        randomUUID(),
        randomUUID(),
        consent,
    );
}
afterEach(async () => {
    vi.unstubAllGlobals();
    await site?.mf.dispose();
});

test("only an exact operator grant yields non-secret allowlisted scopes", () => {
    expect(openAIApproval(input(), fake, now)).toEqual({
        model,
        generate: true,
        dailyCents: 50,
        monthlyCents: 100,
        dailyDrafts: 1,
        languages: ["en"],
        noticeSince: since,
    });
    for (const changes of [
        { mode: "auto" },
        { review: true },
        { languages: ["en", "en"] },
        { languages: ["az", "unknown"] },
        { model: "arbitrary" },
        { dailyCents: 0 },
        { monthlyCents: "100" },
        { dailyDrafts: 1.2 },
        { privacy: undefined },
        { noticeSince: "2026-02-31 00:00:00" },
    ])
        expect(openAIApproval(input(changes), fake, now)).toBeUndefined();
    expect(openAIApproval(input(), undefined, now)).toBeUndefined();
    expect(
        openAIApproval(
            input({ privacy: undefined, noticeSince: undefined }),
            fake,
            now,
        )?.noticeSince,
    ).toBeUndefined();
    expect(
        openAIApproval(input({ noticeSince: "2027-01-01 00:00:00" }), fake, now)
            ?.noticeSince,
    ).toBeUndefined();
});
test("readonly, missing credentials, legacy settings, unapproved language and automatic controls fail closed", async () => {
    const env = await setup();
    await pending("i keep my notes in a box");
    for (const overrides of [
        { PRODUCTION_MODE: "readonly-v1" as const },
        { OPENAI_API_KEY: undefined },
        { APPROVED_OPENAI: undefined },
        { APPROVED_OPENAI: input({ languages: ["az"] }) },
        { APPROVED_OPENAI: input({ monthlyCents: 80 }) },
        { APPROVED_OPENAI: input({ dailyCents: 25 }) },
    ]) {
        await tick({ ...env, ...overrides }, 1);
    }
    await run("UPDATE automation_controls SET live_enabled=0");
    await tick(env, 3);
    await run(
        "UPDATE automation_controls SET live_enabled=1,publish=1,approve=1",
    );
    await tick(env, 4);
    expect(network).not.toHaveBeenCalled();
    expect(await count("automation_usage")).toBe(0);
    expect(await count("ai_reviews")).toBe(0);
});
test("sealed schedule processes only a fresh opted-in guest once and never approves it", async () => {
    const env = await setup();
    await pending("an old permission", "2026-12-14 00:00:00");
    await pending("no external reviewer", null);
    await pending("submitted too long ago", since, "2026-12-16 10:30:00");
    await pending("i keep my notes in a box");
    network.mockResolvedValueOnce(
        response({ verdict: "safe", reason: "acceptable" }),
    );
    await Promise.all([tick(env, 1), tick(env, 1)]);
    await tick(env, 3);
    expect(network).toHaveBeenCalledTimes(1);
    const req = JSON.parse(String(network.mock.calls[0]![1].body));
    expect(JSON.parse(req.input)).toEqual({
        kind: "confession",
        locale: "en",
        title: "a notebook",
        body: "i keep my notes in a box",
    });
    expect(
        await count("ai_reviews WHERE state='shadow' AND verdict='safe'"),
    ).toBe(1);
    expect(await count("automation_usage WHERE status='completed'")).toBe(1);
    expect(await count("stories WHERE approved=1")).toBe(0);
});
test("guest comment only, no parent in the prompt, local risk stays with staff", async () => {
    const env = await setup();
    await pending("i heard a threat tomorrow");
    await run(
        "INSERT INTO stories(public_id,locale,category_key,status,approved,ever_public,title,body,folded_title,folded_body,content_hash,origin,public_revision,published_at,reviews_open) VALUES(?,'en','family','public',1,1,'private parent','the table','a','b',?,'staff',1,?,1)",
        randomUUID(),
        randomUUID(),
        now,
    );
    await run(
        "INSERT INTO reader_comments(story,public_id,author_alias,status,approved,body,origin,created_at,ai_opt_in_since) VALUES(2,?,'example','unpublished',0,'i have the same habit','guest',?,?)",
        randomUUID(),
        now,
        since,
    );
    network.mockResolvedValueOnce(
        response({ verdict: "review", reason: "other" }),
    );
    await tick(env, 1);
    await tick(env, 3);
    expect(network).toHaveBeenCalledTimes(1);
    expect(
        JSON.parse(JSON.parse(String(network.mock.calls[0]![1].body)).input),
    ).toEqual({
        kind: "comment",
        locale: "en",
        title: "",
        body: "i have the same habit",
    });
    expect(await count("ai_reviews WHERE state='local'")).toBe(1);
    expect(
        await count("ai_reviews WHERE state='shadow' AND kind='comment'"),
    ).toBe(1);
});
test("emergency stop while in flight retains the cost and prevents a decision", async () => {
    const env = await setup();
    await pending("i misplaced my notes");
    network.mockImplementationOnce(async () => {
        await run(
            "UPDATE automation_controls SET version=version+1,review=0,generate=0,live_enabled=0",
        );
        return response({ verdict: "safe", reason: "acceptable" });
    });
    await tick(env, 1);
    await tick(env, 3);
    expect(network).toHaveBeenCalledTimes(1);
    expect(
        await count(
            "automation_usage WHERE status='failed' AND committed>=reserved_cents*1000000",
        ),
    ).toBe(1);
    expect(await count("ai_reviews WHERE state='failed'")).toBe(1);
});
test("draft only without privacy approval, encrypted at rest, never public", async () => {
    const env = await setup();
    env.APPROVED_OPENAI = input({ privacy: undefined, noticeSince: undefined });
    await run("UPDATE automation_controls SET review=0");
    network.mockImplementationOnce(async (_, init) => {
        const task = JSON.parse(JSON.parse(String(init.body)).input);
        const body =
            "i had been saving the blue notebook " +
            "for the next train ride home ".repeat(
                Math.ceil(task.min_chars / 29),
            );
        return response({
            title: "the blue notebook",
            body,
            premise: "garden evening walking notebook",
        });
    });
    await tick(env, 15);
    await tick(env, 30);
    expect(network).toHaveBeenCalledTimes(1);
    const draft = await site.db
        .prepare("SELECT * FROM ai_production_tasks")
        .first<Task>();
    expect(draft?.status).toBe("draft");
    expect(draft?.ciphertext).not.toContain("notebook");
    expect(await count("stories")).toBe(0);
    const runtime: Bindings = {
        DB: site.db,
        PRODUCTION: true,
        CLOCK: now,
        TEST_KEY: env.APP_KEY,
        SERVICES: {
            ai: openAIApproval(env.APPROVED_OPENAI, fake, now),
            gsc: false,
            indexnow: false,
            local: false,
            ads: false,
        },
    };
    authorizeProduction(runtime, productionOrigin);
    expect((await readDraft(runtime, draft!, now))?.title).toBe(
        "the blue notebook",
    );
    // 20:05 UTC is 00:05 the next day in Baku.
    await tick(
        { ...env, OPENAI_API_KEY: undefined, APPROVED_OPENAI: undefined },
        485,
    );
    expect(
        await count(
            "ai_production_tasks WHERE status='expired' AND ciphertext IS NULL",
        ),
    ).toBe(1);
    expect(network).toHaveBeenCalledTimes(1);
});
test("shared daily cap survives reallocation and a 429 consumes the reservation once", async () => {
    const env = await setup();
    await pending("i keep my notes in a box");
    await run(
        "INSERT INTO automation_usage(request_key,day,purpose,kind,locale,model,status,reserved_cents,created_at) VALUES('generate:0','2026-12-16','generate','confession','en',?,'failed',50,?)",
        model,
        now,
    );
    await tick(env, 1);
    expect(network).not.toHaveBeenCalled();
    await run("DELETE FROM automation_usage");
    await pending("i found my notes today");
    network.mockResolvedValueOnce(new Response(null, { status: 429 }));
    await tick(env, 3);
    await tick(env, 4);
    expect(network).toHaveBeenCalledTimes(1);
    expect(
        await count("automation_usage WHERE status='failed' AND committed>0"),
    ).toBe(1);
});

test("a changed supply version between planning and charging prevents paid work", async () => {
    const env = await setup();
    await run(
        "CREATE TRIGGER additional_supply AFTER INSERT ON ai_production_tasks BEGIN UPDATE automation_controls SET supply_version=supply_version+1 WHERE id=1; END;",
    );
    await tick(env, 15);
    expect(await count("ai_production_tasks WHERE status='failed'")).toBe(1);
    expect(await count("automation_usage")).toBe(0);
    expect(network).not.toHaveBeenCalled();
});
