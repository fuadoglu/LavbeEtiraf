import { randomBytes, randomUUID } from "node:crypto";
import { parseHTML } from "linkedom";
import { afterEach, expect, test } from "vitest";
import catalog from "../.generated/catalog.json";
import { lab, origin, now, hash } from "./lab";
import { staffFixture, staffBrowser } from "./staff-fixture";

const settings = "/en/moderation/settings",
    check = "/en/external-consent/check";
const cookies = catalog.languages[0]!.consent.cookies;
const story = "/en/confession/";
const size = catalog.staff.feedAfter + 1;
const rows = Array.from({ length: size }, (_, i) => ({
    public_id: randomUUID(),
    title: "Synthetic story " + i,
    body: "Synthetic local example " + i,
    locale: "en",
    category_key: "family",
    subtopic: "mother",
    status: "public",
    published_at: now,
}));
const detail = story + rows[0]!.public_id;
const sample = {
    expected_lock_version: "1",
    ga4_enabled: "1",
    ga4_measurement_id: "G-TESTONLY",
    ads_enabled: "1",
    ads_txt_enabled: "1",
    adsense_client_id: "ca-pub-" + "0".repeat(16),
    story_slot_enabled: "1",
    story_slot_id: "000001",
    mobile_story_slot_id: "000002",
    home_slot_enabled: "1",
    home_slot_id: "000003",
    mobile_home_slot_id: "000004",
    topic_slot_enabled: "1",
    topic_slot_id: "000005",
    mobile_topic_slot_id: "000006",
};
let env: Awaited<ReturnType<typeof lab>>;
type Response = Awaited<ReturnType<typeof env.mf.dispatchFetch>>;
const get = (path: string, cookie = "", headers: Record<string, string> = {}) =>
    env.mf.dispatchFetch(origin + path, {
        headers: { Cookie: cookie, ...headers },
        redirect: "manual",
    });
const cookie = (...names: string[]) =>
    names.map((n) => n + "=accepted").join("; ");
const both = cookie(cookies.ads, cookies.analytics),
    all = cookie(cookies.ads, cookies.analytics, cookies.traffic);
const events = () =>
    env.db
        .prepare(
            "SELECT COUNT(*) AS n FROM staff_audit WHERE action='update_settings' AND target='integrations'",
        )
        .first("n");
const header = (response: Response) => [
    response.headers.has("X-Lab-Analytics"),
    response.headers.has("X-Lab-Ad-Check"),
];
async function configure(
    mode: "analytics" | "both" = "both",
    traffic?: "aggregate",
    stories = rows,
) {
    env = await lab(stories, true, undefined, "compare", mode, traffic);
    const admin = await staffFixture(env);
    expect((await admin.request(settings, sample)).status).toBe(303);
    await env.db
        .prepare(
            "INSERT INTO write_revisions(story,revision,title,body,category_key,reviews_open,status,submitted_at,age_confirmed_at,submission_key_hash,payload_fingerprint) SELECT id,1,title,body,category_key,0,'approved',published_at,published_at,lower(hex(randomblob(32))),lower(hex(randomblob(32))) FROM stories",
        )
        .run();
    await env.db
        .prepare("UPDATE stories SET reviews_open=0,public_revision=1")
        .run();
    await env.db.prepare("UPDATE stories SET ad_decision='approved'").run();
    return admin;
}
function verify(response: Response) {
    const path = response.headers.get("X-Lab-Ad-Check"),
        version = response.headers.get("X-Lab-Ad-Version");
    if (!path?.startsWith("/") || !version)
        throw Error("Missing local eligibility record");
    return (
        cookie = both,
        rewrite = (p: string) => p,
        headers: Record<string, string> = {},
    ) => get(rewrite(path), cookie, { "X-Ad-Version": version, ...headers });
}
afterEach(async () => {
    await env?.mf.dispose();
});

