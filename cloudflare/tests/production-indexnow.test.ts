import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import catalog from "../.generated/catalog.json";
import production from "../src/production";
import { productionOrigin } from "../src/workspace-runtime";
import { hash, insert, lab, values } from "./lab";

type Env = Parameters<typeof production.scheduled>[1];
const host = new URL(productionOrigin).hostname;
const key = randomBytes(32).toString("hex");
const seal = randomBytes(32).toString("hex");
const secret = () => "base64:" + randomBytes(32).toString("base64");
const start = Date.UTC(2026, 11, 17, 2, 9);
let site: Awaited<ReturnType<typeof lab>>;
let env: Env;
let answer: (req: Request) => Promise<Response>;
let calls: Request[];

beforeEach(async () => {
    site = await lab();
    const db = site.db;
    await db
        .prepare(readFileSync("scripts/workspace-identity.sql", "utf8"))
        .run();
    await db
        .prepare("INSERT INTO workspace_identity VALUES(?,?,1)")
        .bind(host, seal)
        .run();
    env = {
        PRODUCTION_MODE: "public-v1",
        PRODUCTION_HOST: host,
        DB: db,
        ASSETS: {} as Fetcher,
        DATABASE_SEAL: seal,
        APP_KEY: secret(),
        MFA_KEY: secret(),
        OPERATOR_EMAIL: "operator@example.invalid",
        INDEXNOW_KEY: key,
        INDEXNOW_ENABLED: "1",
    };
    answer = async () => new Response(null, { status: 202 });
    calls = [];
    // No request is permitted off the machine, even for the successful cases.
    vi.stubGlobal("fetch", async (input: RequestInfo, init: RequestInit) => {
        const request = new Request(input, init);
        calls.push(request);
        return answer(request);
    });
});
afterEach(async () => {
    vi.unstubAllGlobals();
    await site?.mf.dispose();
});

const run = async (minutes: number, settings: Partial<Env> = {}) => {
    await production.scheduled(
        {
            scheduledTime: start + minutes * 60000,
            cron: "* * * * *",
        } as ScheduledController,
        { ...env, ...settings },
    );
};
const sql = (statement: string, ...args: (string | number)[]) =>
    site.db
        .prepare(statement)
        .bind(...args)
        .run();
const count = (from: string) =>
    site.db.prepare("SELECT COUNT(*) n FROM " + from).first<number>("n");
