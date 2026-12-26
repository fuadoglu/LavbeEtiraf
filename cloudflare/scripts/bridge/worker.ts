// One isolated Miniflare runtime per scenario. No external service credentials.
import { createHash, randomBytes } from "node:crypto";
import { fstatSync, readFileSync } from "node:fs";
import { parseHTML } from "linkedom";
import { lab, now } from "../../tests/lab";
import { staffFixture, staffBrowser } from "../../tests/staff-fixture";
import catalog from "../../.generated/catalog.json";

type Runtime = Awaited<ReturnType<typeof lab>>;
type Row = Record<string, string | number | null>;
type Tables = Map<string, Row[]>;
const allowed = {
    stories: 2,
    write_revisions: 3,
    ownership: 2,
    reader_comments: 1,
    effects: 1,
    discovery_outbox: 1,
    staff_story_commands: 2,
    staff_audit: 2,
};
// FTS is derived from public rows. Never transfer local rate buckets, cookies
// or session identifiers. Authentication and enrollment precede the baseline.
const expectedColumns: Record<string, string> = {
    stories:
        "active_supports ad_decision approved author_alias author_display_name body category_key commenters content_hash deleted_at ever_public folded_body folded_title id locale origin original_subtopic public_before_hide public_id public_revision public_updated_at publication_fingerprint publication_key published_at republish_requested_at response_expectation reviews_open staff_actor staff_assignee_id status subtopic subtopic_override subtopic_version title unique_read_count version visibility_version",
    write_revisions:
        "age_confirmed_at ai_opt_in_since author_display_name body category_key moderator_message payload_fingerprint response_expectation reviews_open revision status story submission_key_hash submitted_at subtopic_key title",
    reader_comments:
        "ai_opt_in_since approved approved_body author_alias body created_at credential_version device_hash id legacy_owner origin owner_cookie_hash owner_hash parent public_id published_at reaction_count recovery_hash response response_approved response_snapshot response_version status story submission_key version withdraw_key",
    ownership:
        "credential_version device_hash legacy_owner owner_hash recovery_hash session_hash story",
    staff_audit: "action actor created_at id target",
    discovery_outbox:
        "attempts created_at event_type id kind last_attempt_at locale lock_version next_attempt_at public_revision_id response_code site_key state story visibility_version",
    effects: "delivered event_key kind story",
    staff_story_commands:
        "actor author_message_hash command created_at decision destination_locale expected fingerprint internal_note_hash nonce previous_state reason result_state revision source_locale story",
};
const local = new Set([
    "terms",
    "terms_data",
    "terms_idx",
    "terms_docsize",
    "terms_config",
    "reader_limits",
    "sqlite_sequence",
]);
const stage = { name: "entry" };
function guard(ok: unknown): asserts ok {
    if (!ok) throw Error("Synthetic bridge invariant");
}
const stable = (rows: Row[]) =>
    createHash("sha256")
        .update(JSON.stringify(rows.map((r) => JSON.stringify(r)).sort()))
        .digest("hex");