test("admin-only localized settings require CSRF, recent MFA and a current admin grant", async () => {
    env = await lab();
    const moderator = await staffFixture(env, { admin: false }),
        admin = await staffFixture(env, { locales: ["en"] });
    expect((await moderator.request(settings)).status).toBe(404);
    expect((await moderator.request(settings, sample)).status).toBe(404);
    const response = await admin.request("/az/moderation/settings");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(response.headers.get("X-Robots-Tag")).toContain("noindex");
    const doc = parseHTML(await response.text()).document;
    expect(doc.querySelector("h1")?.textContent).toContain(
        catalog.languages.find((l) => l.code === "az")!.moderation
            .settings_title,
    );
    for (const name of Object.keys(sample))
        expect(!!doc.querySelector("input[name=" + name + "]")).toBe(true);
    expect(
        doc
            .querySelector("input[name=expected_lock_version]")
            ?.getAttribute("value"),
    ).toBe("1");
    expect(
        (await admin.request(settings, { ...sample, _token: "wrong" })).status,
    ).toBe(403);
    await env.db
        .prepare(
            "UPDATE staff_sessions SET mfa_at=unixepoch()-? WHERE user_id=?",
        )
        .bind(catalog.mfa.freshSeconds + 1, admin.id)
        .run();
    const stale = await admin.request(settings, sample);
    expect(stale.headers.get("Location")?.endsWith("/mfa/challenge")).toBe(
        true,
    );
    await env.db
        .prepare(
            "UPDATE staff_grants SET active=0 WHERE user_id=? AND role='admin'",
        )
        .bind(admin.id)
        .run();
    expect((await admin.request(settings)).status).toBe(404);
    expect((await admin.request(settings, sample)).status).toBe(404);
    expect(await events()).toBe(0);
});

test("rejects scripts, unknown fields, invalid identifiers and missing dependencies without storing untrusted input", async () => {
    env = await lab();
    const admin = await staffFixture(env);
    const untrusted = "<script>LAB_SENTINEL</script>";
    const changes = [
        { ga4_measurement_id: untrusted },
        { adsense_client_id: "ca-pub-123456789" },
        { ga4_enabled: "0" },
        { mobile_story_slot_id: "123" },
        { home_slot_id: "" },
        { topic_slot_id: "" },
        { secret: untrusted },
        { "ads_enabled[]": "1" },
        { expected_lock_version: "1.2" },
    ];
    for (const change of changes) {
        const r = await admin.request(settings, { ...sample, ...change });
        expect(r.status).toBe(422);
        expect((await r.text()).includes("LAB_SENTINEL")).toBe(false);
    }
    expect(await events()).toBe(0);
    expect(
        await env.db.prepare("SELECT 1 FROM staff_settings").first(),
    ).toBeNull();
});

test("concurrent settings saves report conflicts, preserve the winner, and roll back on failed audit", async () => {
    env = await lab();
    const admin = await staffFixture(env);
    const race = await Promise.all([
        admin.request(settings, sample),
        admin.request(settings, { expected_lock_version: "1" }),
    ]);
    expect(race.map((r) => r.status).sort()).toEqual([303, 409]);
    const html = await race.find((r) => r.status === 409)!.text();
    const t = catalog.languages.find((l) => l.code === "en")!;
    expect(
        html.includes(t.growth.conflict) &&
            html.includes(t.moderation.settings_ga4_enabled),
    ).toBe(true);
    expect(
        parseHTML(html)
            .document.querySelector("input[name=expected_lock_version]")
            ?.getAttribute("value"),
    ).toBe("2");
    expect(await events()).toBe(1);
    expect((await admin.request(settings, sample)).status).toBe(409);
    await env.db
        .prepare(
            "CREATE TRIGGER break_audit BEFORE INSERT ON staff_audit WHEN new.action='update_settings' BEGIN SELECT RAISE(ABORT,'synthetic'); END",
        )
        .run();
    expect(
        (
            await admin.request(settings, {
                ...sample,
                expected_lock_version: "2",
            })
        ).status,
    ).toBe(503);
    expect(
        await env.db
            .prepare("SELECT lock_version FROM staff_settings")
            .first("lock_version"),
    ).toBe(2);
    expect(await events()).toBe(1);
});

test("saved values alone cannot enable external services or publish seller records outside the simulation", async () => {
    env = await lab(rows);
    const admin = await staffFixture(env);
    expect((await admin.request(settings, sample)).status).toBe(303);
    expect((await get("/ads.txt")).status).toBe(404);
    expect(await (await get(check, both)).json()).toEqual({
        ads: false,
        analytics: false,
    });
    expect(header(await get("/en", both))).toEqual([false, false]);
    expect(header(await get(detail, both))).toEqual([false, false]);
});
test("publisher records are independent of ad delivery and a missing CMP blocks only ads", async () => {
    const admin = await configure("analytics");
    const record = await get("/ads.txt");
    expect(record.status).toBe(200);
    expect(
        (await record.text()) ===
            "google.com, " +
                sample.adsense_client_id.slice(3) +
                ", DIRECT, f08c47fec0942fa0\n",
    ).toBe(true);
    expect(await (await get(check, both)).json()).toEqual({
        ads: false,
        analytics: true,
    });
    expect(header(await get(detail, both))).toEqual([true, false]);
    expect(
        (
            await admin.request(settings, {
                expected_lock_version: "2",
                ads_txt_enabled: "1",
                adsense_client_id: sample.adsense_client_id,
            })
        ).status,
    ).toBe(303);
    expect((await get("/ads.txt")).status).toBe(200);
    expect(await (await get(check, both)).json()).toEqual({
        ads: false,
        analytics: false,
    });
    expect(
        (await admin.request(settings, { expected_lock_version: "3" })).status,
    ).toBe(303);
    expect((await get("/ads.txt")).status).toBe(404);
});

