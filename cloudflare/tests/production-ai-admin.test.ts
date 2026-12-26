import { randomBytes, timingSafeEqual } from "node:crypto";
import { parseHTML } from "linkedom";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import catalog from "../.generated/catalog.json";
import app from "../src/index";
import type { Bindings } from "../src/data";
import {
    authorizeProduction,
    productionOrigin as origin,
} from "../src/workspace-runtime";
import { lab, now } from "./lab";
import { staffFixture, staffPath } from "./staff-fixture";

type Permission = NonNullable<Bindings["SERVICES"]>["ai"];
const permission = {
    languages: ["en"],
    monthlyCents: 150,
    dailyCents: 40,
    dailyDrafts: 2,
    generate: true,
    model: Object.keys(catalog.automation.profiles)[0]!,
    noticeSince: "2026-12-01 00:00:00",
};
const settings = {
    action: "save",
    version: "1",
    model_profile: permission.model,
    "purposes[]": "generate",
    "languages[]": "en",
    generation_budget: "30",
    review_budget: "10",
    monthly_budget: "150",
};
const path = staffPath + "/automation";
const key = "base64:" + randomBytes(32).toString("base64");
const subtle = crypto.subtle;
const original = Object.getOwnPropertyDescriptor(subtle, "timingSafeEqual");
let site: Awaited<ReturnType<typeof lab>>;
let actor: Awaited<ReturnType<typeof staffFixture>>;
beforeAll(async () => {
    site = await lab([], true, key);
    actor = await staffFixture(site);
    Object.defineProperty(subtle, "timingSafeEqual", {
        configurable: true,
        value: timingSafeEqual,
    });
});
beforeEach(async () => {
    await site.db.prepare("DELETE FROM reader_limits").run();
    await site.db
        .prepare(
            "UPDATE automation_controls SET version=1,live_enabled=0,generate=0,review=0,approve=0,publish=0",
        )
        .run();
});
afterAll(async () => {
    if (original) Object.defineProperty(subtle, "timingSafeEqual", original);
    else Reflect.deleteProperty(subtle, "timingSafeEqual");
    await site?.mf.dispose();
});
// Exercise the actual protected routes in-process. No provider or outbound requests.
function request(
    ai: Permission,
    route: string,
    data?: Record<string, string>,
    extra?: string,
) {
    const env: Bindings = {
        DB: site.db,
        TEST_KEY: key,
        CLOCK: now,
        PRODUCTION: true,
        PUBLIC_ANALYTICS: true,
        SERVICES: { gsc: false, indexnow: false, local: false, ads: false, ai },
    };
    authorizeProduction(env, origin);
    const body =
        data &&
        new URLSearchParams({
            ...data,
            _token: actor.jar["__Host-lavbe-csrf"]!,
        });
    if (extra) body?.append("purposes[]", extra);
    return app.request(
        origin + path + route,
        {
            method: body ? "POST" : "GET",
            headers: {
                Origin: origin,
                Cookie: Object.entries(actor.jar)
                    .map(([k, v]) => k + "=" + v)
                    .join("; "),
                "CF-Connecting-IP": "192.0.2.1",
            },
            body,
        },
        env,
    );
}

test("production shows only operator-approved capabilities and keeps the existing pilot switches dormant", async () => {
    await site.db
        .prepare(
            "UPDATE automation_controls SET generate=1, review=1, approve=1, publish=1",
        )
        .run();
    const page = await request(
        { ...permission, noticeSince: undefined },
        "?section=settings",
    );
    expect(page.status).toBe(200);
    const doc = parseHTML(await page.text()).document;
    expect(doc.querySelector(".studio-notice")?.textContent).toContain(
        permission.model,
    );
    const available = (key: string) =>
        Array.from(doc.querySelectorAll('input[name="' + key + '[]"]')).map(
            (el) => el.getAttribute("value"),
        );
    expect(available("purposes")).toEqual(["generate"]);
    expect(available("languages")).toEqual(["en"]);
    expect(available("pilot")).toEqual([]);
    expect(doc.querySelector('[name="purposes[]"][checked]')).toBeNull();
    expect(
        doc.querySelector('[name="generation_budget"]')?.getAttribute("max"),
    ).toBe("40");
    expect(
        doc.querySelector('[name="review_budget"]')?.getAttribute("max"),
    ).toBe("0");
    expect(
        doc.querySelector('[name="monthly_budget"]')?.getAttribute("max"),
    ).toBe("150");
});

test("production rejects unauthorized switches, pilot, model, costs and languages", async () => {
    for (const change of [
        { "pilot[]": "en|confession" },
        { "languages[]": "de" },
        { "purposes[]": "approve" },
        { "purposes[]": "publish" },
        { model_profile: "" },
        { story_model: Object.keys(catalog.automation.story_profiles)[0]! },
        { review_budget: "11" },
        { monthly_budget: "151" },
        { generation_budget: "0" },
    ])
        expect(
            (await request(permission, "/settings", { ...settings, ...change }))
                .status,
        ).toBe(422);
});

test("server approval is mandatory and never authorizes discussion questions", async () => {
    for (const config of [
        undefined,
        { ...permission, generate: false },
        { ...permission, dailyDrafts: 0 },
    ])
        expect((await request(config, "/settings", settings)).status).toBe(422);
    for (const noticeSince of [undefined, "2027-01-01 00:00:00"])
        expect(
            (
                await request(
                    { ...permission, noticeSince },
                    "/settings",
                    settings,
                    "review",
                )
            ).status,
        ).toBe(422);
    const rule = {
        action: "preview",
        version: "1",
        language: "en",
        kind: "comment",
        scope: "pair",
        topic: "family",
        minimum: "1",
        maximum: "1",
        ceiling: "1",
    };
    expect((await request(permission, "/rule", rule)).status).toBe(422);
    expect(
        (await request(permission, "/rule", { ...rule, kind: "confession" }))
            .status,
    ).toBe(200);
    expect(
        await site.db
            .prepare("SELECT live_enabled,version FROM automation_controls")
            .first(),
    ).toMatchObject({ live_enabled: 0, version: 1 });
});

test("an explicit production save permits drafts and shadow only, and stop works with a stale form and withdrawn server grants", async () => {
    expect(
        (await request(permission, "/settings", settings, "review")).status,
    ).toBe(303);
    const snapshot = () =>
        site.db
            .prepare(
                "SELECT live_enabled,generate,review,publish,approve,version FROM automation_controls",
            )
            .first();
    expect(await snapshot()).toEqual({
        live_enabled: 1,
        generate: 1,
        review: 1,
        publish: 0,
        approve: 0,
        version: 2,
    });
    expect(
        (
            await request(undefined, "/settings", {
                action: "stop",
                version: "1",
            })
        ).status,
    ).toBe(303);
    expect(await snapshot()).toEqual({
        live_enabled: 0,
        generate: 0,
        review: 0,
        publish: 0,
        approve: 0,
        version: 3,
    });
});
