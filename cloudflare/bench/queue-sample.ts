// Disposable local D1 only. Aggregate counters, never SQL, arguments or results.
import { writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { lab, now } from "../tests/lab.ts";
import { epoch, sqlTime } from "../src/staff-calendar.ts";
import { scheduled } from "../src/scheduler.ts";

async function sample(discovery: boolean) {
    const key = "base64:" + randomBytes(32).toString("base64");
    const { db, mf } = await lab([], true, key);
    try {
        type Point = { calls: number; reads: number; writes: number };
        const output: Point[] = [];
        let current: Point;
        const raw = new WeakMap<object, any>();
        function count(result: any) {
            for (const row of Array.isArray(result) ? result : [result]) {
                current.reads += row.meta.rows_read;
                current.writes += row.meta.rows_written;
            }
            current.calls++;
            return result;
        }
        function stmt(s: any): any {
            const wrapper = {
                bind: (...args: unknown[]) => stmt(s.bind(...args)),
                all: async () => count(await s.all()),
                first: async (k?: string) => {
                    const row = count(await s.all()).results[0];
                    return row ? (k ? row[k] : row) : null;
                },
                run: async () => count(await s.run()),
            };
            raw.set(wrapper, s);
            return wrapper;
        }
        const DB = {
            prepare: (q: string) => stmt(db.prepare(q)),
            batch: async (batch: object[]) =>
                count(await db.batch(batch.map((s) => raw.get(s)))),
        } as D1Database;
        for (let i = 0; i < 1440; i++) {
            current = { calls: 0, reads: 0, writes: 0 };
            const ms = epoch(now) + i * 60000,
                time = sqlTime(ms);
            await scheduled(
                { cron: "* * * * *", scheduledTime: ms },
                {
                    DB,
                    CLOCK: time,
                    LAB: "synthetic",
                    TEST_KEY: key,
                    SCHEDULER_OWNER: "worker-lab",
                    ...(discovery
                        ? { DISCOVERY_JOBS: "synthetic", ALERT_SINK: "local" }
                        : {}),
                },
            );
            output.push(current);
        }
        const missed = await db
            .prepare("SELECT count(*) n FROM job_queue WHERE state!='done'")
            .first<number>("n");
        if (
            missed !== 0 ||
            output.some((r) => !Number.isFinite(r.writes + r.reads + r.calls))
        )
            throw Error("Unverified queue sample");
        const metric = (k: keyof Point) => ({
            per_day: output.reduce((n, row) => n + row[k], 0),
            max_per_tick: Math.max(...output.map((r) => r[k])),
        });
        return {
            discovery,
            ticks: output.length,
            calls: metric("calls"),
            reads: metric("reads"),
            writes: metric("writes"),
        };
    } finally {
        await mf.dispose();
    }
}
const result = [await sample(false), await sample(true)];
writeFileSync(
    ".generated/queue-sample.json",
    JSON.stringify(result, null, 2) + "\n",
);
console.log(JSON.stringify(result));