test("analytics, ads and aggregate opt-ins are independent, withdrawable and never load scripts", async () => {
    await configure("both", "aggregate");
    const reader = staffBrowser(env);
    await reader.request("/en/legal/cookies");
    const decide = async (purpose: string, choice: string) => {
        const response = await reader.request("/en/external-consent", {
            purpose,
            choice,
        });
        expect(response.status).toBe(303);
    };
    expect(header(await reader.request(detail))).toEqual([false, false]);
    await decide("ads", "decline");
    await decide("analytics", "accept");
    expect(header(await reader.request(detail))).toEqual([true, false]);
    await decide("analytics", "decline");
    await decide("ads", "accept");
    expect(header(await reader.request(detail))).toEqual([false, true]);
    await decide("analytics", "accept");
    await decide("traffic", "accept");
    const measured = await reader.request(detail);
    expect(header(measured)).toEqual([true, true]);
    const html = await measured.text();
    expect(
        /googletagmanager|googlesyndication|adsbygoogle|G-TESTONLY|ca-pub-/.test(
            html,
        ),
    ).toBe(false);
    expect(measured.headers.get("Cache-Control")).toContain("no-store");
    await decide("ads", "decline");
    await decide("traffic", "decline");
    await decide("analytics", "decline");
    expect(header(await reader.request(detail))).toEqual([false, false]);
    for (const table of ["staff_tag_months", "public_traffic_months"]) {
        const rows = await env.db.prepare("SELECT * FROM " + table).all();
        expect(rows.results).toEqual([
            {
                month: now.slice(0, 7),
                locale: "en",
                surface: "story",
                responses: 1,
                slot_responses: 1,
            },
        ]);
    }
});

test("story rechecks reject revoked consent, changed settings, moderation, open forms and owners", async () => {
    const admin = await configure("both", "aggregate");
    const req = verify(await get(detail, both));
    const ok = await req();
    expect(ok.status).toBe(204);
    expect(ok.headers.get("Cache-Control")).toContain("no-store");
    expect(ok.headers.get("X-Robots-Tag")).toContain("noindex");
    expect((await req(cookie(cookies.analytics))).status).toBe(404);
    expect(
        (await req(both, undefined, { "X-Ad-Version": "wrong" })).status,
    ).toBe(404);
    expect(
        (
            await admin.request(settings, {
                ...sample,
                expected_lock_version: "2",
            })
        ).status,
    ).toBe(303);
    expect((await req()).status).toBe(404);
    const current = verify(await get(detail, both));
    await env.db.prepare("UPDATE stories SET reviews_open=1 WHERE id=1").run();
    expect(header(await get(detail, both))).toEqual([false, false]);
    expect((await current()).status).toBe(404);
    await env.db
        .prepare(
            "UPDATE stories SET reviews_open=0,version=version+1 WHERE id=1",
        )
        .run();
    expect(header(await get(detail, both))).toEqual([true, false]);
    await env.db
        .prepare("UPDATE stories SET ad_decision='approved' WHERE id=1")
        .run();
    expect((await current()).status).toBe(404);
    const fresh = verify(await get(detail, both)),
        device = randomBytes(32).toString("base64url");
    await env.db
        .prepare(
            "INSERT INTO ownership(story,device_hash,recovery_hash) VALUES(1,?,?)",
        )
        .bind(hash("device:" + device), hash(randomUUID()))
        .run();
    const owner = all + "; __Host-lavbe-device=" + device;
    expect(header(await get(detail, owner))).toEqual([false, false]);
    expect(header(await get("/en", owner))).toEqual([true, false]);
    expect((await fresh(owner)).status).toBe(404);
    expect(
        await env.db
            .prepare(
                "SELECT 1 FROM public_traffic_months WHERE surface='story'",
            )
            .first(),
    ).toBeNull();
    await env.db
        .prepare("UPDATE write_revisions SET status='pending' WHERE story=1")
        .run();
    expect((await fresh()).status).toBe(404);
    await env.db.prepare("UPDATE stories SET status='hidden' WHERE id=1").run();
    expect((await fresh()).status).toBe(404);
});

