import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, expect, test } from "vitest";
import catalog from "../.generated/catalog.json";
import { hash, lab, now, origin } from "./lab";

const l = catalog.languages.find((lang) => lang.code === "az")!;
const story = randomUUID();
const comment = randomUUID();
const parent = randomUUID();
const storyPath = origin + "/az/appeal/confession/" + story;
const commentPath = origin + "/az/appeal/comment/" + comment;
const secret = "base64:" + randomBytes(32).toString("base64");
const random = () => randomBytes(32).toString("base64url");
const nextKey = () => randomBytes(catalog.reader.keyLength / 2).toString("hex");
const session = random(),
    device = random();
const sessionCookie = "__Host-lavbe-session=" + session;
const deviceCookie = "__Host-lavbe-device=" + device;
const csrf = random();
const details = "Synthetic private appeal with accents ə, ö and 한글.";
const privateText = "Fixture hidden text never shown";
const row = {
    locale: "az",
    category_key: "family",
    subtopic: "mother",
    public_id: story,
    status: "hidden",
    ever_public: true,
    published_at: now,
    title: "Private hidden title",
    body: privateText,
};
let env: Awaited<ReturnType<typeof lab>>;

beforeEach(async () => {
    env = await lab(
        [
            row,
            {
                ...row,
                public_id: parent,
                status: "public",
                title: "Public fixture",
                body: "Ordinary fixture only",
            },
        ],
        true,
        secret,
    );
    await env.db.batch([
        env.db
            .prepare(
                "INSERT INTO ownership(story,session_hash,device_hash,recovery_hash) VALUES (1,?,?,?)",
            )
            .bind(
                hash("session:" + session),
                hash("device:" + device),
                hash(random()),
            ),
        env.db
            .prepare(
                "INSERT INTO reader_comments(story,public_id,author_alias,body,status,approved,owner_hash,device_hash,created_at) VALUES(2,?,'Synthetic',?,'hidden',0,?,?,?)",
            )
            .bind(
                comment,
                privateText,
                hash("session:" + session),
                hash("device:" + device),
                now,
            ),
        env.db
            .prepare(
                "INSERT INTO moderation_decisions(target_type,target_id,story,decision,resulting_lock_version,created_at) VALUES('confession',1,1,'hide',1,?),('comment',1,2,'hide_comment',1,?)",
            )
            .bind(now, now),
    ]);
});
afterEach(async () => {
    await env?.mf.dispose();
});

function privateHeaders(r: Awaited<ReturnType<typeof env.mf.dispatchFetch>>) {
    expect(r.headers.get("Cache-Control")).toContain("no-store");
    expect(r.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(r.headers.get("X-Robots-Tag")).toContain("noindex");
    expect(r.headers.has("Location")).toBe(false);
}
async function get(path = storyPath, cookie = sessionCookie, status = 200) {
    const res = await env.mf.dispatchFetch(path, {
        headers: { Cookie: cookie },
    });
    expect(res.status).toBe(status);
    privateHeaders(res);
    const html = await res.text();
    expect(html).not.toContain(privateText);
    expect(html).not.toContain(row.title);
    return { res, doc: parseHTML(html).document };
}
async function post(
    path = storyPath,
    key = nextKey(),
    options: {
        owner?: string;
        token?: string;
        supplied?: string;
        source?: string;
        fields?: Record<string, string>;
        duplicate?: string;
    } = {},
) {
    const body = new URLSearchParams({
        _token: options.supplied ?? options.token ?? csrf,
        idempotency_key: key,
        details,
        ...options.fields,
    });
    if (options.duplicate) body.append(options.duplicate, "extra");
    const res = await env.mf.dispatchFetch(path, {
        method: "POST",
        headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Origin: options.source ?? origin,
            Cookie:
                (options.owner ?? sessionCookie) +
                "; __Host-lavbe-csrf=" +
                (options.token ?? csrf),
        },
        body: body.toString(),
    });
    privateHeaders(res);
    const html = await res.text();
    expect(html).not.toContain(privateText);
    expect(html).not.toContain(details);
    return { status: res.status, doc: parseHTML(html).document };
}
const count = () =>
    env.db.prepare("SELECT count(*) n FROM reader_appeals").first("n");

