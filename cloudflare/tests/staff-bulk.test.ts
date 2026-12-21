import { afterEach, beforeEach, expect, test } from "vitest";
import { parseHTML } from "linkedom";
import { html } from "hono/html";
import {
    distributePairs,
    distributeLengths,
    planCopy,
} from "../../resources/js/bulk-plan.js";
import {
    staffFixture,
    staffPath,
    staffBrowser,
    codeFor,
} from "./staff-fixture";
import { lab, origin } from "./lab";
import catalog from "../.generated/catalog.json";
import asset from "../.generated/assets.json";

const form = staffPath + "/bulk-write",
    preview = form + "/preview",
    publish = form + "/publish";
const header = "locale,category,title,body";
const detailed = "locale,category,subtopic,title,body";
const row = "en,family,Synthetic title,Synthetic first text";
const direct = {
    import_mode: "direct",
    age_confirmed: "1",
    csv: header + "\n" + row,
};
const planned = {
    "languages[]": "en",
    "topics[]": "family",
    total: "1",
    age_confirmed: "1",
    import_mode: "planned",
};
let env: Awaited<ReturnType<typeof lab>>;
type Actor = Awaited<ReturnType<typeof staffFixture>>;
beforeEach(async () => {
    env = await lab();
});
afterEach(async () => {
    await env?.mf.dispose();
});
const count = (table: string) =>
    env.db.prepare("SELECT count(*) n FROM " + table).first<number>("n");
const doc = async (r: { text: () => Promise<string> }) =>
    parseHTML(await r.text()).document;