test("feed signature checks precede ad consent and eligibility on every locale", async () => {
    await configure();
    const assertCheck = async (request: Promise<Response>, status: number) => {
        const res = await request;
        expect(res.status).toBe(status);
        expect(res.headers.get("Cache-Control")).toContain("private");
        expect(res.headers.get("Cache-Control")).toContain("no-store");
        expect(res.headers.get("X-Robots-Tag")).toContain("noindex");
        expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");
        expect(res.headers.has("Set-Cookie")).toBe(false);
        expect(header(res)).toEqual([false, false]);
        expect(await res.text()).toBe("");
    };
    for (const l of catalog.languages)
        await assertCheck(get("/" + l.segment + "/feed/ad-check"), 403);
    await assertCheck(get("/xx/feed/ad-check"), 404);
    await assertCheck(
        get("/en/feed/ad-check", both, { "X-Ad-Version": "synthetic" }),
        403,
    );
    const page = await get("/en", both);
    const verifyFeed = verify(page);
    await assertCheck(verifyFeed(""), 404);
    await assertCheck(verifyFeed(cookie(cookies.analytics)), 404);
    await assertCheck(verifyFeed(both, undefined, { "X-Ad-Version": "" }), 404);
    await assertCheck(
        verifyFeed(both, undefined, { "X-Ad-Version": "stale" }),
        404,
    );
    await assertCheck(
        verifyFeed(both, undefined, { "Sec-Purpose": "prefetch" }),
        404,
    );
    await assertCheck(
        verifyFeed("", (path) => path.replace("/en/", "/de/")),
        403,
    );
    await assertCheck(
        verifyFeed(both, (path) => path.replace("/en/", "/az/")),
        403,
    );
    await assertCheck(
        verifyFeed(both, (path) => path.replace("/en/", "/xx/")),
        404,
    );
    await assertCheck(verifyFeed(cookie(cookies.ads)), 204);
    await assertCheck(verifyFeed(), 204);
});

test("signed feed selects the actual order and page, rejects tampering and revalidates the whole page", async () => {
    const extra = Array.from({ length: catalog.size }, (_, i) => ({
        ...rows[0]!,
        public_id: randomUUID(),
        title: "Synthetic extra " + i,
    }));
    const admin = await configure("both", undefined, [...rows, ...extra]);
    for (const path of [
        "/en",
        "/en?sort=weekly",
        "/en/topics/family?sort=popular&page=2",
    ]) {
        const page = await get(path, both);
        expect(header(page)).toEqual([true, true]);
        expect(page.headers.get("X-Lab-Ad-After")).toBe(
            String(catalog.staff.feedAfter),
        );
        const req = verify(page);
        expect((await req()).status).toBe(204);
        expect((await req(both, (p) => p + "&page=9")).status).toBe(403);
        expect(
            (await req(both, (p) => p.replace(/expires=\d+/, "expires=1")))
                .status,
        ).toBe(403);
        expect(
            (await req(both, (p) => p.replace(/page=\d+/, "page=999"))).status,
        ).toBe(403);
        expect((await req("")).status).toBe(404);
    }
    const prev = verify(await get("/en?sort=popular", both));
    await env.db
        .prepare("UPDATE stories SET active_supports=10 WHERE id=1")
        .run();
    expect((await prev()).status).toBe(404);
    const current = verify(await get("/en?sort=popular", both));
    await env.db.prepare("UPDATE stories SET origin='ai' WHERE id=1").run();
    expect((await current()).status).toBe(404);
    await env.db
        .prepare(
            "UPDATE stories SET origin='guest',ad_decision='rejected' WHERE id=1",
        )
        .run();
    expect((await current()).status).toBe(404);
    expect(header(await get("/en?sort=popular", both))).toEqual([true, false]);
    expect(
        (await admin.request(settings, { expected_lock_version: "2" })).status,
    ).toBe(303);
    expect(header(await get("/en", both))).toEqual([false, false]);
});

