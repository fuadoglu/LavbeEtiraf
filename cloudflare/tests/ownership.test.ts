import { test, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { lab, origin } from "./lab";
const token = () => randomBytes(32).toString("base64url");
const rows = [1, 2, 3].map((i) => ({
    public_id: "00000000-0000-4000-8000-00000000000" + i,
    locale: "az",
    category_key: "family",
    subtopic: "mother",
    status: "public",
    published_at: "2026-12-10 00:00:00",
    title: "Title " + i,
    body: "Body " + i,
}));
test("Laravel cookie recognition, device boundaries, recovery rotation, revocation and withdrawal", async () => {
    const key = "base64:" + randomBytes(32).toString("base64");
    const { mf, db } = await lab(rows, true, key);
    try {
        const secrets = rows.map((r) => {
            const name = "lavbe_owner_" + r.public_id,
                recovery = token();
            const input = JSON.stringify({
                key,
                values: { [name]: token(), lavbe_device: token(), recovery },
            });
            const out = JSON.parse(
                execFileSync("php", ["scripts/owner.php"], {
                    input,
                    encoding: "utf8",
                }),
            );
            return {
                owner: name + "=" + encodeURIComponent(out[name].cookie),
                device:
                    "lavbe_device=" +
                    encodeURIComponent(out.lavbe_device.cookie),
                recovery,
                out,
                name,
            };
        });
        for (const [i, s] of secrets.entries())
            await db
                .prepare(
                    "INSERT INTO ownership(story,owner_hash,device_hash,recovery_hash) VALUES (?,?,?,?)",
                )
                .bind(
                    i + 1,
                    s.out[s.name].hash,
                    s.out.lavbe_device.hash,
                    s.out.recovery.hash,
                )
                .run();
        const url = (i: number) => origin + "/az/my/" + rows[i].public_id;
        const session = async () => {
            const r = await mf.dispatchFetch(url(0) + "/recover");
            expect(r.status).toBe(200);
            const cookie = r.headers.get("set-cookie")!;
            for (const flag of [
                "HttpOnly",
                "SameSite=Strict",
                "Secure",
                "Path=/",
            ])
                expect(cookie.includes(flag)).toBe(true);
            return {
                cookie: cookie.split(";")[0],
                csrf: (await r.text()).match(
                    /name="_token" value="([\w-]+)"/,
                )![1],
            };
        };
        const first = await session(),
            second = await session();
        const action = async (
            i: number,
            s: Awaited<ReturnType<typeof session>>,
            cookie: string,
            recovery?: string,
            from = origin,
        ) => {
            const response = await mf.dispatchFetch(
                url(i) + (recovery ? "/recover" : "/withdraw"),
                {
                    method: "POST",
                    redirect: "manual",
                    headers: {
                        Origin: from,
                        "X-CSRF-Token": s.csrf,
                        Cookie: s.cookie + "; " + cookie,
                        "Content-Type": "application/x-www-form-urlencoded",
                    },
                    body: new URLSearchParams(
                        recovery
                            ? { recovery_code: recovery }
                            : {
                                  confirm_withdraw: "1",
                                  expected_lock_version: "1",
                                  idempotency_key:
                                      randomBytes(16).toString("hex"),
                              },
                    ).toString(),
                },
            );
            expect(response.headers.get("Cache-Control")).toContain("no-store");
            return response;
        };
        const a = secrets[0];
        expect((await action(0, second, "")).status).toBe(404);
        expect((await action(0, second, secrets[1].device)).status).toBe(404);
        expect(
            (
                await action(
                    0,
                    first,
                    a.owner,
                    undefined,
                    "https://example.invalid",
                )
            ).status,
        ).toBe(403);
        expect(
            (await action(0, { ...first, csrf: second.csrf }, a.owner)).status,
        ).toBe(403);
        expect((await action(1, first, secrets[1].owner)).status).toBe(302);
        expect((await action(2, first, secrets[2].device)).status).toBe(302);
        const attempts = await Promise.all(
            Array.from({ length: 5 }, () => action(0, second, "", a.recovery)),
        );
        expect(attempts.map((r) => r.status).sort()).toEqual([
            200, 404, 404, 404, 404,
        ]);
        const winner = attempts.find((r) => r.status === 200)!;
        const replacement = (await winner.text()).match(
            /<code dir="ltr">([\w-]+)<\/code>/,
        )?.[1];
        expect(
            typeof replacement === "string" && replacement !== a.recovery,
        ).toBe(true);
        const fresh = winner.headers.get("set-cookie")!.split(";")[0];
        for (const old of [a.owner, a.device])
            expect((await action(0, first, old)).status).toBe(404);
        expect((await action(0, second, "", a.recovery)).status).toBe(429);
        expect((await action(0, second, fresh)).status).toBe(302);
        expect((await action(0, second, fresh)).status).toBe(409);
        expect(
            (
                await mf.dispatchFetch(
                    origin + "/az/confession/" + rows[0].public_id,
                )
            ).status,
        ).toBe(404);
        expect(
            await db
                .prepare(
                    "SELECT count(*) AS n FROM effects WHERE kind='withdrawn'",
                )
                .first("n"),
        ).toBe(3);
    } finally {
        await mf.dispose();
    }
});
