import { expect, test } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { hash, lab, now, origin } from "./lab";
import catalog from "../.generated/catalog.json";
const token = () => randomBytes(32).toString("base64url");
const story = {
    public_id: randomUUID(),
    locale: "en",
    category_key: "family",
    subtopic: null,
    status: "public",
    title: "Synthetic support record",
    body: "Fixture body",
    published_at: now,
};

test("forgetting a browser revokes private records, pending corrections and participation even when the entire old jar is replayed", async () => {
    const { db, mf } = await lab([story]);
    const sid = token(),
        device = token(),
        csrf = token();
    const stale =
        "__Host-lavbe-session=" +
        sid +
        "; __Host-lavbe-device=" +
        device +
        "; __Host-lavbe-csrf=" +
        csrf;
    const other =
        "__Host-lavbe-session=" + token() + "; __Host-lavbe-csrf=" + csrf;
    const path = "/en/confession/" + story.public_id;
    const comment = randomUUID(),
        reaction = path + "/comments/" + comment + "/reaction";
    const call = (url: string, data?: Record<string, string>, cookie = stale) =>
        mf.dispatchFetch(origin + url, {
            method: data ? "POST" : "GET",
            redirect: "manual",
            headers: {
                Origin: origin,
                Cookie: cookie,
                "Content-Type": "application/x-www-form-urlencoded",
            },
            body: data
                ? new URLSearchParams({ ...data, _token: csrf }).toString()
                : undefined,
        });
    const command = (action: string) => ({
        action,
        idempotency_key: randomBytes(catalog.reader.keyLength / 2).toString(
            "hex",
        ),
    });
    const supported = async (cookie: string) =>
        (
            await (await call("/fr/supported", undefined, cookie)).text()
        ).includes(story.public_id);
    const sidHash = hash("session:" + sid),
        deviceHash = hash("device:" + device);
    const forget = "/de/my/device/forget";
    const scalar = (q: string) => db.prepare(q).first<number>("n");
    try {
        await db.batch([
            db
                .prepare(
                    "INSERT INTO ownership(story,session_hash,owner_hash,device_hash,recovery_hash) VALUES(1,?,?,?,?)",
                )
                .bind(sidHash, hash(token()), deviceHash, hash(token())),
            db
                .prepare(
                    "INSERT INTO reader_comments(story,public_id,author_alias,status,approved,body,published_at,owner_hash,device_hash,owner_cookie_hash) VALUES(1,?,'Synthetic','public',1,'Synthetic comment',?,?,?,?)",
                )
                .bind(comment, now, sidHash, deviceHash, hash(token())),
        ]);
        for (const jar of [stale, other]) {
            expect(
                (await call(path + "/support", command("support"), jar)).status,
            ).toBe(302);
            expect((await call(reaction, command("react"), jar)).status).toBe(
                302,
            );
            expect(await supported(jar)).toBe(true);
        }
        const pending = "Synthetic private correction";
        const bad = await call("/az/write", { body: pending });
        expect(bad.status).toBe(302);
        const validation = bad.headers
            .getSetCookie()
            .find((s) => s.startsWith("__Host-lavbe-write-validation="))
            ?.split(";")[0];
        expect(!!validation).toBe(true);
        const saved = stale + "; " + validation;
        const my = "/en/my/" + story.public_id;
        expect((await call(my)).status).toBe(200);
        await db
            .prepare(
                "CREATE TRIGGER no_rotation BEFORE INSERT ON reader_participants BEGIN SELECT RAISE(ABORT,'Unavailable'); END",
            )
            .run();
        expect((await call(forget, {}, saved)).status).toBe(503);
        expect((await call(my)).status).toBe(200);
        expect(await supported(saved)).toBe(true);
        await db.prepare("DROP TRIGGER no_rotation").run();

        const result = await call(forget, {}, saved);
        expect(result.status).toBe(302);
        expect(result.headers.get("Cache-Control")).toContain("no-store");
        for (const name of [
            "session",
            "device",
            "write-validation",
            "staff",
            "transfer-notice",
            "csrf",
        ]) {
            expect(
                result.headers
                    .getSetCookie()
                    .some((s) => s.startsWith("__Host-lavbe-" + name + "=;")),
            ).toBe(true);
        }
        expect(await supported(saved)).toBe(false);
        expect(await supported(other)).toBe(true);
        expect((await call(my, undefined, saved)).status).toBe(404);
        expect(
            (await call("/en/comment/" + comment, undefined, saved)).status,
        ).toBe(404);
        const form = await call("/az/write", undefined, saved);
        expect(form.status).toBe(200);
        expect((await form.text()).includes(pending)).toBe(false);
        expect(
            (await call(path + "/support", command("unsupport"), saved)).status,
        ).toBe(404);
        expect((await call(reaction, command("unreact"), saved)).status).toBe(
            404,
        );
        expect(await scalar("SELECT active_supports n FROM stories")).toBe(2);
        expect(
            await scalar("SELECT reaction_count n FROM reader_comments"),
        ).toBe(2);
        expect(
            await scalar(
                "SELECT count(*) n FROM ownership WHERE credential_version=2 AND owner_hash IS NULL AND session_hash IS NULL AND device_hash IS NULL",
            ),
        ).toBe(1);
        expect(
            await scalar(
                "SELECT count(*) n FROM reader_comments WHERE credential_version=2 AND owner_hash IS NULL AND owner_cookie_hash IS NULL AND device_hash IS NULL",
            ),
        ).toBe(1);
        for (const query of [
            "support WHERE device_hash=?",
            "support_requests WHERE device_hash=?",
            "reader_comment_reactions WHERE participant=?",
            "reader_reaction_log WHERE participant=?",
        ]) {
            expect(
                await db
                    .prepare("SELECT count(*) n FROM " + query)
                    .bind(sidHash)
                    .first("n"),
            ).toBe(0);
        }
        expect(
            (await call(path + "/support", command("unsupport"), other)).status,
        ).toBe(302);
        expect((await call(reaction, command("unreact"), other)).status).toBe(
            302,
        );
        expect(await scalar("SELECT active_supports n FROM stories")).toBe(1);
        expect(
            await scalar("SELECT reaction_count n FROM reader_comments"),
        ).toBe(1);
    } finally {
        await mf.dispose();
    }
});

test("device aliases accept only a single positive page number", async () => {
    const { mf } = await lab([]);
    try {
        for (const path of ["/en/my", "/en/my/device?section=comments"]) {
            const target = origin + path + (path.includes("?") ? "&" : "?");
            expect((await mf.dispatchFetch(target + "page=1")).status).toBe(200);
            for (const value of [
                "page=1.5",
                "page=1&page=1",
                "page=2&page=1",
                "page[]=1",
                "page=01",
                "page=1e0",
                "page=0",
                "page=-1",
                "page=",
                "page=99999999999999999",
                "page=2",
            ]) {
                expect((await mf.dispatchFetch(target + value)).status, value).toBe(404);
            }
        }
    } finally {
        await mf.dispose();
    }
});