test("one feed slot requires more than the configured threshold and a current independent review on every eligible card", async () => {
    const admin = await configure();
    const item = "/en/moderation/confessions/1";
    await env.db
        .prepare(
            "UPDATE stories SET reviews_open=1,ad_decision='pending' WHERE id=1",
        )
        .run();
    expect(header(await get("/en", both))).toEqual([true, false]);
    const panel = await admin.request(item);
    const approve = {
        expected_visibility_version: String(
            await env.db
                .prepare("SELECT visibility_version FROM stories WHERE id=1")
                .first("visibility_version"),
        ),
        expected_decision: "pending",
        eligible: "1",
    };
    expect(
        (await panel.text()).includes(
            catalog.languages.find((l) => l.code === "en")!.placements
                .feed_only,
        ),
    ).toBe(true);
    expect((await admin.request(item + "/ads", approve)).status).toBe(303);
    expect(header(await get("/en", both))).toEqual([true, true]);
    expect(header(await get(detail, both))).toEqual([false, false]);
    await env.db.prepare("UPDATE stories SET status='hidden' WHERE id=1").run();
    expect(header(await get("/en", both))).toEqual([true, false]);
});

test("private pages, subtopics, excluded ad locales, bots and prefetches are gated without recording views", async () => {
    await configure("both", "aggregate");
    for (const path of [
        "/en/legal/cookies",
        "/en/search",
        "/en/my",
        "/en/write",
        "/en/topics/family/mother",
    ]) {
        const response = await get(path, all);
        expect(response.status).toBe(200);
        expect(header(response)).toEqual([false, false]);
    }
    for (const path of ["/en", detail]) {
        for (const input of [
            { "User-Agent": "TestBot" },
            { "Sec-Purpose": "prefetch" },
            { Purpose: "prerender" },
        ]) {
            expect(header(await get(path, all, input))).toEqual([false, false]);
        }
    }
    expect(
        await env.db.prepare("SELECT 1 FROM public_traffic_months").first(),
    ).toBeNull();
    await env.db.prepare("UPDATE stories SET locale='az'").run();
    await env.db.prepare("UPDATE stories SET ad_decision='approved'").run();
    expect(header(await get("/az", both))).toEqual([true, false]);
    expect(header(await get(detail.replace("/en/", "/az/"), both))).toEqual([
        true,
        false,
    ]);
});

test("a partial placement needs both a valid publisher and matching enabled surface", async () => {
    const admin = await configure();
    const topicOnly = {
        topic_slot_enabled: "1",
        topic_slot_id: "000007",
        ads_enabled: "1",
        adsense_client_id: sample.adsense_client_id,
    };
    expect(
        (
            await admin.request(settings, {
                ...topicOnly,
                expected_lock_version: "2",
            })
        ).status,
    ).toBe(303);
    expect(header(await get("/en/topics/family", both))).toEqual([
        false,
        false,
    ]);
    expect(
        (
            await admin.request(settings, {
                ...topicOnly,
                ads_txt_enabled: "1",
                expected_lock_version: "3",
            })
        ).status,
    ).toBe(303);
    expect(header(await get("/en/topics/family", both))).toEqual([false, true]);
    expect(header(await get("/en", both))).toEqual([false, false]);
    expect(header(await get(detail, both))).toEqual([false, false]);
    await env.db
        .prepare("UPDATE staff_settings SET mobile_topic_slot_id='invalid'")
        .run();
    expect(header(await get("/en/topics/family", both))).toEqual([
        false,
        false,
    ]);
    await env.db
        .prepare(
            "UPDATE staff_settings SET mobile_topic_slot_id=NULL, adsense_client_id='invalid'",
        )
        .run();
    expect((await get("/ads.txt")).status).toBe(404);
    expect(header(await get("/en/topics/family", both))).toEqual([
        false,
        false,
    ]);
});
test("independent aggregate reporting works without either provider and never infers ad consent", async () => {
    env = await lab(rows, true, undefined, "compare", undefined, "aggregate");
    const optIn = cookie(cookies.traffic);
    for (const path of ["/en", "/en/topics/family", detail]) {
        expect(header(await get(path, optIn))).toEqual([false, false]);
    }
    expect(
        (
            await env.db
                .prepare(
                    "SELECT surface,responses,slot_responses FROM public_traffic_months ORDER BY surface",
                )
                .all()
        ).results,
    ).toEqual(
        ["home", "story", "topic"].map((surface) => ({
            surface,
            responses: 1,
            slot_responses: 0,
        })),
    );
    expect(
        await env.db.prepare("SELECT 1 FROM staff_tag_months").first(),
    ).toBeNull();
});
