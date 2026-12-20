import { afterEach, beforeEach, expect, test } from "vitest";
import { execFileSync } from "node:child_process";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { parseHTML } from "linkedom";
import catalog from "../.generated/catalog.json";
import { hash, lab, now, origin } from "./lab";

const token = () => randomBytes(32).toString("base64url");
const key = "base64:" + randomBytes(32).toString("base64");
const mac = (s: string) => createHmac("sha256", key).update(s).digest("hex");
const owner = "9007199254740993";
const other = "9007199254740994";
const email = randomUUID() + "@example.invalid";
const password = token();
const bcrypt = execFileSync(
    "php",
    [
        "-r",
        "echo password_hash(stream_get_contents(STDIN),PASSWORD_BCRYPT,['cost'=>4]);",
    ],
    { input: password, encoding: "utf8" },
);
const stories = [1, 2, 3].map((i) => ({
    public_id: randomUUID(),
    locale: i === 1 ? "pt-BR" : "en",
    category_key: "family",
    subtopic: "mother",
    status: "unpublished",
    title: "Synthetic private title " + i,
    body: "Private synthetic body " + i,
    published_at: now,
}));
const comment = randomUUID();
const oldCode = token();
const start = "/en/my/transfer";
const csrf = "__Host-lavbe-csrf",
    session = "__Host-lavbe-session";
let env: Awaited<ReturnType<typeof lab>>;
beforeEach(async () => {
    env = await lab(stories, true, key);
});
afterEach(async () => {
    await env?.mf.dispose();
});
type Jar = Record<string, string>;
async function seed() {
    const { db } = env;
    await db.batch([
        db
            .prepare(
                "INSERT INTO transfer_accounts(id,login_hash,password_hash,had_staff_grant) VALUES (?,?,?,0),(?,?,?,0)",
            )
            .bind(
                owner,
                mac("transfer-email:" + email),
                bcrypt,
                other,
                mac(token()),
                bcrypt,
            ),
        db
            .prepare(
                "INSERT INTO ownership(story,legacy_owner,recovery_hash) VALUES (1,?,?),(2,?,?)",
            )
            .bind(owner, mac(oldCode), other, mac(token())),
        db
            .prepare(
                "INSERT INTO reader_comments(story,public_id,legacy_owner,author_alias,body,recovery_hash) VALUES(1,?,?,'Test participant','Private comment body',?)",
            )
            .bind(comment, owner, mac(token())),
    ]);
}
function request(jar: Jar, path: string, data?: Record<string, string>) {
    return env.mf.dispatchFetch(origin + path, {
        method: data ? "POST" : "GET",
        redirect: "manual",
        headers: {
            Origin: origin,
            Cookie: Object.entries(jar)
                .map(([k, v]) => k + "=" + v)
                .join("; "),
            ...(data
                ? { "Content-Type": "application/x-www-form-urlencoded" }
                : {}),
        },
        body: data
            ? new URLSearchParams({ _token: jar[csrf]!, ...data }).toString()
            : undefined,
    });
}
type Reply = Awaited<ReturnType<typeof request>>;
function cookies(response: Reply) {
    const lines = response.headers.getSetCookie();
    for (const line of lines)
        for (const flag of ["Secure", "HttpOnly", "SameSite=Strict", "Path=/"])
            expect(line.includes(flag)).toBe(true);
    return Object.fromEntries(
        lines.map((s) => s.split(";")[0]!.split("=")),
    ) as Jar;
}
function privateResponse(r: Reply) {
    expect(r.headers.get("cache-control")).toContain("no-store");
    expect(r.headers.get("x-robots-tag")).toContain("noindex");
    expect(r.headers.get("referrer-policy")).toBe("no-referrer");
}
async function initial() {
    const r = await request({}, start);
    expect(r.status).toBe(200);
    privateResponse(r);
    const text = await r.text();
    const jar = cookies(r);
    expect(text.includes(jar[csrf]!)).toBe(true);
    expect(jar[session]?.length).toBe(43);
    expect(
        text.includes(email) ||
            text.includes(password) ||
            text.includes(stories[0]!.title),
    ).toBe(false);
    return jar;
}
async function authorize(old?: Jar) {
    const before = old ?? (await initial());
    const r = await request(before, start, {
        email: email.toUpperCase(),
        password,
    });
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe(start);
    const jar = cookies(r);
    expect(jar[session]?.length).toBe(43);
    expect(jar[session] !== before[session] && jar[csrf] !== before[csrf]).toBe(
        true,
    );
    expect(jar["__Host-lavbe-device"]).toBeUndefined();
    return jar;
}
async function select(
    jar: Jar,
    kind = "confession",
    item = stories[0]!.public_id,
) {
    const response = await request(jar, start + "/select", { kind, item });
    privateResponse(response);
    expect(response.status).toBe(200);
    const { document } = parseHTML(await response.text());
    const codes = [...document.querySelectorAll(".submission-result code")].map(
        (n) => n.textContent!,
    );
    expect(codes[0]).toBe(
        origin +
            "/pt-br/" +
            (kind === "comment" ? "comment" : "my") +
            "/" +
            item +
            "/recover",
    );
    expect(codes[1]?.length).toBe(43);
    return codes[1]!;
}
const confirm = (jar: Jar, code: string) =>
    request(jar, start + "/confirm", {
        recovery_code: code,
        item: stories[1]!.public_id,
    });