async function token(r: { status: number; text: () => Promise<string> }) {
    expect(r.status).toBe(200);
    const value = (await doc(r))
        .querySelector('[name="preview"]')
        ?.getAttribute("value");
    expect(!!value && value.length === 101).toBe(true);
    return value!;
}
async function upload(actor: Actor, fields: [string, string | Blob][]) {
    const body = new FormData();
    body.set("_token", actor.jar["__Host-lavbe-csrf"]!);
    for (const [k, v] of fields) body.append(k, v);
    // Serialize with a matching boundary before handing the request to
    // Miniflare's separate undici implementation.
    const encoded = new Request(origin + preview, { method: "POST", body });
    return env.mf.dispatchFetch(origin + preview, {
        method: "POST",
        body: new Uint8Array(await encoded.arrayBuffer()),
        redirect: "manual",
        headers: {
            "Content-Type": encoded.headers.get("content-type")!,
            Origin: origin,
            Cookie: Object.entries(actor.jar)
                .map(([k, v]) => k + "=" + v)
                .join("; "),
        },
    });
}
test("all localized default prompts and examples match the browser planner without a network call", async () => {
    const actor = await staffFixture(env);
    for (const l of catalog.languages) {
        const r = await actor.request(
            "/" + l.segment + "/moderation/bulk-write",
        );
        expect(r.status).toBe(200);
        expect(r.headers.get("cache-control")).toContain("no-store");
        expect(r.headers.get("x-robots-tag")).toContain("noindex");
        const page = await doc(r);
        expect(page.querySelector("h1")?.textContent).toBe(
            l.moderation.bulk_title,
        );
        expect(
            !!page.querySelector(
                'script[type="module"][src="' + asset.bulk + '"]',
            ),
        ).toBe(true);
        const config = JSON.parse(
            page.querySelector("[data-bulk-config]")!.textContent!,
        );
        const count = catalog.bulk.max_rows;
        const pairs = distributePairs([l.segment], ["family"], count);
        const labels = config.bands.map(
            ([a, b]: number[], i: number) =>
                config.bandNames[i] + " (" + a + "–" + b + ")",
        );
        const copy = planCopy(
            config,
            ["family"],
            pairs,
            count,
            distributeLengths(count, config.bands),
            labels,
        );
        // linkedom preserves HTML entities inside textarea textContent.
        expect(
            page.querySelector("[data-bulk-prompt]")?.textContent ===
                String(html`${copy.prompt}`),
            l.code,
        ).toBe(true);
        expect(
            page.querySelector("[data-csv-example] code")?.textContent ===
                copy.example,
        ).toBe(true);
        expect(config.languages[l.segment].name).toBe(l.native);
    }
    expect(await count("staff_bulk_previews")).toBe(0);
});
test("plan refresh supports multiple languages, subtopics, automatic slots, exact distribution and editor skips", async () => {
    const actor = await staffFixture(env, {
        admin: false,
        locales: ["en", "pt-BR"],
    });
    const fields: [string, string][] = [
        ["languages[]", "pt-br"],
        ["languages[]", "en"],
        ["topics[]", "family"],
        ["topics[]", "friends"],
        ["subtopics[family][]", "mother"],
        ["total", "5"],
    ];
    const r = await upload(actor, [...fields, ["intent", "plan"]]);
    expect(r.status).toBe(200);
    const output = await doc(r);
    expect(output.querySelectorAll('[name="languages[]"]')).toHaveLength(2);
    const prompt = output.querySelector("[data-bulk-prompt]")?.textContent;
    expect(prompt).toContain(detailed);
    expect(prompt).toContain(" (mother) — 2");
    expect(prompt).toContain("(pt-br)");
    expect(prompt).toContain("(friends)");
    expect(prompt).not.toMatch(
        /:(?:count|header|title_limit|body_limit)|\{(?:lengths|topics|pairs)\}/,
    );
    expect(await count("staff_bulk_previews")).toBe(0);
    const csv = [
        detailed,
        "en,family,mother,A,First body",
        "en,family,mother,B,Second body",
        "en,friends,,C,Third body",
        "pt-BR,family,mother,D,Fourth body",
        "pt-br,friends,,E,Fifth body",
    ].join("\n");
    const data: [string, string][] = [
        ...fields,
        ["import_mode", "planned"],
        ["age_confirmed", "1"],
    ];
    expect(
        (
            await upload(actor, [
                ...data,
                ["csv", csv.replace("en,friends,,C", "en,family,,C")],
            ])
        ).status,
    ).toBe(422);
    const old = await token(await upload(actor, [...data, ["csv", csv]]));
    const edit = await actor.request(publish, { preview: old, intent: "edit" });
    const page = await doc(edit);
    expect(page.querySelectorAll('textarea[name^="records["]')).toHaveLength(5);
    expect((await actor.request(publish, { preview: old })).status).toBe(422);
    const next = await token(
        await actor.request(preview, {
            ...planned,
            total: "2",
            header,
            "records[0]": row,
            "records[1]": "zz,wrong,ignored,bad",
            "skip[]": "1",
        }),
    );
    expect((await actor.request(publish, { preview: next })).status).toBe(201);
    expect(await count("stories")).toBe(1);
});
test("malformed, oversized and unauthorized CSV never create a preview", async () => {
    const actor = await staffFixture(env, { admin: false, locales: ["en"] });
    const inputs = [
        { csv: direct.csv },
        { ...direct, csv: header + '\nen,family,A,"unfinished' },
        { ...direct, csv: header + "\npt-br,family,X,Y" },
        { ...direct, csv: detailed + "\nen,family,wrong,Z,Y" },
        { ...direct, csv: header + "\nen,__proto__,X,Y" },
        {
            ...direct,
            csv:
                header +
                "\nen,family,Title," +
                "x".repeat(catalog.languages[0]!.write.bodyLimit + 1),
        },
        {
            ...direct,
            csv: [header, ...Array(catalog.bulk.max_rows + 1).fill(row)].join(
                "\n",
            ),
        },
        {
            ...planned,
            total: "2",
            csv: direct.csv + "\nen,family,Other title,Synthetic   first text",
        },
    ];
    for (const data of inputs)
        expect((await actor.request(preview, data)).status).toBe(422);
    expect((await actor.request(preview, direct)).status).toBe(429);
    expect(await count("staff_bulk_previews")).toBe(0);
});
test("a second authenticated browser for the same actor cannot submit the first browser's signed preview", async () => {
    const actor = await staffFixture(env);
    const key = await token(await actor.request(preview, direct));
    const second = staffBrowser(env);
    const login = staffPath + "/login";
    await second.request(login);
    await second.request(login, {
        email: actor.email,
        password: actor.password,
    });
    await second.request(staffPath + "/mfa/verify", {
        code: codeFor(actor.secret, 1),
    });
    expect((await second.request(form)).status).toBe(200);
    expect((await second.request(publish, { preview: key })).status).toBe(422);
    expect(await count("stories")).toBe(0);
    expect((await actor.request(publish, { preview: key })).status).toBe(201);
});
test("UTF-8 BOM upload, multiline escaped values, canonical locale, permission checks, CSRF and encrypted previews", async () => {
    const actor = await staffFixture(env);
    const csv =
        "\uFEFF" +
        detailed +
        ',author\r\npt-BR,family,mother,"<script>test</script>","First ""quote"", line\r\nsecond line",Synthetic author';
    const blob = new Blob([csv], { type: "text/csv" });
    for (const values of [
        [["csv_file", new Blob([new Uint8Array([0xff, 0xff])])]],
        [
            ["csv_file", blob],
            ["csv", direct.csv],
        ],
        [["csv_file", new Blob(["x".repeat(catalog.bulk.max_bytes + 1)])]],
    ] as [string, string | Blob][][])
        expect(
            (await upload(actor, [...values, ["age_confirmed", "1"]])).status,
        ).toBe(422);
    const r = await upload(actor, [
        ["csv_file", blob],
        ["age_confirmed", "1"],
    ]);
    expect(r.status).toBe(200);
    const page = await doc(r),
        key = page.querySelector('[name="preview"]')!.getAttribute("value")!;
    expect(page.querySelector("article script")).toBeNull();
    expect(page.querySelector("article h2")?.textContent).toBe(
        "<script>test</script>",
    );
    const stored = await env.db
        .prepare("SELECT payload FROM staff_bulk_previews")
        .first<string>("payload");
    expect(
        !!stored &&
            !stored.includes("Synthetic author") &&
            !stored.includes("quote"),
    ).toBe(true);
    expect(
        (await actor.request(publish, { preview: key, _token: "wrong" }))
            .status,
    ).toBe(403);
    expect(
        (await actor.request(publish, { preview: key.slice(0, -1) + "X" }))
            .status,
    ).toBe(422);
    const other = await staffFixture(env);
    expect((await other.request(publish, { preview: key })).status).toBe(422);
    expect(
        (
            await actor.request("/pt-br/moderation/bulk-write/publish", {
                preview: key,
            })
        ).status,
    ).toBe(422);
    expect(await count("stories")).toBe(0);
    expect((await actor.request(publish, { preview: key })).status).toBe(201);
    const story = await env.db
        .prepare("SELECT locale,subtopic,author_display_name,body FROM stories")
        .first();
    expect(story?.locale).toBe("pt-BR");
    expect(story?.subtopic).toBe("mother");
    expect(story?.author_display_name).toBe("Synthetic author");
    expect(story?.body).toBe('First "quote", line\r\nsecond line');
});
test("locked sample bodies cannot be published after retitling or mixing with synthetic values", async () => {
    const actor = await staffFixture(env);
    const sample = catalog.languages.find((l) => l.code === "en")!.bulkGuide
        .sample_body;
    const csv =
        direct.csv +
        '\nen,family,Retitled,"' +
        sample.replaceAll('"', '""') +
        ' · Changed #3"';
    const key = await token(await actor.request(preview, { ...direct, csv }));
    expect((await actor.request(publish, { preview: key })).status).toBe(422);
    expect(await count("stories")).toBe(0);
    expect(await count("staff_bulk_receipts")).toBe(0);
});