async function read(env: Runtime): Promise<Tables> {
    const out: Tables = new Map();
    const names = (
        await env.db
            .prepare(
                "SELECT name,sql FROM sqlite_master WHERE type='table' ORDER BY name",
            )
            .all<{ name: string; sql: string }>()
    ).results;
    for (const { name } of names) {
        guard(/^[a-z_][a-z0-9_]*$/.test(name));
        const rows = (
            await env.db
                .prepare('SELECT * FROM "' + name + '" LIMIT 65')
                .all<Row>()
        ).results;
        guard(rows.length <= 64);
        out.set(name, rows);
    }
    return out;
}
// The reverse bridge has no equivalent consent record. Accept only a
// null marker on both tables, including the separate retained-device path.
function supported(table: string, row: Row) {
    return (
        Object.keys(row).sort().join(" ") === expectedColumns[table] &&
        ((table !== "write_revisions" && table !== "reader_comments") ||
            row.ai_opt_in_since === null)
    );
}
function changes(initial: Tables, frozen: Tables) {
    guard(initial.size === frozen.size);
    for (const [name, pre] of initial) {
        const post = frozen.get(name);
        guard(post);
        if (local.has(name) || Object.hasOwn(allowed, name)) continue;
        if (stable(pre) !== stable(post)) {
            stage.name = "unmapped runtime table";
            throw Error("Unmapped delta");
        }
    }
    const delta: Record<string, Row[]> = {};
    for (const [name, count] of Object.entries(allowed)) {
        stage.name = "cardinality " + name;
        const before = initial.get(name)!,
            after = frozen.get(name)!;
        const carry = new Set(before.map((r) => JSON.stringify(r)));
        guard(
            (name === "staff_audit" || !before.length) &&
                before.every((r) =>
                    after.some((a) => JSON.stringify(r) === JSON.stringify(a)),
                ),
        );
        const rows = after.filter((r) => !carry.has(JSON.stringify(r)));
        guard(rows.length === count);
        guard(rows.every((r) => supported(name, r)));
        delta[name] = rows;
    }
    return delta;
}
function blocked(action: () => unknown) {
    let failed = false;
    try {
        action();
    } catch {
        failed = true;
    }
    guard(failed);
}
async function run(key: string, actor: string) {
    const runtime = await lab([], true, key);
    try {
        const { db } = runtime;
        stage.name = "synthetic staff authentication";
        const staff = await staffFixture(runtime, {
            id: actor,
            admin: false,
            locales: ["en"],
        });
        stage.name = "initial snapshot";
        const initial = await read(runtime);
        const one = staffBrowser(runtime),
            two = staffBrowser(runtime),
            other = staffBrowser(runtime);
        const proofs: Record<string, string> = {};
        const keyFor = () =>
            randomBytes(catalog.reader.keyLength / 2).toString("hex");
        function capture(html: string, id: string) {
            const value = parseHTML(html).document.querySelector(
                ".recovery-code code",
            )?.textContent;
            guard(value && /^[\w-]{43}$/.test(value));
            proofs[id] = value;
        }
        async function write(writer: typeof one, ordinal: number) {
            stage.name = "CSRF and guest writer " + ordinal;
            const form = await writer.request("/en/write");
            guard(form.status === 200);
            const doc = parseHTML(await form.text()).document;
            const submission = doc
                .querySelector('[name="idempotency_key"]')
                ?.getAttribute("value");
            guard(submission);
            const req = {
                idempotency_key: submission,
                content_locale: "en",
                reviews_open: "1",
                age_confirmed: "1",
                title: "Synthetic seed " + ordinal,
                body: "Fixture " + ordinal + " · 🪶\nİı e\u0301 漢字 한국어",
                category_key: "family",
                subtopic_key: "mother",
                response_expectation: "advice",
            };
            const sent = await writer.request("/en/write", req);
            guard(sent.status === 201);
            const row = await db
                .prepare(
                    "SELECT id,public_id FROM stories ORDER BY id DESC LIMIT 1",
                )
                .first<{ id: number; public_id: string }>();
            guard(row && row.id === ordinal);
            capture(await sent.text(), row.public_id);
            guard((await writer.request("/en/write", req)).status === 200);
            return row;
        }
        const kept = await write(one, 1),
            pending = await write(two, 2);
        const path = "/en/my/" + kept.public_id;
        const decision = "/en/moderation/confessions/" + kept.id + "/decision";
        stage.name = "reader access control";
        guard((await two.request(path)).status === 404);
        guard((await one.request(path)).status === 200);
        stage.name = "revision requested";
        const result = await staff.request(decision, {
            decision: "request_changes",
            reason_code: "privacy",
            revision_id: "1",
            expected_lock_version: "1",
            author_message: "Synthetic feedback",
            idempotency_key: keyFor(),
        });
        guard(result.status === 303);
        stage.name = "authenticated revision";
        const edit = {
            expected_lock_version: "2",
            title: "Changed synthetic title",
            body: "Revised synthetic 🪶\nİı e\u0301 漢字 한국어",
        };
        guard((await two.request(path + "/revision", edit)).status === 404);
        guard((await one.request(path + "/revision", edit)).status === 302);
        guard((await one.request(path + "/revision", edit)).status === 409);
        stage.name = "staff approval";
        const request = {
            decision: "approve",
            reason_code: "acceptable",
            revision_id: "2",
            expected_lock_version: "3",
            idempotency_key: keyFor(),
        };
        guard((await staff.request(decision, request)).status === 303);
        guard((await staff.request(decision, request)).status === 303);
        const url = "/en/confession/" + kept.public_id;
        stage.name = "public visibility";
        guard(
            (await other.request("/en/confession/" + pending.public_id))
                .status === 404,
        );
        guard((await other.request(url)).status === 200);
        stage.name = "pending guest comment";
        const reply = await one.request(url + "/comments", {
            body: "Synthetic comment \u00e7 \u03b1 한",
            idempotency_key: keyFor(),
        });
        guard(reply.status === 201);
        const cid = await db
            .prepare("SELECT public_id FROM reader_comments")
            .first<string>("public_id");
        guard(cid);
        capture(await reply.text(), cid);
        stage.name = "freeze";
        const started = performance.now();
        guard(
            !(await db.prepare("PRAGMA foreign_key_check").all()).results
                .length,
        );
        const frozen = await read(runtime);
        const delta = changes(initial, frozen);
        for (const name of ["write_revisions", "reader_comments"]) {
            const marked = delta[name]!.map((row, index) =>
                index ? row : { ...row, ai_opt_in_since: now },
            );
            blocked(() => changes(initial, new Map(frozen).set(name, marked)));
        }
        // Exercise unsupported INSERT and UPDATE (not only changes in row counts).
        blocked(() =>
            changes(
                initial,
                new Map(frozen).set("reader_appeals", [{ id: 1 }]),
            ),
        );
        blocked(() =>
            changes(
                initial,
                new Map(frozen).set(
                    "ownership",
                    delta.ownership!.map((r) => ({ ...r, extra: 0 })),
                ),
            ),
        );
        blocked(() =>
            changes(
                initial,
                new Map(frozen).set("staff_users", [{ id: "unexpected" }]),
            ),
        );
        const tampered = new Map(frozen);
        tampered.delete("support");
        blocked(() => changes(initial, tampered));
        stage.name = "frozen snapshot consistency";
        const confirmed = await read(runtime);
        guard(
            stable(
                [...frozen].map(([table, rows]) => ({
                    table,
                    content: stable(rows),
                })),
            ) ===
                stable(
                    [...confirmed].map(([table, rows]) => ({
                        table,
                        content: stable(rows),
                    })),
                ),
        );
        stage.name = "owner proofs";
        for (const row of [
            ...delta.write_revisions!,
            ...delta.reader_comments!,
        ])
            delete row.ai_opt_in_since;
        for (const row of delta.ownership!) {
            requireSessionOnly("story", row);
            delete row.session_hash;
        }
        for (const row of delta.reader_comments!) {
            requireSessionOnly("comment", row);
            delete row.owner_hash;
        }
        return {
            delta,
            proofs,
            now,
            freezeMs: Math.round(performance.now() - started),
        };
    } finally {
        await runtime.mf.dispose();
    }
}
async function main() {
    guard(
        process.env.LAVBE_BRIDGE === "offline" &&
            [0, 1].every(
                (fd) => fstatSync(fd).isFIFO() || fstatSync(fd).isSocket(),
            ),
    );
    const packet = JSON.parse(readFileSync(0, "utf8"));
    const { key, actor } = packet;
    guard(
        /^base64:[A-Za-z0-9+/]{43}=$/.test(key) &&
            /^[a-f0-9-]{36}$/.test(actor),
    );
    const result =
        packet.scenario === "retained-device"
            ? await retained(key, packet.sealed, packet.source)
            : await run(key, actor);
    process.stdout.write(JSON.stringify(result));
}
// The new-item import accepts only guest sessions backed by a recovery proof.
// In particular, a Worker-only saved-device credential must never be stripped.
function requireSessionOnly(kind: "story" | "comment", row: Row) {
    const story = kind === "story";
    guard(
        row.legacy_owner === null &&
            row.device_hash === null &&
            (story ? row.owner_hash : row.owner_cookie_hash) === null &&
            /^[0-9a-f]{64}$/.test(
                String(story ? row.session_hash : row.owner_hash),
            ),
    );
}