test("no previous accounts means no transfer link or public registration", async () => {
    expect((await request({}, start)).status).toBe(404);
    expect((await request({}, "/en/account/login")).status).toBe(404);
    expect((await (await request({}, "/en/my")).text()).includes(start)).toBe(
        false,
    );
});
test("a PHP bcrypt proof rotates only current guest access and a confirmed code moves only its selected item", async () => {
    await seed();
    const old = await initial();
    expect((await (await request({}, "/en/my")).text()).includes(start)).toBe(
        true,
    );
    await env.db
        .prepare(
            "INSERT INTO ownership(story,session_hash,recovery_hash) VALUES (3,?,?)",
        )
        .bind(hash("session:" + old[session]), mac(token()))
        .run();
    const jar = await authorize(old);
    const text = await (await request(jar, start)).text();
    expect(
        text.includes(stories[0]!.title) && text.includes("Test participant"),
    ).toBe(true);
    expect(
        text.includes(stories[1]!.title) ||
            text.includes(stories[0]!.body) ||
            text.includes("Private comment body"),
    ).toBe(false);
    expect((await request(old, "/en/my/" + stories[2]!.public_id)).status).toBe(
        404,
    );
    expect((await request(jar, "/en/my/" + stories[2]!.public_id)).status).toBe(
        200,
    );
    expect(
        (
            await request(jar, start + "/select", {
                kind: "confession",
                item: stories[1]!.public_id,
            })
        ).status,
    ).toBe(404);
    expect(
        (await request(jar, "/en/my/recover", { recovery_code: oldCode }))
            .status,
    ).toBe(404);
    const prior = await select(jar, "comment", comment);
    const selected = await select(jar);
    expect((await confirm(jar, prior)).status).toBe(302);
    const stored = await env.db
        .prepare("SELECT * FROM transfer_proofs")
        .first();
    expect(JSON.stringify(stored).includes(selected)).toBe(false);
    expect(
        await env.db
            .prepare("SELECT legacy_owner FROM ownership WHERE story=1")
            .first("legacy_owner"),
    ).toBe(owner);
    const result = await confirm(jar, selected);
    expect(result.headers.get("location")).toBe(start);
    expect(
        await env.db
            .prepare(
                "SELECT legacy_owner,credential_version,device_hash FROM ownership WHERE story=1",
            )
            .first(),
    ).toEqual({ legacy_owner: null, credential_version: 2, device_hash: null });
    expect(
        await env.db
            .prepare("SELECT legacy_owner FROM ownership WHERE story=2")
            .first("legacy_owner"),
    ).toBe(other);
    expect(
        await env.db
            .prepare("SELECT legacy_owner FROM reader_comments")
            .first("legacy_owner"),
    ).toBe(owner);
    expect((await confirm(jar, selected)).status).toBe(404);
    expect(
        (await request(jar, "/pt-br/my/" + stories[0]!.public_id)).status,
    ).toBe(200);
    const code = await select(jar, "comment", comment);
    expect((await confirm(jar, code)).headers.get("location")).toBe("/en/my");
    expect(
        await env.db
            .prepare(
                "SELECT legacy_owner,credential_version,device_hash FROM reader_comments",
            )
            .first(),
    ).toEqual({ legacy_owner: null, credential_version: 2, device_hash: null });
    expect(
        (await (await request(jar, "/en/my?section=comments")).text()).includes(
            comment,
        ),
    ).toBe(true);
    const different = await initial();
    const recovery = await request(different, "/en/my/recover", {
        recovery_code: selected,
    });
    expect(recovery.status).toBe(200);
    expect((await recovery.text()).includes(selected)).toBe(false);
    expect(
        (await request(jar, "/pt-br/my/" + stories[0]!.public_id)).status,
    ).toBe(404);
    expect(
        (await request(jar, "/en/my/recover", { recovery_code: selected }))
            .status,
    ).toBe(404);
});
test("two browsers confirming concurrently cannot transfer or rotate a credential twice", async () => {
    await seed();
    const [a, b] = await Promise.all([authorize(), authorize()]);
    const [x, y] = await Promise.all([select(a), select(b)]);
    const results = await Promise.all([
        confirm(a, x),
        confirm(b, y),
        confirm(a, x),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([302, 404, 404]);
    const winner = results[1]!.status === 302 ? b : a,
        loser = winner === a ? b : a;
    const row = await env.db
        .prepare(
            "SELECT credential_version,session_hash,recovery_hash FROM ownership WHERE story=1",
        )
        .first();
    expect(row?.credential_version).toBe(2);
    expect(
        row?.session_hash === hash("session:" + winner[session]) &&
            row?.recovery_hash === mac(winner === a ? x : y),
    ).toBe(true);
    expect(
        (await request(loser, "/pt-br/my/" + stories[0]!.public_id)).status,
    ).toBe(404);
    expect(
        (await request(winner, start + "/exit", {})).headers.get("location"),
    ).toBe("/en/my");
    expect(
        (
            await request(winner, start + "/select", {
                kind: "comment",
                item: comment,
            })
        ).status,
    ).toBe(404);
});
test("terminal parent deletion revokes ownership and pending comment transfers", async () => {
    await seed();
    const { db } = env;
    const jar = await authorize();
    const first = await select(jar, "comment", comment);
    await db.prepare("UPDATE stories SET status='deleted' WHERE id=1").run();
    expect((await confirm(jar, first)).status).toBe(404);
    expect(
        await db.prepare("SELECT 1 FROM ownership WHERE story=1").first(),
    ).toBeNull();
    expect(
        await db
            .prepare("SELECT 1 FROM transferable_items WHERE item=?")
            .bind(comment)
            .first(),
    ).toBeNull();
    expect(
        (
            await request(jar, start + "/select", {
                kind: "confession",
                item: stories[0]!.public_id,
            })
        ).status,
    ).toBe(404);
});
test("freshness, staff enrollment and password changes are rechecked at mutation", async () => {
    await seed();
    const { db } = env;
    const jar = await authorize();
    const code = await select(jar);
    await db.prepare("UPDATE transfer_proofs SET expires=unixepoch()").run();
    expect((await confirm(jar, code)).status).toBe(404);
    const next = await authorize();
    const nextCode = await select(next);
    await db
        .prepare("UPDATE transfer_accounts SET password_hash=? WHERE id=?")
        .bind(bcrypt, owner)
        .run();
    expect((await confirm(next, nextCode)).status).toBe(404);
    const staff = await authorize();
    const staffCode = await select(staff);
    await db
        .prepare("UPDATE transfer_accounts SET had_staff_grant=1 WHERE id=?")
        .bind(owner)
        .run();
    expect((await confirm(staff, staffCode)).status).toBe(404);
    const denied = await request(staff, start, { email, password });
    expect(cookies(denied)[session] === undefined).toBe(true);
    expect(
        await db
            .prepare("SELECT legacy_owner FROM ownership WHERE story=1")
            .first("legacy_owner"),
    ).toBe(owner);
});
test("CSRF and multilingual limits apply before credential checks; forgetting the device cancels the proof", async () => {
    await seed();
    const first = await initial();
    expect(
        (await request(first, start, { email, password, _token: token() }))
            .status,
    ).toBe(403);
    const jar = await authorize();
    const code = await select(jar);
    expect(
        (
            await request(jar, start + "/confirm", {
                recovery_code: code,
                _token: token(),
            })
        ).status,
    ).toBe(403);
    expect((await request(jar, "/en/my/device/forget", {})).status).toBe(302);
    expect((await confirm(jar, code)).status).toBe(404);
    for (let i = 1; i < catalog.limits.routes.legacy_verify.attempts; i++) {
        const response = await request(first, start, {
            email,
            password: token(),
        });
        expect(response.status).toBe(302);
        expect(cookies(response)[session] === undefined).toBe(true);
    }
    expect(
        (await request(first, "/az/my/transfer", { email, password })).status,
    ).toBe(429);
});
test("authenticated Laravel item cookies cannot authorize account-bound items, and a guest comment cookie is bound to its exact UUID", async () => {
    await seed();
    const id = randomUUID(),
        names = [
            "lavbe_owner_" + stories[0]!.public_id,
            "lavbe_comment_" + comment,
            "lavbe_comment_" + id,
        ];
    const evidence = JSON.parse(
        execFileSync("php", ["scripts/owner.php"], {
            input: JSON.stringify({
                key,
                values: Object.fromEntries(names.map((n) => [n, token()])),
            }),
            encoding: "utf8",
        }),
    );
    const { db } = env;
    const [storyName, boundName, guestName] = names;
    await db.batch([
        db
            .prepare("UPDATE ownership SET owner_hash=? WHERE story=1")
            .bind(evidence[storyName!].hash),
        db
            .prepare(
                "UPDATE reader_comments SET owner_cookie_hash=? WHERE public_id=?",
            )
            .bind(evidence[boundName!].hash, comment),
        db
            .prepare(
                "INSERT INTO reader_comments(story,public_id,owner_cookie_hash,author_alias,body,status) VALUES(1,?,?,'Synthetic guest','Synthetic guest body','unpublished')",
            )
            .bind(id, evidence[guestName!].hash),
    ]);
    const jar = Object.fromEntries(
        names.map((n) => [n, encodeURIComponent(evidence[n].cookie)]),
    );
    expect(
        (await request(jar, "/pt-br/my/" + stories[0]!.public_id)).status,
    ).toBe(404);
    const listing = await (
        await request(jar, "/en/my?section=comments")
    ).text();
    expect(listing.includes(id) && !listing.includes(comment)).toBe(true);
    expect(
        (
            await (
                await request(
                    { [guestName!]: jar[boundName!]! },
                    "/en/my?section=comments",
                )
            ).text()
        ).includes(id),
    ).toBe(false);
    const browser = await authorize();
    const code = await select(browser, "comment", comment);
    expect((await confirm(browser, code)).status).toBe(302);
    expect(
        await db
            .prepare(
                "SELECT owner_cookie_hash FROM reader_comments WHERE public_id=?",
            )
            .bind(comment)
            .first("owner_cookie_hash"),
    ).toBeNull();
    expect(
        (await (await request(jar, "/en/my?section=comments")).text()).includes(
            comment,
        ),
    ).toBe(false);
});
test("all locales use their own transfer labels, bounded item pagination and one shared selection limit", async () => {
    await seed();
    for (const l of catalog.languages) {
        const response = await request({}, "/" + l.segment + "/my/transfer");
        expect(response.status).toBe(200);
        const { document } = parseHTML(await response.text());
        expect(document.querySelector("h1")?.textContent).toBe(
            l.transition.transfer,
        );
        expect(document.querySelector("label[for=email]")?.textContent).toBe(
            l.account.email,
        );
        expect(document.querySelector("label[for=password]")?.textContent).toBe(
            l.transferPassword,
        );
    }
    const { db } = env;
    await db.batch(
        Array.from({ length: catalog.transfer.pageSize }, () =>
            db
                .prepare(
                    "INSERT INTO reader_comments(story,public_id,legacy_owner,author_alias,body) VALUES(1,?,?,'Test participant','Synthetic fixture')",
                )
                .bind(randomUUID(), owner),
        ),
    );
    const jar = await authorize();
    const { document } = parseHTML(await (await request(jar, start)).text());
    expect(
        document.querySelectorAll('input[name="kind"][value="comment"]').length,
    ).toBe(catalog.transfer.pageSize);
    expect(document.querySelector("a[href$='comments_page=2']")).not.toBeNull();
    expect(
        (
            await (await request(jar, start + "?comments_page=2")).text()
        ).includes(comment),
    ).toBe(true);
    for (let i = 0; i < catalog.limits.routes.legacy_transfer.attempts; i++)
        expect(
            (
                await request(jar, start + "/select", {
                    kind: "confession",
                    item: stories[1]!.public_id,
                })
            ).status,
        ).toBe(404);
    expect(
        (
            await request(jar, "/az/my/transfer/confirm", {
                recovery_code: token(),
            })
        ).status,
    ).toBe(429);
    expect(
        await db
            .prepare("SELECT legacy_owner FROM ownership WHERE story=1")
            .first("legacy_owner"),
    ).toBe(owner);
});
test("parallel verification rotates an existing guest session once, preserving its other items and revoking the previous proof", async () => {
    await seed();
    const { db } = env;
    const jar = await initial();
    const sid = hash("session:" + jar[session]);
    await db.batch([
        db
            .prepare(
                "INSERT INTO ownership(story,session_hash,recovery_hash) VALUES (3,?,?)",
            )
            .bind(sid, mac(token())),
        db
            .prepare(
                "INSERT INTO support(story,device_hash,active,changed_at) VALUES(3,?,1,?)",
            )
            .bind(sid, now),
    ]);
    const results = await Promise.all([
        request(jar, start, { email, password }),
        request(jar, start, { email, password }),
    ]);
    const winners = results.map(cookies).filter((row) => row[session]);
    expect(winners.length).toBe(1);
    const current = winners[0]!;
    const next = hash("session:" + current[session]);
    expect(
        (await db
            .prepare("SELECT session_hash FROM ownership WHERE story=3")
            .first("session_hash")) === next,
    ).toBe(true);
    expect(
        (await db
            .prepare("SELECT device_hash FROM support WHERE story=3")
            .first("device_hash")) === next,
    ).toBe(true);
    expect(
        (
            await request(jar, start + "/select", {
                kind: "comment",
                item: comment,
            })
        ).status,
    ).toBe(404);
    const previous = await select(current);
    await db
        .prepare(
            "UPDATE ownership SET credential_version=credential_version+1 WHERE story=1",
        )
        .run();
    expect((await confirm(current, previous)).status).toBe(404);
    const code = await select(current);
    await request(current, start, { email, password: token() });
    expect((await confirm(current, code)).status).toBe(404);
    expect(
        await db
            .prepare("SELECT legacy_owner FROM ownership WHERE story=1")
            .first("legacy_owner"),
    ).toBe(owner);
});
