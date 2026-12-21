// Aggregate detached results. Does not depend on Lighthouse or connect to a browser.
// Usage: node bench/lighthouse-report.mjs <before-directory> <after-directory>
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

const report = (root) => {
    const read = (name) =>
        JSON.parse(readFileSync(join(root, name + ".json"), "utf8"));
    const audit = read("baseline"),
        probe = read("attribution"),
        faces = read("fonts");
    assert.equal(audit.runs, 5);
    assert.equal(audit.external_requests, 0);
    assert.equal(audit.failed_requests, 0);
    assert.equal(Object.keys(audit.pages).length, 15);
    for (const key of ["worker_sha256", "fixture_sha256", "transport"]) {
        assert.equal(audit.metadata[key], probe.metadata[key]);
        assert.equal(audit.metadata[key], faces.metadata[key]);
    }
    assert.equal(probe.metadata.assets_sha256, faces.metadata.assets_sha256);
    if (audit.metadata.assets_sha256)
        assert.equal(
            audit.metadata.assets_sha256,
            probe.metadata.assets_sha256,
        );
    let control;
    if (existsSync(join(root, "control.json"))) {
        const extra = read("control");
        assert.deepEqual(extra.profile, audit.profile);
        assert.deepEqual(extra.metadata, probe.metadata);
        assert.equal(extra.runs, 3);
        assert.equal(extra.failed_requests, 0);
        assert.equal(extra.external_requests, 0);
        assert.deepEqual(Object.keys(extra.pages), [
            "az/feed",
            "az/category",
            "az/story",
            "en/feed",
        ]);
        control = { runs_per_group: 3, pages: extra.pages };
    }
    return { audit, probe, faces, control };
};
const [before, after] = process.argv.slice(2).map(report);
assert.deepEqual(before.audit.profile, after.audit.profile);
assert.deepEqual(before.audit.targets, after.audit.targets);
assert.deepEqual(
    before.audit.metadata.fixture_sha256,
    after.audit.metadata.fixture_sha256,
);
assert.equal(before.audit.metadata.transport, after.audit.metadata.transport);

const pages = Object.keys(before.audit.pages);
const scenarios = {
    before: before.audit,
    after: after.audit,
};
const round = (n) => Math.round(n * 100000) / 100000;
const metrics = ["performance", "lcp_ms", "cls", "tbt_ms"];
const comparison = Object.fromEntries(
    pages.map((page) => {
        const old = before.audit.pages[page],
            cur = after.audit.pages[page];
        for (const stage of [before, after]) {
            assert(stage.probe.probe.pages[page]);
            assert(stage.faces.fonts.pages[page]);
        }
        const change = (row) =>
            Object.fromEntries(
                metrics.map((name) => [
                    name,
                    round(cur[row][name] - old[row][name]),
                ]),
            );
        return [
            page,
            { median_change: change("median"), worst_change: change("worst") },
        ];
    }),
);
const counts = {};
for (const [label, scenario] of Object.entries(scenarios)) {
    const measure = (key) => {
        const scores = pages.map((k) => scenario.pages[k][key].performance);
        const lcp = pages.map((k) => scenario.pages[k][key].lcp_ms);
        const cls = pages.map((k) => scenario.pages[k][key].cls);
        return {
            page_groups_meeting_all_targets: pages.filter(
                (p) => scenario.pages[p].misses[key].length === 0,
            ).length,
            low_score: Math.min(...scores),
            peak_lcp_ms: Math.max(...lcp),
            peak_cls: Math.max(...cls),
            missed_by_target: Object.fromEntries(
                Object.keys(scenario.targets).map((name) => [
                    name,
                    pages.filter((k) =>
                        scenario.pages[k].misses[key].includes(name),
                    ),
                ]),
            ),
        };
    };
    counts[label] = { median: measure("median"), worst: measure("worst") };
}
function evidence(input) {
    return {
        metadata: input.probe.metadata,
        pages: input.audit.pages,
        control: input.control,
        attribution: input.probe.probe,
        glyphs: input.faces.fonts,
    };
}
console.log(
    JSON.stringify(
        {
            kind: "Synthetic Miniflare mobile lab, not field data",
            profile: before.audit.profile,
            runs_per_page_per_build: 5,
            targets: before.audit.targets,
            counts,
            comparison,
            before: evidence(before),
            after: evidence(after),
            limitations: [
                "HTTP/1.1 loopback with synthetic gzip text transport. No CDN, provider scripts, production data or field p75.",
                "The ad probe fills and clears a reserved 100 px synthetic unit in the viewport after initial layout. It is not an ad delivery test.",
                "Font and dynamic shifts are separate controlled probes, not additive Lighthouse scores. Glyph checks are unthrottled.",
                "Concurrent host work can inflate TBT. A separate control never replaces any sample in the primary run.",
            ],
        },
        null,
        2,
    ),
);