type Existing = {
    public_id: string;
    author_alias: string;
    selector: string;
    recovery: string;
    title: string;
    body: string;
    submission: string;
    fingerprint: string;
    age: string;
    parent: string;
};
async function refuseNative(
    runtime: Runtime,
    parent: string,
    cookie: string,
    priorSelector: string,
) {
    stage.name = "Worker remembered-device creation";
    const writer = staffBrowser(runtime, { lavbe_device: cookie });
    const form = await writer.request("/en/write");
    const key = parseHTML(await form.text())
        .document.querySelector('[name="idempotency_key"]')
        ?.getAttribute("value");
    guard(key);
    // Consume one-use response bodies at submission, before the next
    // synthetic browser request. Never serialize them into a test artifact.
    const receipt = async (
        r: { text(): Promise<string> },
        kind: "story" | "comment",
    ) => {
        stage.name = kind + " receipt";
        const code = parseHTML(await r.text()).document.querySelector(
            ".recovery-code code",
        )?.textContent;
        guard(code && /^[A-Za-z0-9_-]{43}$/.test(code));
        return code;
    };
    const response = await writer.request("/en/write", {
        title: "New saved synthetic",
        body: "Remember this synthetic text",
        remember_device: "1",
        idempotency_key: key,
        content_locale: "en",
        reviews_open: "1",
        age_confirmed: "1",
        category_key: "family",
    });
    guard(response.status === 201);
    const storyProof = await receipt(response, "story");
    stage.name = "remembered story device";
    const token = writer.jar["__Host-lavbe-device"];
    guard(token && /^[\w-]{43}$/.test(token));
    const submitted = await writer.request(
        "/en/confession/" + parent + "/comments",
        {
            body: "Remember this synthetic comment",
            remember_device: "1",
            idempotency_key: randomBytes(catalog.reader.keyLength / 2).toString(
                "hex",
            ),
        },
    );
    guard(submitted.status === 201);
    const commentProof = await receipt(submitted, "comment");
    stage.name = "remembered pair binding";
    const story = await runtime.db
        .prepare(
            "SELECT o.*, s.public_id,s.author_alias,r.title,r.body,r.submission_key_hash as submission_key,r.payload_fingerprint,r.age_confirmed_at FROM stories s JOIN ownership o ON s.id=o.story JOIN write_revisions r ON r.story=s.id WHERE o.session_hash IS NOT NULL",
        )
        .first<Row>();
    const comment = await runtime.db
        .prepare("SELECT * FROM reader_comments")
        .first<Row>();
    guard(
        story &&
            comment &&
            story.device_hash === comment.device_hash &&
            story.device_hash !== priorSelector,
    );
    for (const [kind, row, prefix] of [
        ["story", story, "/en/my/"],
        ["comment", comment, "/en/comment/"],
    ] as const) {
        stage.name = "Worker saved " + kind + " refusal";
        const path = prefix + row.public_id;
        guard(/^[0-9a-f]{64}$/.test(String(row.device_hash)));
        stage.name = kind + " saved credential access";
        guard(
            (
                await staffBrowser(runtime, {
                    "__Host-lavbe-device": token,
                }).request(path)
            ).status === 200,
        );
        stage.name = kind + " prior credential denial";
        guard(
            (
                await staffBrowser(runtime, { lavbe_device: cookie }).request(
                    path,
                )
            ).status === 404,
        );
        stage.name = kind + " anonymous denial";
        guard((await staffBrowser(runtime).request(path)).status === 404);
        // The saved binding alone must be the reason the row is refused.
        stage.name = kind + " check independent credentials";
        requireSessionOnly(kind, { ...row, device_hash: null });
        stage.name = kind + " require native denial";
        blocked(() => requireSessionOnly(kind, row));
    }
    // Separate test-only client and unclaimed records. No device selector,
    // browser token, session identifier or general import override is exported.
    const pending = (row: Row) => {
        stage.name = row === story ? "story version" : "comment version";
        guard(row.credential_version === 1);
        return {
            public_id: row.public_id,
            author_alias: row.author_alias,
            submission: row.submission_key,
            body: row.body,
            recovery: row.recovery_hash,
            version: row.credential_version,
        };
    };
    stage.name = "enrollment packet";
    return {
        claims: [
            {
                ...pending(story),
                title: story.title,
                fingerprint: story.payload_fingerprint,
                age: story.age_confirmed_at,
            },
            { ...pending(comment), parent },
        ],
        receipts: [storyProof, commentProof],
    };
}