test("all languages render localized, private owner forms and issue secure CSRF cookies", async () => {
    expect(catalog.languages).toHaveLength(17);
    for (const language of catalog.languages) {
        await env.db
            .prepare("UPDATE stories SET locale=? WHERE id=1")
            .bind(language.code)
            .run();
        const path =
            origin + "/" + language.segment + "/appeal/confession/" + story;
        const { res, doc } = await get(path);
        const form = doc.querySelector(".write-form")!;
        const field = form.querySelector("textarea")!;
        expect(doc.documentElement.lang).toBe(language.code);
        expect(
            doc.querySelector('meta[name="robots"]')?.getAttribute("content"),
        ).toContain("noindex");
        expect(doc.querySelector('link[rel="canonical"]')).toBeNull();
        expect(doc.querySelector("main h1")?.textContent).toBe(
            language.report.appeal_title,
        );
        expect(form.getAttribute("action")).toBe(path);
        expect(form.querySelector("label")?.textContent).toBe(
            language.report.appeal_details,
        );
        expect(field.getAttribute("minlength")).toBe(
            String(language.report.appealMin),
        );
        expect(field.getAttribute("maxlength")).toBe(
            String(language.report.appealMax),
        );
        expect(field.hasAttribute("required")).toBe(true);
        expect(form.querySelector("button")?.textContent).toBe(
            language.report.appeal_submit,
        );
        const issued = res.headers
            .getSetCookie()
            .find((s) => s.startsWith("__Host-lavbe-csrf="))!;
        for (const part of ["Secure", "HttpOnly", "SameSite=Strict", "Path=/"])
            expect(issued).toContain(part);
        const token = form
            .querySelector('input[name="_token"]')!
            .getAttribute("value")!;
        expect(issued.split(";")[0]).toBe("__Host-lavbe-csrf=" + token);
    }
    expect(await count()).toBe(0);
});

