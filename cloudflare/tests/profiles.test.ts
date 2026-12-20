import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

test("lab and example profiles cannot share resources, claim the scheduler or accidentally publish", () => {
    const lab = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
    const template = JSON.parse(
        readFileSync("wrangler.environments.example.json", "utf8"),
    );
    expect(Object.keys(template.env).sort()).toEqual(["production", "staging"]);
    expect(template).not.toHaveProperty("d1_databases");
    expect(template).not.toHaveProperty("queues");
    const queues = new Set<string>(),
        dbs = new Set<string>(),
        names = new Set<string>();
    for (const [name, profile] of Object.entries({
        local: lab,
        ...template.env,
    }) as [string, typeof lab][]) {
        expect(profile.workers_dev).toBe(false);
        expect(profile.preview_urls).toBe(false);
        expect(profile.routes ?? []).toEqual([]);
        expect(profile.vars.INDEX_HEADER_MODE).toBe("private");
        expect(Object.keys(profile.vars).sort()).toEqual(
            name === "local"
                ? ["CACHE_NAMESPACE", "INDEX_HEADER_MODE"]
                : ["CACHE_NAMESPACE", "INDEX_HEADER_MODE", "SCHEDULER_OWNER"],
        );
        expect(profile.d1_databases).toHaveLength(1);
        const db = profile.d1_databases[0];
        expect(db.binding).toBe("DB");
        expect(db.database_id).toBe(
            name === "local" ? "local-only" : "<" + name + "-database-id>",
        );
        dbs.add(db.database_name);
        names.add(profile.vars.CACHE_NAMESPACE);
        if (name === "local") {
            expect(profile.queues).toBeUndefined();
            expect(profile.triggers.crons).toEqual(["* * * * *"]);
            continue;
        }
        expect(profile.triggers.crons).toEqual([]);
        expect(profile.vars.SCHEDULER_OWNER).toBe("legacy");
        const { producers, consumers } = profile.queues;
        expect(producers).toHaveLength(1);
        expect(consumers).toHaveLength(1);
        expect(producers[0].queue).toBe(consumers[0].queue);
        expect(consumers[0].queue).toBe("lavbe-" + name + "-jobs");
        expect(consumers[0].dead_letter_queue).toBe("lavbe-" + name + "-dead");
        queues.add(consumers[0].queue);
        queues.add(consumers[0].dead_letter_queue);
    }
    expect(queues.size).toBe(4);
    expect(dbs.size).toBe(3);
    expect(names.size).toBe(3);
});