function checkedEdit(
    before: Tables,
    after: Tables,
    uid: string,
    expected: { title: string; body: string },
) {
    guard(before.size === after.size);
    const stories = before.get("stories")!,
        initial = before.get("write_revisions")!;
    const target = stories.find((r) => r.public_id === uid);
    guard(
        target?.version === 1 &&
            initial.length === 1 &&
            initial[0]!.story === target.id,
    );
    for (const table of ["stories", "write_revisions", "ownership"]) {
        guard(before.get(table)!.every((row) => supported(table, row)));
    }
    const added = after.get("write_revisions")?.find((r) => r.revision === 2);
    guard(
        added &&
            typeof added.submission_key_hash === "string" &&
            typeof added.payload_fingerprint === "string" &&
            /^[0-9a-f]{64}$/.test(added.submission_key_hash) &&
            /^[0-9a-f]{64}$/.test(added.payload_fingerprint),
    );
    for (const [name, pre] of before) {
        const post = after.get(name);
        guard(post);
        if (local.has(name)) continue;
        const expectedRows =
            name === "stories"
                ? stories.map((s) => (s === target ? { ...s, version: 2 } : s))
                : name === "write_revisions"
                  ? [
                        { ...initial[0]!, status: "cancelled" },
                        {
                            ...initial[0]!,
                            ...expected,
                            revision: 2,
                            submission_key_hash: added.submission_key_hash,
                            payload_fingerprint: added.payload_fingerprint,
                        },
                    ]
                  : pre;
        guard(stable(post) === stable(expectedRows));
    }
    const owners = after.get("ownership")!;
    guard(owners.length === 1 && owners[0]!.story === target.id);
    const owner = owners[0]!;
    return {
        public_id: uid,
        selector: owner.device_hash,
        credential_version: owner.credential_version,
        version: 2,
        title: added.title,
        body: added.body,
    };
}

