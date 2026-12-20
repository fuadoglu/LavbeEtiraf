import { expect, test } from "vitest";
import { commands } from "../src/operations";
import { lab, now } from "./lab";
test("10 rounds × 20 concurrent calls per operation with duplicates and rollback", async () => {
    const { mf, db } = await lab();
    try {
        const cmd = commands(db);
        const race = (f: (i: number) => Promise<unknown>) =>
            Promise.all(Array.from({ length: 20 }, (_, i) => f(i)));
        const scalar = (q: string) => db.prepare(q).first("n");
        for (let r = 1; r <= 10; r++) {
            const id = r * 2 - 1,
                day = "day" + r;
            const seed = (key: number, state: string) =>
                db
                    .prepare(
                        "INSERT INTO stories(id,public_id,status,approved,published_at,locale,category_key,title,body,folded_title,folded_body,content_hash) VALUES(?,?,?,?,?,'az','family','t','b','t','b','h')",
                    )
                    .bind(
                        key,
                        "p" + key,
                        state,
                        Number(state === "scheduled"),
                        now,
                    );
            await db.batch([
                seed(id, "pending"),
                seed(id + 1, "scheduled"),
                db.prepare("INSERT INTO wallets VALUES(?,9)").bind(day),
            ]);
            await race(() => cmd.approve(id, 1, now));
            await race(() => cmd.publish(id + 1, now));
            await race(() => cmd.react(id, "same", now));
            await race(() => cmd.reserve(day, day + "-repeat", 2));
            await race((i) => cmd.reserve(day, day + "-" + i, 2));
            await race(() => cmd.receive("public", "p" + id + ":2"));
            expect(
                await scalar(
                    "SELECT count(*) n FROM stories WHERE version=2 AND status='public' AND approved=1 AND ever_public=1",
                ),
            ).toBe(r * 2);
            expect(await scalar("SELECT count(*) n FROM effects")).toBe(r * 2);
            expect(
                await scalar(
                    "SELECT count(*) n FROM effects WHERE delivered=1",
                ),
            ).toBe(r);
            expect(await scalar("SELECT count(*) n FROM receipt")).toBe(r);
            expect(await scalar("SELECT count(*) n FROM reactions")).toBe(r);
            expect(await scalar("SELECT count(*) n FROM reservations")).toBe(
                4 * r,
            );
            expect(
                await scalar(
                    "SELECT count(*) n FROM wallets WHERE remaining=1",
                ),
            ).toBe(r);
        }
        await expect(
            db.batch([
                db.prepare(
                    "UPDATE stories SET status='withdrawn',version=3 WHERE id=1",
                ),
                db.prepare("UPDATE wallets SET remaining=-1"),
            ]),
        ).rejects.toThrow();
        expect(
            await scalar(
                "SELECT count(*) n FROM stories WHERE status='withdrawn'",
            ),
        ).toBe(0);
        expect(
            await scalar(
                "SELECT count(*) n FROM effects WHERE kind='withdrawn'",
            ),
        ).toBe(0);
    } finally {
        await mf.dispose();
    }
});
