import { randomBytes, randomUUID } from "node:crypto";
import { parseHTML } from "linkedom";
import { expect, test } from "vitest";
import catalog from "../.generated/catalog.json";
import { hash, lab, now, origin } from "./lab";
import {
    staffBrowser,
    staffFixture,
    staffPath,
    type StaffJar,
} from "./staff-fixture";

type Environment = Awaited<ReturnType<typeof lab>>;
const rounds = 10,
    parallel = 20;
const command = () => randomBytes(catalog.reader.keyLength / 2).toString("hex");

// Only synthetic local dispatch. Model the ingress address of each group with
// TEST-NET-1. No middleware, cooldown, database hook or session check is disabled.
// Snapshot the authenticated jar without applying competing Set-Cookie responses.
async function submit(
    env: Environment,
    path: string,
    browser: StaffJar,
    fields: Record<string, string>,
    group: number,
) {
    const csrf = browser["__Host-lavbe-csrf"];
    if (!csrf) throw new Error("Expected a CSRF cookie from the real form");
    const response = await env.mf.dispatchFetch(origin + path, {
        method: "POST",
        redirect: "manual",
        headers: {
            Origin: origin,
            Cookie: Object.entries(browser)
                .map(([k, v]) => k + "=" + v)
                .join("; "),
            "Content-Type": "application/x-www-form-urlencoded",
            "CF-Connecting-IP": "192.0.2." + group,
        },
        body: new URLSearchParams({ ...fields, _token: csrf }).toString(),
    });
    await response.arrayBuffer();
    return response.status;
}

test("10 × 20 authenticated approval POSTs commit one version, audit and discovery event per story", async () => {
    const env = await lab();
    const { db, mf } = env;
    try {
        const moderator = () =>
            staffFixture(env, { admin: false, locales: ["en"] });
        const actors = [await moderator(), await moderator()];
        for (let round = 1; round <= rounds; round++) {
            const uuid = randomUUID();
            const article = origin + "/en/confession/" + uuid;
            const endpoint = staffPath + "/confessions/" + round + "/decision";
            const body =
                "Synthetic pending edition for concurrency round " +
                round +
                ".";
            await db.batch([
                db
                    .prepare(
                        "INSERT INTO stories(id,public_id,author_alias,locale,category_key,status,title,body,folded_title,folded_body,content_hash,reviews_open) VALUES(?,?,?,'en','relationships','unpublished','','','','','',0)",
                    )
                    .bind(
                        round,
                        uuid,
                        "Lavbe #" +
                            round.toString(16).padStart(8, "0").toUpperCase(),
                    ),
                db
                    .prepare(
                        "INSERT INTO write_revisions(story,revision,title,body,category_key,reviews_open,submitted_at,age_confirmed_at,submission_key_hash,payload_fingerprint) VALUES(?,1,?,?,'relationships',0,?,?,?,?)",
                    )
                    .bind(
                        round,
                        "Concurrency " + round,
                        body,
                        now,
                        now,
                        hash(command()),
                        hash(command()),
                    ),
            ]);
            const before = await mf.dispatchFetch(article);
            expect(before.status).toBe(404);
            expect((await before.text()).includes(body)).toBe(false);
            // Two independent moderators approve the same pending version.
            // Each browser submits the same command ten times concurrently.
            const approvals = actors.map(() => ({
                decision: "approve",
                reason_code: "acceptable",
                revision_id: "1",
                expected_lock_version: "1",
                idempotency_key: command(),
            }));
            const statuses = await Promise.all(
                Array.from({ length: parallel }, (_, i) => {
                    const j = i % actors.length;
                    return submit(
                        env,
                        endpoint,
                        actors[j]!.jar,
                        approvals[j]!,
                        (round - 1) * actors.length + j + 1,
                    );
                }),
            );
            const winning = statuses.indexOf(303);
            expect(winning).toBeGreaterThanOrEqual(0);
            const actor = actors[winning % actors.length]!;
            expect(statuses).toEqual(
                statuses.map((_, i) =>
                    actors[i % actors.length] === actor ? 303 : 409,
                ),
            );
            const state = await db
                .prepare(
                    "SELECT status,approved,version,public_revision," +
                        "(SELECT count(*) FROM write_revisions r WHERE r.story=s.id AND r.status='approved' AND r.revision=s.public_revision) revisions," +
                        "(SELECT count(*) FROM staff_story_commands c WHERE c.story=s.id AND c.decision='approve' AND c.actor=?) commands," +
                        "(SELECT count(*) FROM staff_audit a WHERE a.target=CAST(s.id AS TEXT) AND a.action='approve') audits," +
                        "(SELECT count(*) FROM effects e WHERE e.story=s.id AND e.kind='public') events," +
                        "(SELECT count(*) FROM discovery_outbox o WHERE o.story=s.id AND o.event_type='publish' AND o.lock_version=s.version AND o.public_revision_id=s.public_revision) publications " +
                        "FROM stories s WHERE s.id=?",
                )
                .bind(actor.id, round)
                .first();
            expect(state).toEqual({
                status: "public",
                approved: 1,
                version: 2,
                public_revision: 1,
                revisions: 1,
                commands: 1,
                audits: 1,
                events: 1,
                publications: 1,
            });
            const after = await mf.dispatchFetch(article);
            expect(after.status).toBe(200);
            expect((await after.text()).includes(body)).toBe(true);
        }
        expect(
            await db
                .prepare("SELECT count(*) n FROM staff_story_commands")
                .first("n"),
        ).toBe(rounds);
    } finally {
        await mf.dispose();
    }
});