async function retained(key: string, sealed: string, source: Existing) {
    stage.name = "prior device projection";
    guard(sealed.length > 100 && sealed.length <= 2048 && source.age === now);
    const cookie = encodeURIComponent(sealed),
        parent = source.parent;
    const runtime = await lab(
        [
            {
                public_id: parent,
                title: "Synthetic public fixture",
                body: "Public fixture for comment",
                locale: "en",
                category_key: "family",
                subtopic: null,
                status: "public",
                published_at: now,
            },
        ],
        true,
        key,
    );
    try {
        const { db } = runtime;
        const id = await db
            .prepare(
                "INSERT INTO stories(public_id,author_alias,locale,status,category_key,reviews_open,title,body,folded_title,folded_body,content_hash) VALUES(?,?,'en','unpublished','family',1,'','','','','') RETURNING id",
            )
            .bind(source.public_id, source.author_alias)
            .first<number>("id");
        guard(id);
        await db
            .prepare(
                "INSERT INTO write_revisions(story,revision,title,body,category_key,subtopic_key,reviews_open,submitted_at,age_confirmed_at,submission_key_hash,payload_fingerprint) VALUES(?,1,?,?,'family','mother',1,?,?,?,?)",
            )
            .bind(
                id,
                source.title,
                source.body,
                now,
                source.age,
                source.submission,
                source.fingerprint,
            )
            .run();
        await db
            .prepare(
                "INSERT INTO ownership(story,device_hash,recovery_hash,credential_version) VALUES(?,?,?,1)",
            )
            .bind(id, source.selector, source.recovery)
            .run();
        const before = await read(runtime);
        stage.name = "prior device permission";
        const path = "/en/my/" + source.public_id,
            owner = staffBrowser(runtime, { lavbe_device: cookie });
        const outsider = staffBrowser(runtime);
        guard((await outsider.request(path)).status === 404);
        guard(
            (
                await staffBrowser(runtime, {
                    lavbe_device: "invalid",
                }).request(path)
            ).status === 404,
        );
        guard((await owner.request(path)).status === 200);
        stage.name = "prior device edit";
        const text = {
            title: "Remembered synthetic edit",
            body: "Device-bound synthetic 🪶\nAzərbaycan, 한국어",
        };
        const edit = { expected_lock_version: "1", ...text };
        await outsider.request("/en/write");
        guard(
            (await outsider.request(path + "/revision", edit)).status === 404,
        );
        guard((await owner.request(path + "/revision", edit)).status === 302);
        guard((await owner.request(path + "/revision", edit)).status === 409);
        stage.name = "prior device snapshot";
        guard(
            !(await db.prepare("PRAGMA foreign_key_check").all()).results
                .length,
        );
        const frozen = await read(runtime),
            projection = checkedEdit(before, frozen, source.public_id, text);
        const confirmed = await read(runtime);
        guard(confirmed.size === frozen.size);
        for (const [table, rows] of frozen)
            guard(stable(confirmed.get(table)!) === stable(rows));
        // The following destructive negative controls act only on this
        // disposable fixture after its stable projection has been captured.
        await db
            .prepare(
                "UPDATE ownership SET device_hash=NULL,credential_version=credential_version+1 WHERE story=?",
            )
            .bind(id)
            .run();
        stage.name = "prior device revocation";
        guard((await owner.request(path)).status === 404);
        const revoked = await read(runtime);
        blocked(() => checkedEdit(before, revoked, source.public_id, text));
        const enrollment = await refuseNative(
            runtime,
            parent,
            cookie,
            source.selector,
        );
        return { projection, enrollment };
    } finally {
        await runtime.mf.dispose();
    }
}

main().catch(() => {
    process.stderr.write("Bridge refused at " + stage.name + "\n");
    process.exitCode = 1;
});