async function publish(locale = "az") {
    const id = randomUUID();
    await sql(
        insert,
        ...values({
            public_id: id,
            locale,
            status: "unpublished",
            category_key: "family",
            subtopic: "mother",
            title: "Synthetic private title",
            body: "Synthetic private body",
            published_at: "2026-12-10 00:00:00",
        }),
    );
    await sql(
        "UPDATE stories SET status='public',approved=1,ever_public=1,version=version+1 WHERE public_id=?",
        id,
    );
    return id;
}
test("explicit production consent, canonical host seal, valid key and writable mode are each required", async () => {
    await publish();
    await run(0, { INDEXNOW_ENABLED: undefined });
    await run(1, { INDEXNOW_ENABLED: "0" });
    await run(2, { INDEXNOW_KEY: "bad" });
    await run(3, { INDEXNOW_KEY: catalog.discovery.sampleKey });
    await run(4, { PRODUCTION_MODE: "readonly-v1" });
    await expect(
        run(5, { DATABASE_SEAL: randomBytes(32).toString("hex") }),
    ).rejects.toThrow();
    expect(calls).toHaveLength(0);
    expect(
        await count("discovery_outbox WHERE attempts=0 AND state='pending'"),
    ).toBe(1);
});
test("one concurrent claim sends URL-only payloads, preserving previous receipts and excluding ineligible rows", async () => {
    await publish();
    await sql("UPDATE discovery_outbox SET state='delivered' WHERE story=1");
    await sql("UPDATE effects SET delivered=1 WHERE story=1");
    await publish();
    await sql("UPDATE stories SET approved=0 WHERE id=2");
    await publish();
    await sql(
        "UPDATE stories SET published_at='2035-01-01 00:00:00' WHERE id=3",
    );
    await publish();
    await sql("UPDATE stories SET locale='de' WHERE id=4");
    const id = await publish("pt-BR");
    await sql(
        "INSERT INTO effects(kind,event_key,story) SELECT 'update_continuation',public_id||':'||version,id FROM stories WHERE id=5",
    );
    await Promise.all([run(0), run(0)]);
    await run(1);
    expect(calls).toHaveLength(1);
    const req = calls[0]!;
    expect(req.url).toBe("https://api.indexnow.org/indexnow");
    expect(req.method).toBe("POST");
    expect(req.redirect).toBe("manual");
    expect(req.headers.get("Content-Type")).toContain("application/json");
    expect(await req.json()).toEqual({
        host,
        key,
        urlList: [productionOrigin + "/pt-br/confession/" + id],
    });
    expect(
        await count(
            "discovery_outbox WHERE state='delivered' AND story=1 AND attempts=0",
        ),
    ).toBe(1);
    expect(
        await count(
            "discovery_outbox WHERE state='failed' AND response_code IS NULL",
        ),
    ).toBe(1);
    expect(await count("receipt")).toBe(2);
    expect(
        await count(
            "growth_deliveries WHERE site_key='" +
                hash(productionOrigin) +
                "' AND delivered_at IS NOT NULL AND response_code=202",
        ),
    ).toBe(2);
});
test("429 pauses the host, 503 backs off, 200 settles, redirects and bad requests never replay", async () => {
    await publish();
    answer = async () =>
        new Response(null, { status: 429, headers: { "Retry-After": "180" } });
    await run(0);
    await publish();
    await run(2);
    expect(calls).toHaveLength(1);
    answer = async () => new Response(null, { status: 503 });
    await run(3);
    expect(calls).toHaveLength(2);
    expect(await count("discovery_outbox WHERE state='retry'")).toBe(2);
    answer = async () => new Response(null, { status: 200 });
    await run(4);
    expect(await count("receipt")).toBe(1);
    await run(5);
    expect(await count("receipt")).toBe(2);
    await publish();
    answer = async () =>
        new Response(null, {
            status: 302,
            headers: { Location: "https://example.invalid" },
        });
    await run(6);
    await publish();
    answer = async () => new Response(null, { status: 403 });
    await run(7);
    await run(8);
    expect(calls).toHaveLength(6);
    expect(
        await count("discovery_outbox WHERE state='failed' AND attempts=1"),
    ).toBe(2);
});
test("lost leases and withdrawals during I/O cannot be acknowledged by a delayed consumer", async () => {
    const id = await publish();
    answer = async () => {
        await sql(
            "UPDATE discovery_tasks SET batch_key='replacement' WHERE task='indexnow'",
        );
        return new Response(null, { status: 202 });
    };
    await run(0);
    expect(await count("receipt")).toBe(0);
    await run(1);
    expect(calls).toHaveLength(1);
    answer = async () => {
        await sql(
            "UPDATE stories SET status='withdrawn',version=version+1 WHERE id=1",
        );
        return new Response(null, { status: 200 });
    };
    await run(2);
    expect(await count("receipt")).toBe(0);
    expect(await count("discovery_outbox WHERE state='superseded'")).toBe(1);
    answer = async () => new Response(null, { status: 200 });
    await run(3);
    expect(calls).toHaveLength(3);
    expect(await calls[2]!.json()).toEqual({
        host,
        key,
        urlList: [productionOrigin + "/az/confession/" + id],
    });
    expect(
        await count(
            "discovery_outbox WHERE state='delivered' AND event_type='withdraw'",
        ),
    ).toBe(1);
});
test("continuations debounce against recent submissions and connection failures stop at the retry cap", async () => {
    await publish();
    await run(0);
    await sql(
        "UPDATE stories SET version=version+1,visibility_version=visibility_version+1 WHERE id=1",
    );
    await sql(
        "INSERT INTO effects(kind,event_key,story) SELECT 'update_continuation',public_id||':'||version,id FROM stories WHERE id=1",
    );
    await run(4);
    expect(calls).toHaveLength(1);
    answer = async () => {
        throw Error("Fixture timeout");
    };
    for (let i = 0; i <= catalog.discoveryJobs.maxAttempts; i++)
        await run(5 + 24 * 60 * i);
    expect(calls).toHaveLength(1 + catalog.discoveryJobs.maxAttempts);
    expect(
        await count(
            "discovery_outbox WHERE state='failed' AND attempts=" +
                catalog.discoveryJobs.maxAttempts,
        ),
    ).toBe(1);
    expect(await count("receipt")).toBe(1);
});

test("one bounded request per minute leaves excess events for the next tick", async () => {
    const cap = Math.min(catalog.discoveryJobs.batchSize, 500);
    const ids = Array.from({ length: cap + 1 }, () => randomUUID());
    await sql(
        "INSERT INTO stories(public_id,locale,category_key,status,title,body,folded_title,folded_body,content_hash,published_at) SELECT value,'en','family','unpublished','sample','sample','sample','sample',value,'2026-12-12 00:00:00' FROM json_each(?)",
        JSON.stringify(ids),
    );
    await sql(
        "UPDATE stories SET status='public',ever_public=1,approved=1,version=version+1",
    );
    await run(0);
    await run(0);
    expect(calls).toHaveLength(1);
    expect(await count("receipt")).toBe(cap);
    expect(await count("discovery_outbox WHERE state='pending'")).toBe(1);
    await run(1);
    expect(calls).toHaveLength(2);
    expect(await count("receipt")).toBe(cap + 1);
});

test("a 429 without retry-after cools down all pending URLs for at least one hour", async () => {
    await publish();
    answer = async () => new Response(null, { status: 429 });
    await run(0);
    await publish();
    await run(30);
    expect(calls).toHaveLength(1);
    answer = async () => new Response(null, { status: 200 });
    await run(60);
    expect(calls).toHaveLength(2);
    expect(await count("receipt")).toBe(2);
});

test("a missing receipt is repaired on the offset slot while normal publications go out immediately", async () => {
    await publish();
    await sql("DELETE FROM discovery_outbox");
    await publish();
    // 02:09 UTC. The new row is already enqueued by the D1 trigger.
    await run(0);
    expect(await count("receipt")).toBe(1);
    await run(6);
    expect(await count("receipt")).toBe(1);
    await run(7);
    expect(await count("receipt")).toBe(2);
    await run(22);
    expect(calls).toHaveLength(2);
    expect(await count("receipt")).toBe(2);
});
