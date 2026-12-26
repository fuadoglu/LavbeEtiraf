import { afterEach, beforeEach, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { parseHTML } from "linkedom";
import catalog from "../.generated/catalog.json";
import { indexNowSummary } from "../src/staff-growth";
import { staffPath, staffFixture, staffBrowser } from "./staff-fixture";
import { hash, lab, now, origin, values, insert } from "./lab";

const base = staffPath + "/growth",
    evidence = base + "/evidence",
    preview = evidence + "/preview",
    confirm = evidence + "/confirm",
    download = evidence + "/export";
const site = catalog.staff.growthOrigin,
    key = hash(site),
    month = now.slice(0, 7);
const heading = "engine,locale,url,signal,observed_at,value";
const stamp = "2026-12-15 10:00:00",
    moment = "2026-12-15T10:00:00Z";
const story = (status = "public", body = "Repeated synthetic fixture") => ({
    public_id: randomUUID(),
    locale: "en",
    category_key: "family",
    subtopic: "mother",
    status,
    title: "Fixture title",
    body,
    published_at: "2026-12-01 00:00:00",
});
const a = story(),
    b = story(),
    hidden = story("hidden", "Private fixture"),
    future = story();
future.published_at = "2026-12-17 00:00:00";
const address = (row = a) => site + "/en/confession/" + row.public_id;
const line = (
    row = a,
    signal = "indexed",
    when = moment,
    value = "",
    engine = "google",
) => [engine, "en", address(row), signal, when, value].join(",");
const scope = "?language=en&category=family";
type Actor = Awaited<ReturnType<typeof staffFixture>>;
let env: Awaited<ReturnType<typeof lab>>;
beforeEach(async () => {
    env = await lab([a, b, hidden, future]);
});
afterEach(async () => {
    await env?.mf.dispose();
});
const count = (table: string) =>
    env.db.prepare("SELECT count(*) n FROM " + table).first<number>("n");
const run = (sql: string, ...args: (string | number)[]) =>
    env.db
        .prepare(sql)
        .bind(...args)
        .run();
const doc = async (actor: Actor, query = "") => {
    const r = await actor.request(base + query);
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toContain("no-store");
    return parseHTML(await r.text()).document;
};
async function upload(actor: Actor, csv: string, period?: string) {
    const body = new FormData();
    body.set("_token", actor.jar["__Host-lavbe-csrf"]!);
    if (period) body.set("month", period);
    body.set(
        period ? "report" : "evidence_file",
        new Blob([csv], { type: "text/csv" }),
        "report.csv",
    );
    const path = origin + (period ? base : preview);
    const encoded = new Request(path, { method: "POST", body });
    const r = await env.mf.dispatchFetch(path, {
        method: "POST",
        redirect: "manual",
        body: new Uint8Array(await encoded.arrayBuffer()),
        headers: {
            Origin: origin,
            "Content-Type": encoded.headers.get("content-type")!,
            Cookie: Object.entries(actor.jar)
                .map(([k, v]) => k + "=" + v)
                .join("; "),
        },
    });
    for (const cookie of r.headers.getSetCookie()) {
        const [k, v] = cookie.split(";")[0]!.split("=");
        if (v) actor.jar[k!] = v;
        else delete actor.jar[k!];
    }
    return r;
}
async function prepare(actor: Actor, ...lines: string[]) {
    const r = await upload(
        actor,
        "\ufeff" + [heading, ...lines, ""].join("\r\n"),
    );
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe(base + "#evidence-import");
    const d = await doc(actor);
    const token = d
        .querySelector('[name="evidence_preview"]')
        ?.getAttribute("value");
    expect(!!token).toBe(true);
    return { evidence_preview: token!, evidence_verified: "1" };
}

test("accepts an exact public canonical, encrypts preview, rechecks attestation and grants, and writes a single audit per claim", async () => {
    const actor = await staffFixture(env);
    const fields = await prepare(
        actor,
        line(),
        line(a, "indexed", "2026-12-15T12:00:00+02:00"),
        line(b, "clicks", moment, "9223372036854775807", "naver"),
    );
    expect(await count("growth_observations")).toBe(0);
    const record = await env.db
        .prepare(
            "SELECT token_hash<>? AS blinded,instr(ciphertext,CAST(? AS BLOB)) exposed FROM staff_growth_previews",
        )
        .bind(fields.evidence_preview, a.public_id)
        .first();
    expect(record).toEqual({ blinded: 1, exposed: 0 });
    await actor.request(confirm, { evidence_preview: fields.evidence_preview });
    expect(await count("growth_observations")).toBe(0);
    expect(
        !!(await doc(actor)).querySelector('[name="evidence_preview"]'),
    ).toBe(true);
    await actor.request(confirm.replace("/en/", "/az/"), fields);
    expect(await count("growth_observations")).toBe(0);
    const other = await staffFixture(env);
    await other.request(confirm, fields);
    expect(await count("growth_observations")).toBe(0);
    await Promise.all([
        actor.request(confirm, fields),
        actor.request(confirm, fields),
    ]);
    expect(await count("growth_observations")).toBe(2);
    expect(await count("staff_growth_previews")).toBe(0);
    const records = await env.db
        .prepare(
            "SELECT actor,target FROM staff_audit WHERE action='import_evidence'",
        )
        .all();
    expect(records.results).toEqual([
        { actor: actor.id, target: "growth_evidence" },
    ]);
    const csv = await actor.request(download, {});
    expect(csv.headers.get("content-type")).toContain("text/csv");
    expect(csv.headers.get("cache-control")).toContain("no-store");
    const rows = (await csv.text()).trimEnd().split("\r\n");
    expect(rows).toEqual([
        "engine,source,confidence,locale,category,version,url,signal,observed_at,value",
        "google,operator,attested,en,family,1," +
            address() +
            ",indexed,2026-12-15T10:00:00+00:00,",
        "naver,operator,attested,en,family,1," +
            address(b) +
            ",clicks,2026-12-15T10:00:00+00:00,9223372036854775807",
    ]);
});

test("a stale public version, role or expired preview cannot save even the other current rows", async () => {
    const actor = await staffFixture(env);
    const fields = await prepare(actor, line(), line(b));
    await run(
        "UPDATE stories SET status='hidden' WHERE public_id=?",
        b.public_id,
    );
    await run(
        "UPDATE stories SET status='public' WHERE public_id=?",
        b.public_id,
    );
    await actor.request(confirm, fields);
    expect(await count("growth_observations")).toBe(0);
    const expired = await prepare(actor, line());
    await run("UPDATE staff_growth_previews SET expires=0");
    await actor.request(confirm, expired);
    expect(await count("growth_observations")).toBe(0);
    const revoked = await prepare(actor, line());
    await run("UPDATE staff_grants SET active=0 WHERE user_id=?", actor.id);
    expect((await actor.request(confirm, revoked)).status).not.toBe(200);
    expect(await count("growth_observations")).toBe(0);
});

test("monthly imports, observations, detail and export require administration and fresh MFA for mutations", async () => {
    const guest = staffBrowser(env);
    expect((await guest.request(base)).status).not.toBe(200);
    const moderator = await staffFixture(env, { admin: false });
    expect((await moderator.request(base)).status).toBe(404);
    expect((await moderator.request(download, {})).status).toBe(404);
    expect((await upload(moderator, heading + "\n" + line())).status).toBe(404);
    const actor = await staffFixture(env);
    const fields = await prepare(actor, line());
    await run(
        "UPDATE staff_sessions SET mfa_at=unixepoch()-? WHERE user_id=?",
        catalog.mfa.freshSeconds + 10,
        actor.id,
    );
    const challenge = staffPath + "/mfa/challenge";
    for (const response of [
        await actor.request(download, {}),
        await actor.request(confirm, fields),
        await upload(actor, heading + "\n" + line()),
        await upload(
            actor,
            "locale,indexed_pages,impressions,clicks\nen,,100,10",
            month,
        ),
    ]) {
        expect(response.status).toBe(303);
        expect(response.headers.get("location")).toBe(challenge);
    }
    expect(await count("growth_observations")).toBe(0);
    expect(await count("growth_months")).toBe(0);
    expect(await count("staff_growth_previews")).toBe(1);

    await observation(1, "indexed");
    const summary = await doc(actor, scope);
    expect(summary.querySelector("[data-eligible]")?.textContent).toBe("2");
    const outsideVersion = await doc(actor, scope + "&version=9999");
    expect(outsideVersion.querySelector("[data-eligible]")?.textContent).toBe(
        "0",
    );
    expect(summary.querySelector('[data-signal="indexed"]')).toBeTruthy();
    expect(summary.querySelector("#visibility-details")).toBeNull();
    expect(summary.toString().includes(a.public_id)).toBe(false);

    const path = base + "?details=1&observations_page=1";
    const detail = await actor.request(path);
    expect(detail.status).toBe(302);
    expect(detail.headers.get("location")).toBe(challenge);
    const resumed = await actor.request(staffPath + "/mfa/verify", {
        code: actor.recovery[0]!,
    });
    expect(resumed.headers.get("location")).toBe(path);
    const page = await doc(actor, "?details=1&observations_page=1");
    expect(page.querySelectorAll("#visibility-details article")).toHaveLength(
        1,
    );
    await run("UPDATE staff_grants SET active=0 WHERE user_id=?", actor.id);
    expect((await actor.request(base)).status).not.toBe(200);
});

test("rejects wrong host, private or future path, untrusted field, invalid time and conflicting rows without echoing the input", async () => {
    const actor = await staffFixture(env);
    const rows = [
        line(hidden),
        line(future),
        line().replace(site, "https://other.example.invalid"),
        line().replace("/en/confession/", "/en/my/"),
        line(a, "indexed", "2026-11-31T10:00:00Z"),
        line(a, "indexed", "2026-12-17T00:00:00Z"),
        line(a, "indexed", moment, "1"),
        line(a, "clicks", moment, "=unsafe"),
        line() + "\n" + line(a, "excluded"),
        line() + "\n" + line().replace(",en,", ",az,").replace("/en/", "/az/"),
    ];
    for (const row of rows) {
        const r = await upload(actor, heading + "\n" + row);
        expect(r.status).toBe(303);
        expect(actor.jar["__Host-lavbe-growth"]?.startsWith("row-")).toBe(true);
    }
    const d = await doc(actor);
    expect(!!d.querySelector("#evidence-import [role=alert]")).toBe(true);
    for (const raw of [
        a.public_id,
        hidden.public_id,
        future.public_id,
        "=unsafe",
        hidden.body,
    ])
        expect(d.toString().includes(raw)).toBe(false);
    expect(await count("staff_growth_previews")).toBe(0);
});

test("conflicting earlier attestations abort the whole transaction; a duplicate count is safe to reimport", async () => {
    const actor = await staffFixture(env);
    const first = await prepare(actor, line());
    await actor.request(confirm, first);
    const other = await prepare(actor, line(a, "excluded"), line(b));
    await actor.request(confirm, other);
    expect(await count("growth_observations")).toBe(1);
    const final = await prepare(actor, line(), line(b));
    await actor.request(confirm, final);
    expect(await count("growth_observations")).toBe(2);
    expect(actor.jar["__Host-lavbe-growth"]).toBe("saved-1-1");
    await actor.request(confirm, await prepare(actor, line(), line(b)));
    expect(actor.jar["__Host-lavbe-growth"]).toBe("saved-0-2");
    expect(
        await env.db
            .prepare(
                "SELECT count(*) n FROM staff_audit WHERE action='import_evidence'",
            )
            .first<number>("n"),
    ).toBe(2);
});

const observation = (
    id: number,
    signal: string,
    at = stamp,
    source = "operator",
    property = key,
    version = 1,
    revision = 0,
) =>
    run(
        "INSERT INTO growth_observations(site_key,story,visibility_version,public_revision_id,engine,source,signal,observed_at,value,created_at) VALUES (?,?,?,?,'google',?,?,?,NULL,?)",
        property,
        id,
        version,
        revision,
        source,
        signal,
        at,
        now,
    );
test("visibility ranks within window, never misattributes delivery, and distinguishes unknown Google inspections from zero", async () => {
    const actor = await staffFixture(env);
    await observation(1, "indexed", "2026-12-13 00:00:00");
    await observation(1, "excluded", "2026-12-14 00:00:00");
    await observation(1, "clicks");
    await observation(2, "indexed", stamp, "api", hash("different-property"));
    await observation(2, "indexed", stamp, "api", key, 0);
    await observation(2, "indexed", stamp, "api", key, 1, 99);
    await observation(2, "indexed", "2026-12-16 13:00:00", "api");
    await observation(2, "indexed", "2026-11-15 10:00:00", "api");
    await observation(3, "indexed");
    await observation(4, "indexed");
    await run(
        "INSERT INTO growth_inspections VALUES(?,1,1,0,?,'unknown','2026-12-14 08:00:00')",
        key,
        stamp,
    );
    await run(
        "INSERT INTO growth_inspections VALUES(?,2,1,0,'2026-12-02 10:00:00','excluded',NULL)",
        key,
    );
    await run(
        "INSERT INTO growth_deliveries(site_key,story,visibility_version,public_revision_id,event_type,delivered_at,response_code,created_at) VALUES (?,2,1,0,'publish',?,202,?)",
        key,
        stamp,
        stamp,
    );
    const page = await doc(actor, scope + "&details=1");
    expect(page.querySelector("[data-eligible]")?.textContent).toBe("2");
    expect(page.querySelector("[data-inspection=en]")?.textContent).toBe(
        "0 / 1",
    );
    expect(
        !!page.querySelector("[data-engine=IndexNow][data-signal=delivered]"),
    ).toBe(true);
    expect(
        !!page.querySelector("[data-engine=google][data-signal=unknown]"),
    ).toBe(true);
    expect(
        !!page.querySelector("[data-engine=google][data-signal=crawled]"),
    ).toBe(true);
    expect(
        !!page.querySelector(
            "[data-engine=google][data-source=operator][data-signal=excluded]",
        ),
    ).toBe(true);
    expect(
        !!page.querySelector(
            "[data-engine=google][data-source=operator][data-signal=clicks]",
        ),
    ).toBe(true);
    expect(!!page.querySelector("[data-signal=indexed]")).toBe(false);
    expect(page.toString().includes(hidden.public_id)).toBe(false);
    const csv = await actor.request(
        download + "?engine=google&signal=indexed",
        {},
    );
    expect((await csv.text()).trimEnd().split("\r\n")).toHaveLength(1);
    const historical = await doc(
        actor,
        "?engine=google&signal=indexed&to=2026-12-13",
    );
    expect(!!historical.querySelector("[data-signal=indexed]")).toBe(true);
    expect(!!historical.querySelector("[data-engine=IndexNow]")).toBe(false);
    await run("UPDATE stories SET status='hidden' WHERE id=1");
    expect(
        (await (await actor.request(download, {})).text()).includes(
            a.public_id,
        ),
    ).toBe(false);
});

test("feed decisions overlap open forms without counting AI, excluded locales or non-public cards", async () => {
    const actor = await staffFixture(env);
    const closed = story(),
        fiction = story(),
        pending = story();
    const excluded = { ...story(), locale: catalog.staff.excludedAds[0]! };
    const other = { ...story(), category_key: "work", subtopic: null };
    await env.db.batch(
        [closed, fiction, pending, excluded, other].map((row) =>
            env.db.prepare(insert).bind(...values(row)),
        ),
    );
    await run(
        "UPDATE stories SET reviews_open=0, origin='staff' WHERE public_id=?",
        closed.public_id,
    );
    await run(
        "UPDATE stories SET origin='ai' WHERE public_id=?",
        fiction.public_id,
    );
    await run(
        "UPDATE stories SET ad_decision='approved' WHERE public_id<>?",
        pending.public_id,
    );
    await run(
        "UPDATE stories SET ad_decision='rejected' WHERE public_id=?",
        b.public_id,
    );

    const page = await doc(actor);
    const scoped = await doc(actor, scope);
    const counts = (section: Element | null) => [
        ...["approved", "pending", "rejected"].map(
            (key) =>
                section?.querySelector('[data-feed-review="' + key + '"]')
                    ?.textContent,
        ),
        section?.querySelector("[data-open-forms]")?.textContent,
    ];
    expect(counts(page.querySelector("#health"))).toEqual(["3", "1", "1", "6"]);
    expect(counts(page.querySelector("#coverage [data-locale=en]"))).toEqual([
        "3",
        "1",
        "1",
        "5",
    ]);
    expect(
        counts(
            page.querySelector(
                '#coverage [data-locale="' + excluded.locale + '"]',
            ),
        ),
    ).toEqual(["0", "0", "0", "1"]);
    expect(counts(scoped.querySelector("#health"))).toEqual([
        "2",
        "1",
        "1",
        "4",
    ]);
    expect(counts(scoped.querySelector("#coverage [data-locale=en]"))).toEqual([
        "2",
        "1",
        "1",
        "4",
    ]);
    expect(scoped.querySelector("#health")?.textContent).toContain(
        catalog.languages[0]!.growth.consent,
    );
});

test("reports each feed's settings independently of the disabled story slot", async () => {
    await env.mf.dispose();
    env = await lab([], true, undefined, "compare", "both");
    const actor = await staffFixture(env);
    await run(
        "INSERT INTO staff_settings (id,lock_version,updated_by,ads_enabled,ads_txt_enabled,adsense_client_id,home_slot_enabled,home_slot_id)" +
            " VALUES (1,1,?,1,1,?,1,'000003')",
        actor.id,
        "ca-pub-" + "0".repeat(16),
    );
    const page = await doc(actor);
    const l = catalog.languages[0]!;
    expect(
        page.querySelector("#health [data-feed-settings=home]")?.textContent,
    ).toBe(l.moderation.workspace_enabled);
    expect(
        page.querySelector("#health [data-feed-settings=topic]")?.textContent,
    ).toBe(l.growth.slot);
    expect(
        page.querySelector("#health [data-feed-review=approved]")?.textContent,
    ).toBe("0");
});

test("coverage counts distinct approved texts, preserving separate category and subtopic thresholds across locales", async () => {
    const actor = await staffFixture(env);
    const page = await doc(actor);
    expect(page.querySelectorAll("#coverage [data-locale]")).toHaveLength(
        catalog.languages.length,
    );
    const scoped = await doc(
        actor,
        scope + "&engine=bing&from=2026-12-16&problem=category_gap",
    );
    expect(scoped.querySelector("#traffic")).toBeNull();
    expect(scoped.querySelector('a[href="#traffic"]')).toBeNull();
    expect(scoped.querySelectorAll(".workspace-jump-links a")).toHaveLength(6);
    expect(
        scoped
            .querySelector("[data-category-gap]")
            ?.getAttribute("data-category-gap"),
    ).toBe(String(catalog.categoryMin - 1));
    expect(
        scoped
            .querySelector("[data-subtopic=mother]")
            ?.getAttribute("data-gap"),
    ).toBe(String(catalog.subMin - 1));
    expect(scoped.querySelectorAll("[data-problem]")).toHaveLength(1);
    expect(
        scoped.querySelector(
            "[data-subtopic=mother] [data-eligibility=noindex]",
        )?.textContent,
    ).toContain(catalog.languages[0]!.telemetry.inbound + " 2");
    expect(scoped.querySelector("[data-possible-duplicate]")).toBeNull();
    const fresh = await doc(actor, scope + "&details=1");
    expect(fresh.querySelectorAll("[data-possible-duplicate]")).toHaveLength(1);
    for (const s of [a, b])
        expect(
            fresh.querySelector("[data-possible-duplicate]")?.innerHTML,
        ).toContain(s.public_id);
    for (const s of [hidden, future])
        expect(
            fresh.querySelector("[data-possible-duplicate]")?.innerHTML,
        ).not.toContain(s.public_id);
    expect(scoped.querySelector("[data-inspection=en]")?.textContent).toBe(
        catalog.languages[0]!.growth.unknown,
    );
    await run("UPDATE stories SET ad_decision='approved' WHERE id=1");
    await run("UPDATE stories SET reviews_open=1-reviews_open WHERE id=1");
    expect(
        await env.db
            .prepare(
                "SELECT visibility_version,ad_decision FROM stories WHERE id=1",
            )
            .first(),
    ).toEqual({ visibility_version: 2, ad_decision: "pending" });
    for (const query of [
        "?version=-1",
        "?language=unknown",
        "?engine=google&engine=bing",
        "?to=2026-12-17",
        "?from=2026-12-12&to=2026-12-11",
        "?country=US",
        "?country=usa",
        "?details=1&observations_page=2",
        "?countries_page=2",
        "?staff_page=2",
    ]) {
        expect((await actor.request(base + query)).status).toBe(404);
    }
});

test("preview and commit a maximum-size batch without bind expansion; projected details paginate safely", async () => {
    const actor = await staffFixture(env);
    const extra = Array.from(
        { length: catalog.staff.evidence.per_page },
        (_, i) => story("public", "Distinct synthetic " + i),
    );
    await env.db.batch(
        extra.map((row) => env.db.prepare(insert).bind(...values(row))),
    );
    const lines = Array.from(
        { length: catalog.staff.evidence.import_rows },
        (_, i) =>
            line(
                extra[i] ?? a,
                "indexed",
                "2026-12-15T10:" +
                    String(Math.floor(i / 60)).padStart(2, "0") +
                    ":" +
                    String(i % 60).padStart(2, "0") +
                    "Z",
            ),
    );
    const fields = await prepare(actor, ...lines);
    const r = await actor.request(confirm, fields);
    expect(r.status).toBe(303);
    expect(await count("growth_observations")).toBe(lines.length);
    const details = await doc(actor, "?details=1&observations_page=2");
    expect(
        details.querySelectorAll("#visibility-details article"),
    ).toHaveLength(1);
    const over = await upload(actor, [heading, ...lines, line(b)].join("\n"));
    expect(over.status).toBe(303);
    expect(await count("staff_growth_previews")).toBe(0);
});

test("replacing AdSense keeps search counts, resets stale denominators and does not turn traffic into indexing proof", async () => {
    const actor = await staffFixture(env);
    const metrics = "locale,indexed_pages,impressions,clicks";
    const revenue = "locale,ad_impressions,earnings,currency";
    for (const rows of [
        metrics + "\nen,,100,10",
        revenue + ",ad_page_views,active_view_pct\nen,42,2.5000,USD,100,60.12",
    ]) {
        expect((await upload(actor, rows, month)).status).toBe(303);
        expect(actor.jar["__Host-lavbe-growth"]).toBe("monthly");
    }
    await run(
        "INSERT INTO staff_tag_months VALUES(?,'en','story',23,12)",
        month,
    );
    const page = await doc(actor, "?language=en");
    expect(page.toString().includes("25.00 USD")).toBe(true);
    expect(page.toString().includes("60.12%")).toBe(true);
    expect(page.querySelectorAll("[data-signal]")).toHaveLength(0);
    await upload(actor, revenue + "\nen,32,-0.20,USD", month);
    const row = await env.db
        .prepare(
            "SELECT indexed_pages,clicks,impressions,earnings,active_view_pct,ad_page_views FROM growth_months",
        )
        .first();
    expect(row).toEqual({
        indexed_pages: null,
        clicks: 10,
        impressions: 100,
        earnings: "-0.20",
        active_view_pct: null,
        ad_page_views: null,
    });
    for (const invalid of [
        metrics + "\nen,1,1,1\nen,2,2,2",
        metrics + "\nen,,1,2",
        revenue + "\nen,1,+1,usd",
    ]) {
        await upload(actor, invalid, month);
        expect(actor.jar["__Host-lavbe-growth"]).toBe("invalid");
    }
    expect(await count("growth_months")).toBe(1);
});

test("country re-imports replace API coverage without touching ambiguous or CSV rows", async () => {
    const actor = await staffFixture(env);
    const { daily } = await import("../src/search-console");
    const { sqlTime } = await import("../src/staff-calendar");
    const { productionOrigin } = await import("../src/workspace-runtime");
    const { languages } = await import("../src/data");
    const start = Date.UTC(2026, 11, 15, 7, 5),
        day = "2026-12-12";
    const slot = languages.findIndex((l) => l.code === "en");
    const first =
        start +
        ((slot +
            languages.length -
            (Math.floor(start / 900000) % languages.length)) %
            languages.length) *
            900000;
    const time = (n: number) => sqlTime(first + n * languages.length * 900000);
    const read = async (
        n: number,
        countries: [string, number][],
        total: number,
    ) => {
        const stamp = time(n);
        await run(
            "INSERT OR REPLACE INTO search_sync VALUES('google',?,NULL,'data',?,?,1,NULL)",
            stamp,
            stamp,
            stamp.slice(0, 10),
        );
        return daily(
            env.db,
            stamp,
            "https://search.example.invalid",
            async <T>(_url: string, body?: unknown) => {
                const details =
                    (body as { dimensions: string[] }).dimensions.length === 3;
                return {
                    rows: details
                        ? countries.map(([country, clicks]) => ({
                              keys: [day, "MOBILE", country],
                              clicks,
                              impressions: 20,
                              position: 2,
                          }))
                        : [
                              {
                                  keys: [day],
                                  clicks: total,
                                  impressions: 45,
                                  position: 2,
                              },
                          ],
                } as T;
            },
        );
    };
    // An old country row with exactly the same timestamp and metrics cannot
    // be distinguished from an earlier import. Keep it and any overlapping CSV.
    for (const k of [key, hash(productionOrigin)]) {
        for (const [period, country, clicks] of [
            [day, "TUR", 2],
            [day, "AZE", 9],
            ["2026-12-11", "CAN", 7],
        ] as const)
            await run(
                "INSERT INTO growth_performance VALUES(?,?,'en',?,?,20,2,1,0,0,?)",
                k,
                period,
                country,
                clicks,
                time(0),
            );
    }
    const saved = () =>
        env.db
            .prepare(
                "SELECT * FROM growth_performance WHERE country<>'' ORDER BY site_key,period,country",
            )
            .all()
            .then((r) => r.results);
    const before = await saved();
    const cards = async () => {
        const page = await doc(actor, "?language=en");
        const rows = Array.from(
            page.querySelectorAll("#growth-countries article"),
            (r) => [
                r.querySelector("strong")?.textContent,
                r.querySelector("dd")?.textContent,
            ],
        );
        return { page, rows };
    };
    await read(
        0,
        [
            ["AZE", 4],
            ["TUR", 2],
        ],
        6,
    );
    expect((await cards()).rows).toEqual([
        ["CAN", "7"],
        ["AZE", "4"],
        ["TUR", "2"],
    ]);
    await read(1, [["AZE", 3]], 3);
    const current = await cards();
    expect(current.rows).toEqual([
        ["CAN", "7"],
        ["AZE", "3"],
    ]);
    expect(
        current.page.querySelector("#growth-countries")?.textContent,
    ).toContain(time(1));
    expect(
        current.page.querySelector(
            'select[name="country"] option[value="TUR"]',
        ),
    ).toBeNull();
    expect(
        (await doc(actor, "?language=en&country=TUR")).querySelector(
            "#growth-countries article",
        ),
    ).toBeNull();
    await expect(
        read(
            2,
            [
                ["AZE", 7],
                ["AZE", 1],
            ],
            8,
        ),
    ).rejects.toMatchObject({ state: "partial" });
    expect((await cards()).rows).toEqual(current.rows);
    expect((await read(3, [], 5)).state).toBe("partial");
    expect((await cards()).rows).toEqual([["CAN", "7"]]);
    expect(
        await env.db
            .prepare(
                "SELECT clicks FROM search_daily WHERE scope='en' AND day=?",
            )
            .bind(day)
            .first("clicks"),
    ).toBe(5);
    expect(
        await env.db
            .prepare(
                "SELECT clicks FROM search_devices WHERE locale='en' AND day=?",
            )
            .bind(day)
            .first("clicks"),
    ).toBe(3);
    expect(await saved()).toEqual(before);
    await read(4, [["TUR", 1]], 1);
    expect((await cards()).rows).toEqual([
        ["CAN", "7"],
        ["TUR", "1"],
    ]);
}, 90000);

test("daily search metrics use weighted positions and separate countries, partial samples and operational issues", async () => {
    const actor = await staffFixture(env);
    for (const [day, country, shown, clicks, position] of [
        ["01", "", 10, 3, 1],
        ["02", "", 30, 1, 5],
        ["01", "USA", 7, 2, 8],
    ] as const)
        await run(
            "INSERT INTO growth_performance(site_key,period,locale,country,impressions,clicks,position,limited,updated_at) VALUES(?,?,'en',?,?,?,?,1,?)",
            key,
            month + "-" + day,
            country,
            shown,
            clicks,
            position,
            stamp,
        );
    await run(
        "INSERT INTO growth_checks VALUES(?,'en','privacy',2,?)",
        key,
        stamp,
    );
    await run(
        "INSERT INTO reader_report_groups(target_type,target_id,story,channel,last_reason_code,first_reported_at,last_reported_at,review_started_at) VALUES('confession',1,1,'community','privacy',?,?,?)",
        stamp,
        stamp,
        stamp,
    );
    const page = await doc(actor, "?country=USA&language=en");
    expect(
        page
            .querySelector("#coverage [data-locale=en]")
            ?.textContent?.includes("4.00"),
    ).toBe(true);
    expect(
        page
            .querySelector("#growth-countries article")
            ?.textContent?.includes("USA"),
    ).toBe(true);
    expect(
        page
            .querySelector("#visibility-issues [data-problem]")
            ?.getAttribute("data-problem"),
    ).toBe("privacy");
    expect(page.querySelector("#staff-outcomes dd")?.textContent).toBe("1");
    await run(
        "UPDATE growth_performance SET position=NULL WHERE period=? AND country=''",
        month + "-01",
    );
    const unknown = await doc(actor, "?language=en");
    expect(
        unknown
            .querySelector("#coverage [data-locale=en]")
            ?.textContent?.includes("4.00"),
    ).toBe(false);
    expect(
        (await doc(actor, scope)).querySelectorAll("#coverage article"),
    ).toHaveLength(0);
});

test("all supported language codes use their canonical URL segment and localized evidence forms", async () => {
    const actor = await staffFixture(env);
    const rows = catalog.languages.map((language) => ({
        ...story(),
        locale: language.code,
    }));
    await env.db.batch(
        rows.map((row) => env.db.prepare(insert).bind(...values(row))),
    );
    const lines = rows.map((row, i) =>
        [
            "bing",
            row.locale,
            site +
                "/" +
                catalog.languages[i]!.segment +
                "/confession/" +
                row.public_id,
            "crawled",
            moment,
            "",
        ].join(","),
    );
    const fields = await prepare(actor, ...lines);
    expect((await actor.request(confirm, fields)).status).toBe(303);
    expect(await count("growth_observations")).toBe(rows.length);
    for (const language of catalog.languages) {
        const path = "/" + language.segment + "/moderation/growth";
        const r = await actor.request(
            path + "?language=" + language.code + "&details=1",
        );
        expect(r.status).toBe(200);
        const d = parseHTML(await r.text()).document;
        const nav = d.querySelector("nav.workspace-jump-links");
        expect(nav?.getAttribute("aria-label")).toBe(language.growth.title);
        const sources = d.querySelector("[data-service-status]")!;
        for (const provider of ["Google Analytics", "AdSense"]) {
            expect(sources.textContent).toContain(
                provider + " · " + language.moderation.settings_title,
            );
        }
        const locale = sources.querySelector(
            '[data-search-report] select[name="language"]',
        );
        expect(locale?.closest("label")?.firstChild?.textContent?.trim()).toBe(
            language.evidence.locale,
        );
        const summaries = Array.from(
            sources.querySelectorAll("summary"),
            (item) => item.textContent?.trim(),
        );
        expect(summaries).toContain("GA4 · " + language.evidence.details);
        expect(summaries).not.toContain("GA4 · " + language.growth.consent);
        expect(
            sources.querySelector('[data-search-job="sitemap"] strong')
                ?.textContent,
        ).toContain(language.growth.search_sitemap);
        expect(sources.textContent).toContain(
            language.growth.sitemap_downloaded,
        );
        const targets = [
            "#sources",
            "#health",
            "#visibility",
            "#reports",
            "#coverage",
            "#traffic",
            "#staff-outcomes",
        ];
        const links = [...nav!.querySelectorAll("a")];
        expect(links.map((link) => link.getAttribute("href"))).toEqual(targets);
        for (const link of links) {
            const sections = d.querySelectorAll(link.getAttribute("href")!);
            expect(sections).toHaveLength(1);
            expect(sections[0]!.getAttribute("tabindex")).toBe("-1");
            const text = link.textContent!.trim();
            expect(text).not.toBe("");
            expect(sections[0]!.querySelector("h2")?.textContent).toContain(
                text,
            );
        }
        expect(d.querySelector("#health summary")?.textContent).toBe(
            "IndexNow · " + language.growth.jobs,
        );
        expect(
            indexNowSummary({ DB: env.db, PRODUCTION: true }, language),
        ).toBe(language.growth.jobs);
        expect(
            indexNowSummary(
                { DB: env.db, WORKSPACE: true, LAB: "workspace" },
                language,
            ),
        ).toBe(language.moderation.workspace_disabled);
        expect(d.querySelector("#evidence-import summary")?.textContent).toBe(
            language.evidence.import_title,
        );
        expect(
            d.querySelector("#evidence-import form")?.getAttribute("action"),
        ).toBe(path + "/evidence/preview");
        expect(d.querySelectorAll("#visibility-details article")).toHaveLength(
            1,
        );
        expect(
            d
                .querySelector("#visibility-details a")
                ?.getAttribute("href")
                ?.startsWith(site + "/" + language.segment + "/confession/"),
        ).toBe(true);
    }
});

test("never confirms an unapproved revision even with inconsistent publication flags", async () => {
    const actor = await staffFixture(env);
    await run(
        "INSERT INTO write_revisions(story,revision,title,body,reviews_open,response_expectation,submitted_at,submission_key_hash,payload_fingerprint) VALUES(1,1,'Pending title','Pending body',1,'share',?,?,?)",
        stamp,
        hash("first-action"),
        hash("first-content"),
    );
    await run("UPDATE stories SET public_revision=1 WHERE id=1");
    const page = await doc(actor, scope);
    expect(page.querySelector("[data-eligible]")?.textContent).toBe("1");
    await upload(actor, heading + "\n" + line());
    expect(await count("staff_growth_previews")).toBe(0);
    await run("UPDATE write_revisions SET status='approved' WHERE story=1");
    // Approval flags cannot publish a snapshot that differs from the live edition.
    await upload(actor, heading + "\n" + line());
    expect(await count("staff_growth_previews")).toBe(0);
    await run(
        "UPDATE stories SET title='Pending title',body='Pending body' WHERE id=1",
    );
    const fields = await prepare(actor, line());
    await run("UPDATE stories SET public_updated_at=? WHERE id=1", now);
    await actor.request(confirm, fields);
    expect(await count("growth_observations")).toBe(0);
    expect(await count("staff_growth_previews")).toBe(0);
});

test("Search Console reporting keeps scopes and incomplete filtered breakdowns separate", async () => {
    const actor = await staffFixture(env);
    const date = month + "-01";
    await run(
        "INSERT INTO search_sync VALUES('google',?,?,'data',?,?,1,?)",
        now,
        now,
        now,
        date,
        JSON.stringify({ scope: "sc-domain:lavbe.com" }),
    );
    for (const [scope, total] of [
        ["sc-domain:lavbe.com", 800],
        ["host", 600],
        ["en", 400],
    ] as const)
        await run(
            "INSERT INTO search_daily VALUES(?,?,2,?,2,?)",
            scope,
            date,
            total,
            now,
        );
    for (const [device, country, n] of [
        ["MOBILE", "USA", 90],
        ["DESKTOP", "USA", 60],
        ["MOBILE", "CAN", 40],
    ] as const)
        await run(
            "INSERT INTO search_devices VALUES(?,'en',?,?,0,?,1,?)",
            date,
            device,
            country,
            n,
            now,
        );
    const page = await doc(actor, "?device=MOBILE&country=USA&language=en");
    const report = page.querySelector("[data-search-report]")!;
    // Historical totals remain available after a binding is removed. The
    // header must not present the saved scope as a current connection.
    const english = catalog.languages.find((l) => l.code === "en")!;
    expect(report.querySelector("h3")?.textContent).toContain(
        english.telemetry.disconnected,
    );
    expect(report.querySelector("h3")?.textContent).not.toContain("sc-domain:");
    expect(
        page.querySelectorAll("[data-legacy-inventory] details details"),
    ).toHaveLength(catalog.staff.pageSize);
    // HTTP and HTTPS are distinct observations. A redirect destination can
    // also legitimately repeat a URL from another page.
    const inventory = (await import("../.generated/legacy.json")).default;
    const listed: string[] = [];
    for (
        let index = 0;
        index < inventory.length;
        index += catalog.staff.pageSize
    ) {
        const part = index
            ? await doc(
                  actor,
                  "?legacy_page=" + (1 + index / catalog.staff.pageSize),
              )
            : page;
        const addresses = Array.from(
            part.querySelectorAll(
                "[data-legacy-inventory] details details > summary",
            ),
            (s) => s.textContent!.trim().split(" ")[0]!,
        );
        expect([...addresses].sort()).toEqual(
            inventory
                .slice(index, index + catalog.staff.pageSize)
                .map((r) => r.old_url)
                .sort(),
        );
        listed.push(...addresses);
    }
    expect(new Set(listed).size).toBe(inventory.length);
    const series = Array.from(report.querySelectorAll("[data-search-series]"));
    expect(series.map((item) => item.querySelector("dl")?.textContent)).toEqual(
        [
            expect.stringContaining("800"),
            expect.stringContaining("600"),
            expect.stringContaining("400"),
            expect.stringContaining("90"),
        ],
    );
    expect((await actor.request(base + "?device=invalid")).status).toBe(404);
    expect(
        (await actor.request(base + "?device=MOBILE&device=TABLET")).status,
    ).toBe(404);
});