test("the full limit publishes exactly once under replay with one revision, unique alias and audit per row", async () => {
    const actor = await staffFixture(env);
    const n = catalog.bulk.max_rows;
    const csv = [
        header,
        ...Array.from(
            { length: n },
            (_, i) =>
                "en,family,Synthetic " +
                i +
                ",Body " +
                i +
                " " +
                "🟣".repeat(catalog.languages[0]!.write.bodyLimit - 10),
        ),
    ].join("\n");
    const key = await token(
        await upload(actor, [
            ["age_confirmed", "1"],
            ["csv_file", new Blob([csv])],
        ]),
    );
    const results = await Promise.all([
        actor.request(publish, { preview: key }),
        actor.request(publish, { preview: key }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 201]);
    for (const r of results)
        expect(
            (await doc(r)).querySelectorAll(".workspace-published-links a"),
        ).toHaveLength(n);
    for (const table of ["staff_bulk_rows", "stories", "write_revisions"])
        expect(await count(table)).toBe(n);
    expect(await count("staff_bulk_receipts")).toBe(1);
    expect(await count("staff_audit WHERE action='bulk_publish'")).toBe(1);
    expect(await count("staff_audit WHERE action='approve'")).toBe(n);
    expect(
        await count(
            "stories WHERE approved=1 AND status='public' AND ad_decision='pending' AND public_revision=1",
        ),
    ).toBe(n);
    expect(
        await env.db
            .prepare("SELECT count(DISTINCT author_alias) n FROM stories")
            .first("n"),
    ).toBe(n);
    expect(await count("ownership")).toBe(0);
});
test("concurrent independent batches converge on one original, only an administrator may reprint and no hidden story can return", async () => {
    const admin = await staffFixture(env),
        mod = await staffFixture(env, { admin: false });
    const another = {
        ...direct,
        csv: header + "\nen,friends,Other title,Synthetic   first text",
    };
    const [k1, k2] = await Promise.all([
        token(await admin.request(preview, direct)),
        token(await mod.request(preview, another)),
    ]);
    const submitted = await Promise.all([
        admin.request(publish, { preview: k1 }),
        mod.request(publish, { preview: k2 }),
    ]);
    expect(submitted.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(await count("staff_bulk_rows WHERE original=1")).toBe(1);
    const confirmation = {
        confirm_reprint: "1",
        reprint_reason: "topic_edition",
    };
    const modKey = await token(await mod.request(preview, direct));
    expect(
        (await mod.request(publish, { preview: modKey, ...confirmation }))
            .status,
    ).toBe(404);
    const key = await token(await admin.request(preview, another));
    expect(
        (await admin.request(publish, { preview: key, confirm_reprint: "1" }))
            .status,
    ).toBe(422);
    expect(
        (await admin.request(publish, { preview: key, ...confirmation }))
            .status,
    ).toBe(201);
    expect(await count("staff_bulk_rows WHERE original IS NULL")).toBe(1);
    expect(
        await count("staff_bulk_receipts WHERE reason='topic_edition'"),
    ).toBe(1);
    const again = await token(await admin.request(preview, direct));
    await env.db.prepare("UPDATE stories SET status='hidden' WHERE id=1").run();
    const result = await admin.request(publish, {
        preview: again,
        ...confirmation,
    });
    expect(result.status).toBe(200);
    expect(
        (await doc(result)).querySelectorAll(".workspace-published-links a"),
    ).toHaveLength(0);
    expect(await count("stories")).toBe(2);
    const replay = await admin.request(publish, { preview: k1 });
    expect(
        (await doc(replay)).querySelectorAll(".workspace-published-links a"),
    ).toHaveLength(0);
});
test("direct duplicates within an upload are skipped, and superseded revisions never qualify for a reprint", async () => {
    const actor = await staffFixture(env);
    const key = await token(
        await actor.request(preview, {
            ...direct,
            csv: direct.csv + "\nen,family,Other title,Synthetic\tfirst text",
        }),
    );
    expect((await actor.request(publish, { preview: key })).status).toBe(201);
    expect(await count("stories")).toBe(1);
    await env.db
        .prepare("UPDATE stories SET public_revision=2,version=2")
        .run();
    const r = await actor.request(preview, direct);
    const page = await doc(r);
    expect(page.querySelector('[name="confirm_reprint"]')).toBeNull();
    const later = page
        .querySelector('[name="preview"]')!
        .getAttribute("value")!;
    await env.db
        .prepare("UPDATE stories SET public_revision=1,version=3")
        .run();
    expect(
        (
            await actor.request(publish, {
                preview: later,
                confirm_reprint: "1",
                reprint_reason: "authorized_reissue",
            })
        ).status,
    ).toBe(200);
    expect(await count("stories")).toBe(1);
});
test("expiry, encrypted payload substitution, and revoked secondary language all fail without a partial receipt", async () => {
    const actor = await staffFixture(env, {
        admin: false,
        locales: ["en", "az"],
    });
    const key = await token(await actor.request(preview, direct));
    const mixed = await token(
        await actor.request(preview, {
            ...direct,
            csv: direct.csv + "\naz,family,Title,Another synthetic body",
        }),
    );
    await env.db
        .prepare(
            "UPDATE staff_bulk_previews SET payload=(SELECT payload FROM staff_bulk_previews WHERE id=?) WHERE id=?",
        )
        .bind(mixed.slice(0, 36), key.slice(0, 36))
        .run();
    expect((await actor.request(publish, { preview: key })).status).toBe(422);
    const expired = await token(await actor.request(preview, direct));
    await env.db
        .prepare(
            "UPDATE staff_bulk_previews SET expires=unixepoch() WHERE id=?",
        )
        .bind(expired.slice(0, 36))
        .run();
    expect((await actor.request(publish, { preview: expired })).status).toBe(
        422,
    );
    await env.db
        .prepare(
            "UPDATE staff_grants SET active=0,revoked_at=unixepoch() WHERE locale='az'",
        )
        .run();
    expect((await actor.request(publish, { preview: mixed })).status).toBe(404);
    for (const table of ["staff_bulk_receipts", "staff_bulk_rows", "stories"])
        expect(await count(table)).toBe(0);
});
test("D1 rolls back all rows and effects on failure, preserving an authenticated retry", async () => {
    const actor = await staffFixture(env);
    const key = await token(
        await actor.request(preview, {
            ...direct,
            csv: direct.csv + "\nen,family,Two,Two bodies",
        }),
    );
    await env.db
        .prepare(
            "CREATE TRIGGER fail_second BEFORE INSERT ON staff_bulk_rows WHEN new.ordinal=1 BEGIN SELECT RAISE(ABORT,'synthetic failure'); END",
        )
        .run();
    const r = await actor.request(publish, { preview: key });
    expect(r.status).toBe(503);
    expect((await r.text()).includes("synthetic failure")).toBe(false);
    for (const table of [
        "staff_bulk_receipts",
        "staff_bulk_rows",
        "stories",
        "write_revisions",
        "staff_audit WHERE action IN ('bulk_publish','approve')",
    ])
        expect(await count(table)).toBe(0);
    await env.db.prepare("DROP TRIGGER fail_second").run();
    expect((await actor.request(publish, { preview: key })).status).toBe(201);
    expect(await count("stories")).toBe(2);
});
test("hard MFA expiry preserves only the requested preview after session rotation without auto-publishing", async () => {
    const actor = await staffFixture(env);
    const key = await token(await actor.request(preview, direct));
    await token(
        await actor.request(preview, {
            ...direct,
            csv: header + "\nen,family,Other,Second body",
        }),
    );
    const before = await env.db
        .prepare("SELECT expires FROM staff_bulk_previews WHERE id=?")
        .bind(key.slice(0, 36))
        .first("expires");
    await env.db
        .prepare("UPDATE staff_sessions SET mfa_until=unixepoch()")
        .run();
    const r = await actor.request(publish, { preview: key });
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe(staffPath + "/mfa/challenge");
    const next = await actor.request(staffPath + "/mfa/verify", {
        code: codeFor(actor.secret, 1),
    });
    expect(next.headers.get("location")).toBe(form);
    const restored = await token(await actor.request(form));
    expect(restored === key).toBe(true);
    const after = await env.db
        .prepare(
            "SELECT expires,session_hash FROM staff_bulk_previews WHERE id=?",
        )
        .bind(key.slice(0, 36))
        .first();
    expect(after?.expires).toBe(before);
    expect(after?.session_hash !== actor.session).toBe(true);
    expect(await count("stories")).toBe(0);
    expect((await actor.request(publish, { preview: restored })).status).toBe(
        201,
    );
    await actor.request(staffPath + "/logout", {});
    expect(await count("staff_bulk_previews")).toBe(0);
});