test("10 × 20 reader reaction POSTs preserve the exact counter through duplicate adds and removals", async () => {
    const uuid = randomUUID(),
        comment = randomUUID();
    const env = await lab([
        {
            public_id: uuid,
            locale: "en",
            category_key: "family",
            subtopic: "mother",
            title: "Synthetic reader reactions",
            body: "Synthetic published story.",
            status: "public",
            published_at: now,
        },
    ]);
    const { db, mf } = env;
    try {
        await db
            .prepare(
                "INSERT INTO reader_comments(story,public_id,author_alias,status,approved,body,published_at) VALUES(1,?,'Participant','public',1,'Synthetic comment',?)",
            )
            .bind(comment, now)
            .run();
        const article = "/en/confession/" + uuid;
        const endpoint = article + "/comments/" + comment + "/reaction";
        // Get real reader and CSRF cookies through the public page. Every
        // participant sends two copies. Later rounds reuse all ten identities.
        const readers = Array.from({ length: parallel / 2 }, () =>
            staffBrowser(env),
        );
        for (const reader of readers) {
            const first = await reader.request(article);
            expect(first.status).toBe(200);
            expect((await first.text()).includes(endpoint)).toBe(true);
        }
        for (let round = 1; round <= rounds; round++) {
            const active = round % 2;
            const requests = readers.map(() => ({
                action: active ? "react" : "unreact",
                idempotency_key: command(),
            }));
            const statuses = await Promise.all(
                Array.from({ length: parallel }, (_, i) => {
                    const j = i % readers.length;
                    return submit(
                        env,
                        endpoint,
                        readers[j]!.jar,
                        requests[j]!,
                        j + 1,
                    );
                }),
            );
            expect(statuses).toEqual(Array(parallel).fill(302));
            const state = await db
                .prepare(
                    "SELECT reaction_count," +
                        "(SELECT count(*) FROM reader_comment_reactions r WHERE r.comment=m.id) participants," +
                        "(SELECT sum(active) FROM reader_comment_reactions r WHERE r.comment=m.id) active," +
                        "(SELECT count(*) FROM reader_reaction_log x WHERE x.comment=m.id) commands " +
                        "FROM reader_comments m WHERE m.public_id=?",
                )
                .bind(comment)
                .first();
            const count = active * readers.length;
            expect(state).toEqual({
                reaction_count: count,
                participants: readers.length,
                active: count,
                commands: round * readers.length,
            });
            const page = await readers[0]!.request(article);
            expect(page.status).toBe(200);
            const document = parseHTML(await page.text()).document;
            const card = document.querySelector("#comment-" + comment);
            expect(
                card
                    ?.querySelector(".comment-reaction-count")
                    ?.textContent?.trim(),
            ).toBe(String(count));
            expect(
                card
                    ?.querySelector(".comment-reaction")
                    ?.getAttribute("aria-pressed"),
            ).toBe(active ? "true" : "false");
        }
    } finally {
        await mf.dispose();
    }
});