test("parallel retries from the same author receive one pending encrypted record", async () => {
    const { doc } = await get();
    const token = doc
        .querySelector('.write-form input[name="_token"]')!
        .getAttribute("value")!;
    const key = doc
        .querySelector('input[name="idempotency_key"]')!
        .getAttribute("value")!;
    const results = await Promise.all([
        post(storyPath, key, { token }),
        post(storyPath, key, { token, owner: deviceCookie }),
    ]);
    for (const response of results) {
        expect(response.status).toBe(202);
        expect(
            response.doc
                .querySelector(".submission-result [role=status]")
                ?.textContent?.trim(),
        ).toBe(l.report.appeal_received);
        expect(
            response.doc
                .querySelector(".submission-result a")
                ?.getAttribute("href"),
        ).toBe(origin + "/az");
    }
    expect(
        (
            await post(storyPath, key, {
                fields: { details: "Modified synthetic explanation." },
            })
        ).status,
    ).toBe(409);
    expect((await post(storyPath)).status).toBe(409);
    expect(await count()).toBe(1);
    const entry = await env.db
        .prepare("SELECT * FROM reader_appeals")
        .first<{ encrypted_details: number[]; payload_fingerprint: string }>();
    expect(entry).toMatchObject({
        story: 1,
        target_id: 1,
        target_type: "confession",
        hide_audit_id: 1,
        lock_version: 1,
        status: "pending",
    });
    const box = Buffer.from(entry!.encrypted_details);
    expect(box.includes(details)).toBe(false);
    expect(JSON.stringify(entry)).not.toContain(key);
    const material = createHmac("sha256", secret)
        .update("reader-appeal-details:v1")
        .digest();
    const decryption = await crypto.subtle.importKey(
        "raw",
        material,
        "AES-GCM",
        false,
        ["decrypt"],
    );
    const plain = await crypto.subtle.decrypt(
        {
            name: "AES-GCM",
            iv: box.subarray(0, 12),
            additionalData: Buffer.from(entry!.payload_fingerprint),
        },
        decryption,
        box.subarray(12),
    );
    expect(new TextDecoder().decode(plain)).toBe(details);
    await env.db
        .prepare("UPDATE ownership SET session_hash=NULL,device_hash=NULL")
        .run();
    expect((await post(storyPath, key)).status).toBe(404);
    expect(
        await env.db
            .prepare("SELECT status FROM stories WHERE id=1")
            .first("status"),
    ).toBe("hidden");
    const feed = await env.mf.dispatchFetch(origin + "/az");
    const html = await feed.text();
    expect(html).not.toContain(details);
    expect(html).not.toContain(privateText);
});
test("racing different comment keys allow a single appeal per hide, never restore content", async () => {
    await get(commentPath, deviceCookie);
    const results = await Promise.all([post(commentPath), post(commentPath)]);
    expect(results.map((r) => r.status).sort()).toEqual([202, 409]);
    await get(commentPath, deviceCookie, 404);
    expect(await count()).toBe(1);
    expect(
        await env.db
            .prepare(
                "SELECT target_type,story,hide_audit_id FROM reader_appeals",
            )
            .first(),
    ).toEqual({ target_type: "comment", story: 2, hide_audit_id: 2 });
    expect(
        await env.db
            .prepare("SELECT status FROM reader_comments WHERE id=1")
            .first("status"),
    ).toBe("hidden");
    await env.db
        .prepare("UPDATE reader_comments SET owner_hash=NULL,device_hash=NULL")
        .run();
    await get(commentPath, sessionCookie, 404);
    expect((await post(commentPath)).status).toBe(404);
});
test("no access by guessing ids, changing language, or sending invalid CSRF proofs", async () => {
    const foreign = "__Host-lavbe-session=" + random();
    for (const path of [storyPath, commentPath]) {
        await get(path, foreign, 404);
        expect((await post(path, nextKey(), { owner: foreign })).status).toBe(
            404,
        );
    }
    for (const path of [
        storyPath.replace("/az/", "/de/"),
        storyPath.replace("/confession/", "/continuation/"),
        storyPath.replace(story, randomUUID()),
    ]) {
        await get(path, deviceCookie, 404);
        expect((await post(path)).status).toBe(404);
    }
    expect(
        (await post(storyPath, nextKey(), { supplied: random() })).status,
    ).toBe(403);
    expect(
        (
            await post(commentPath, nextKey(), {
                source: "https://outside.invalid",
            })
        ).status,
    ).toBe(403);
    expect(await count()).toBe(0);
});
test("hidden comments require a live parent and deleted stories cannot appeal", async () => {
    for (const patch of [
        "status='hidden'",
        "approved=0",
        "deleted_at='2026-12-15'",
        "published_at='2030-01-01'",
    ]) {
        await env.db
            .prepare(
                "UPDATE stories SET status='public',approved=1,deleted_at=NULL,published_at=?,version=version+1 WHERE id=2",
            )
            .bind(now)
            .run();
        await env.db
            .prepare("UPDATE stories SET " + patch + " WHERE id=2")
            .run();
        await get(commentPath, sessionCookie, 404);
        expect((await post(commentPath)).status).toBe(404);
    }
    await env.db
        .prepare("UPDATE stories SET deleted_at=? WHERE id=1")
        .bind(now)
        .run();
    await get(storyPath, sessionCookie, 404);
    expect((await post(storyPath)).status).toBe(404);
    expect(await count()).toBe(0);
});
test("deleted or missing hide records, future versions and superseding restores fail closed", async () => {
    await env.db
        .prepare(
            "DELETE FROM moderation_decisions WHERE target_type='confession'",
        )
        .run();
    expect((await post()).status).toBe(404);
    const decision = async (action: string, version: number) =>
        env.db
            .prepare(
                "INSERT INTO moderation_decisions(target_type,target_id,story,decision,resulting_lock_version,created_at) VALUES('confession',1,1,?,?,?)",
            )
            .bind(action, version, now)
            .run();
    await decision("hide", 2);
    expect((await post()).status).toBe(404);
    await decision("restore", 3);
    await env.db.prepare("UPDATE stories SET version=3 WHERE id=1").run();
    expect((await post()).status).toBe(404);
    await env.db
        .prepare("UPDATE stories SET status='withdrawn',version=4 WHERE id=1")
        .run();
    await get(storyPath, deviceCookie, 404);
    expect((await post()).status).toBe(404);
    expect(await count()).toBe(0);
});
test("a later hide requires a fresh appeal, an earlier command cannot be replayed against it", async () => {
    const key = nextKey();
    expect((await post(storyPath, key)).status).toBe(202);
    await env.db.batch([
        env.db.prepare("UPDATE reader_appeals SET status='resolved'"),
        env.db.prepare(
            "UPDATE stories SET status='public',version=2 WHERE id=1",
        ),
        env.db
            .prepare(
                "INSERT INTO moderation_decisions(target_type,target_id,story,decision,resulting_lock_version,created_at) VALUES('confession',1,1,'restore',2,?)",
            )
            .bind(now),
    ]);
    expect((await post(storyPath, key)).status).toBe(404);
    await env.db.batch([
        env.db.prepare(
            "UPDATE stories SET status='hidden',version=3 WHERE id=1",
        ),
        env.db
            .prepare(
                "INSERT INTO moderation_decisions(target_type,target_id,story,decision,resulting_lock_version,created_at) VALUES('confession',1,1,'hide',3,?)",
            )
            .bind(now),
    ]);
    expect((await post(storyPath, key)).status).toBe(409);
    expect((await post()).status).toBe(202);
    expect(await count()).toBe(2);
    expect(
        (
            await env.db
                .prepare("SELECT hide_audit_id FROM reader_appeals ORDER BY id")
                .all()
        ).results,
    ).toEqual([{ hide_audit_id: 1 }, { hide_audit_id: 4 }]);
});
test("invalid details are private, errors localized and request limits apply across languages", async () => {
    const t = l.report;
    for (const [text, error] of [
        ["<b></b>", t.required],
        ["𠜎".repeat(t.appealMin - 1), t.appealShort],
        ["🍎".repeat(t.appealMax + 1), t.appealLong],
        ["bad\0detail", t.invalid],
    ]) {
        const result = await post(storyPath, nextKey(), {
            fields: { details: text! },
        });
        expect(result.status).toBe(422);
        expect(
            result.doc.querySelector("#details-description")?.textContent,
        ).toBe(error);
        expect(
            result.doc.querySelector("textarea")?.getAttribute("aria-invalid"),
        ).toBe("true");
        expect(result.doc.querySelector("textarea")?.textContent).toBe("");
    }
    expect(
        (await post(storyPath, nextKey(), { duplicate: "idempotency_key" }))
            .status,
    ).toBe(422);
    await env.db.prepare("UPDATE stories SET locale='de' WHERE id=2").run();
    expect((await post(commentPath.replace("/az/", "/de/"))).status).toBe(429);
    expect(await count()).toBe(0);
});
test("array input, malformed keys and ambiguous details are rejected, Unicode boundaries succeed", async () => {
    expect((await post(storyPath, "short")).status).toBe(422);
    expect(
        (await post(storyPath, nextKey(), { fields: { "details[]": "extra" } }))
            .status,
    ).toBe(422);
    expect(
        (await post(storyPath, nextKey(), { duplicate: "details" })).status,
    ).toBe(422);
    expect(
        (
            await post(storyPath, nextKey(), {
                fields: { details: "🍎".repeat(l.report.appealMin) },
            })
        ).status,
    ).toBe(202);
    expect(
        (
            await post(commentPath, nextKey(), {
                fields: { details: "🍋".repeat(l.report.appealMax) },
            })
        ).status,
    ).toBe(202);
    expect(await count()).toBe(2);
});
test("legacy account records cannot use stale session or device grants before transfer", async () => {
    await env.db.batch([
        env.db
            .prepare(
                "INSERT INTO transfer_accounts(id,login_hash,password_hash,had_staff_grant) VALUES ('fixture',?,'disabled',0)",
            )
            .bind(hash(random())),
        env.db.prepare(
            "UPDATE ownership SET legacy_owner='fixture' WHERE story=1",
        ),
        env.db.prepare(
            "UPDATE reader_comments SET legacy_owner='fixture' WHERE id=1",
        ),
    ]);
    for (const path of [storyPath, commentPath]) {
        await get(path, sessionCookie, 404);
        expect(
            (await post(path, nextKey(), { owner: deviceCookie })).status,
        ).toBe(404);
    }
    expect(await count()).toBe(0);
});

