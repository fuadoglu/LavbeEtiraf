import { writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { lab, origin, now } from "../tests/lab.ts";
import {
    subtopicQuery,
    lang,
    thresholdQuery,
    visible,
    byNewest,
} from "../src/data.ts";
import { filter } from "../src/search.ts";
import catalog from "../.generated/catalog.json";
import assert from "node:assert/strict";

const stories = JSON.parse(
    execFileSync(
        "python3",
        [
            "-B",
            "-c",
            'import sys;sys.path.insert(0,"scripts");from fixtures import stories,json;print(json.dumps(stories()))',
        ],
        { encoding: "utf8" },
    ),
);
const { mf, db } = await lab(stories);
const output = [];
const rnd = (n: number) => Math.round(n * 100) / 100;
const run = async (path: string) => {
    const start = performance.now();
    const res = await mf.dispatchFetch(
        origin + path,
        path.endsWith("/search")
            ? {
                  method: "POST",
                  headers: {
                      "Content-Type": "application/x-www-form-urlencoded",
                  },
                  body: "q=cafe",
              }
            : {},
    );
    assert.equal(res.status, 200);
    await res.arrayBuffer();
    return performance.now() - start;
};
try {
    const first = rnd(await run("/az"));
    for (const [name, path] of [
        ["feed", "/az"],
        ["category", "/az/topics/family"],
        [
            "detail",
            "/az/confession/" +
                stories.find((r) => r.locale === "az").public_id,
        ],
        ["search", "/az/search"],
    ]) {
        const samples = [];
        for (let i = 0; i < 40; i++) samples.push(await run(path));
        const peak = await Promise.all(
            Array.from({ length: 20 }, () => run(path)),
        );
        const percentile = (a: number[], p: number) =>
            rnd(a.sort((x, y) => x - y)[Math.ceil(a.length * p) - 1]);
        const cat = name === "category",
            term = filter("cafe", "az", true);
        const queries =
            name === "detail"
                ? [
                      db
                          .prepare(
                              "SELECT * FROM stories WHERE locale=? AND public_id=? AND ((" +
                                  visible +
                                  ") OR (status='deleted' AND ever_public=1))",
                          )
                          .bind("az", path.split("/").pop(), now),
                  ]
                : name === "search"
                  ? [
                        db
                            .prepare(
                                "SELECT * FROM stories WHERE locale=? AND " +
                                    visible +
                                    term.sql +
                                    byNewest,
                            )
                            .bind("az", now, ...term.args, catalog.size, 0),
                    ]
                  : [
                        thresholdQuery(db, now, cat ? "family" : undefined),
                        db
                            .prepare(
                                "SELECT * FROM stories WHERE locale=? AND " +
                                    visible +
                                    (cat ? " AND category_key=?" : "") +
                                    byNewest,
                            )
                            .bind(
                                "az",
                                now,
                                ...(cat ? ["family"] : []),
                                catalog.size + 1,
                                0,
                            ),
                    ];
        if (cat) queries.push(subtopicQuery(db, now, lang("az")!, "family")!);
        const reads = (await db.batch(queries)).reduce(
            (sum, r) => sum + r.meta.rows_read,
            0,
        );
        output.push({
            name,
            queries: queries.length,
            reads,
            p50: percentile(samples, 0.5),
            p95: percentile(samples, 0.95),
            peakP95: percentile(peak, 0.95),
        });
    }
    writeFileSync(
        ".generated/load.json",
        JSON.stringify({ first, output }, null, 2) + "\n",
    );
    console.table(output);
} finally {
    await mf.dispose();
}