test("MOD-05: an inherited hide has no individual appeal, even after a thread restore", async () => {
    const child = randomUUID();
    await env.db
        .prepare(
            "INSERT INTO reader_comments(story,parent,public_id,author_alias,body,status,approved,owner_hash,version) VALUES(2,1,?,'Synthetic reply','','hidden',0,?,3)",
        )
        .bind(child, hash("session:" + session))
        .run();
    const path = origin + "/az/appeal/comment/" + child;
    const status = async () =>
        (
            await env.mf.dispatchFetch(origin + "/az/comment/" + child, {
                headers: { Cookie: sessionCookie },
            })
        ).text();
    const denied = async () => {
        const html = await status();
        expect(html).toContain(l.report.reply_hidden_with_parent);
        expect(html).not.toContain("/appeal/comment/");
        expect(html).not.toContain(comment);
        expect(html).not.toContain(privateText);
        await get(path, sessionCookie, 404);
        expect((await post(path)).status).toBe(404);
    };
    await denied();
    await env.db
        .prepare(
            "UPDATE reader_comments SET status='public',approved=1,published_at=?,version=version+1 WHERE id=1",
        )
        .bind(now)
        .run();
    await env.db
        .prepare(
            "INSERT INTO moderation_decisions(target_type,target_id,story,decision,resulting_lock_version,created_at) VALUES('comment',2,2,'hide_comment',1,?),('comment',2,2,'restore_comment',2,?)",
        )
        .bind(now, now)
        .run();
    await denied();
    expect(await count()).toBe(0);
});
