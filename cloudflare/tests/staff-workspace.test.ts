import { existsSync, readFileSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, expect, test } from "vitest";
import catalog from "../.generated/catalog.json";
import assets from "../.generated/assets.json";
import { lab, now } from "./lab";
import { staffBrowser, staffFixture, staffPath } from "./staff-fixture";
import { mail, delivered, audit } from "../src/staff-effects";

let env: Awaited<ReturnType<typeof lab>>;
const key = "base64:" + randomBytes(32).toString("base64");
beforeEach(async () => {
    env = await lab(
        ["en", "az"].map((locale) => ({
            locale,
            public_id: randomUUID(),
            status: "public",
            category_key: "family",
            subtopic: null,
            published_at: now,
            body: "Generated text " + locale,
            title: "Sample card " + locale,
        })),
        true,
        key,
    );
});
afterEach(async () => {
    await env?.mf.dispose();
});

test("restricted staff pages reject anonymous visitors and recheck grant revocation", async () => {
    const visitor = staffBrowser(env);
    for (const path of ["", "/audit", "/profile", "/grants"]) {
        const reply = await visitor.request(staffPath + path);
        expect(reply.status).toBe(302);
        expect(reply.headers.get("Location")).toBe(staffPath + "/login");
        expect(reply.headers.get("Cache-Control")).toContain("no-store");
        expect(reply.headers.get("X-Robots-Tag")).toContain("noindex");
    }
    const member = await staffFixture(env, { admin: false, locales: ["az"] });
    const listing = await member.request(staffPath + "?state=public");
    expect(listing.status).toBe(200);
    const page = await listing.text();
    const doc = parseHTML(page).document;
    expect(
        Array.from(doc.querySelectorAll(".moderation-navigation a"), (a) =>
            a.getAttribute("href"),
        ),
    ).toEqual(
        [
            "",
            "?state=public",
            "/participation",
            "/reports",
            "/appeals",
            "/write",
            "/bulk-write",
            "/automation?section=review",
        ].map((suffix) => staffPath + suffix),
    );
    expect(
        doc
            .querySelector(".moderation-navigation [aria-current]")
            ?.getAttribute("href"),
    ).toBe(staffPath + "?state=public");
    expect(page.includes("Sample card az")).toBe(true);
    expect(page.includes("Sample card en")).toBe(false);
    expect((await member.request(staffPath + "/audit")).status).toBe(404);
    await env.db
        .prepare("UPDATE staff_grants SET active=0 WHERE user_id=?")
        .bind(member.id)
        .run();
    expect((await member.request(staffPath)).status).toBe(302);
});

test("private audit pages have one heading, localized navigation and bounded rows", async () => {
    const member = await staffFixture(env);
    await env.db.batch(
        Array.from({ length: catalog.staff.pageSize + 1 }, () =>
            env.db
                .prepare(
                    "INSERT INTO staff_audit(actor,action,target) VALUES(?, 'grant','staff')",
                )
                .bind(member.id),
        ),
    );
    const masks = readFileSync(
        ".generated/static" + assets.staffCss[0],
        "utf8",
    );
    for (const l of catalog.languages) {
        const r = await member.request("/" + l.segment + "/moderation/audit");
        expect(r.status).toBe(200);
        expect(r.headers.get("Cache-Control")).toContain("no-store");
        expect(r.headers.get("X-Robots-Tag")).toContain("noindex");
        const html = await r.text(),
            doc = parseHTML(html).document;
        const asset = (selector: string) =>
            doc.querySelector("head " + selector)?.getAttribute("href");
        expect(asset('link[rel="manifest"]')).toBe(
            "/" + l.segment + "/manifest.webmanifest",
        );
        expect(asset('link[rel="apple-touch-icon"]')).toBe(
            "/icons/lavbe-feather-192.png",
        );
        expect(asset('link[rel="icon"][type="image/png"]')).toBe(
            "/icons/page-favicons/calendar-days.png",
        );
        expect(asset('link[rel="icon"][type="image/svg+xml"]')).toBe(
            "/icons/lucide/calendar-days.svg",
        );
        const styles = Array.from(
            doc.querySelectorAll('link[rel="stylesheet"]'),
            (node) => node.getAttribute("href"),
        );
        expect(styles).toEqual(assets.staffCss);
        const links = doc.querySelectorAll(".moderation-navigation a");
        const home = "/" + l.segment + "/moderation";
        expect(Array.from(links, (a) => a.getAttribute("href"))).toEqual(
            [
                "",
                "?state=public",
                "/participation",
                "/reports",
                "/appeals",
                "/write",
                "/bulk-write",
                "/calendar",
                "/automation",
                "/grants",
                "/settings",
                "/growth",
                "/audit",
                "/profile",
            ].map((suffix) => home + suffix),
        );
        expect(
            doc.querySelector("details[data-moderation-menu][open]"),
        ).toBeTruthy();
        const finder = doc.querySelector("[data-staff-finder][hidden] input");
        expect(finder?.getAttribute("aria-label")).toBe(
            l.moderation.workspace_find,
        );
        expect(finder?.hasAttribute("name")).toBe(false);
        expect(
            doc
                .querySelector(".moderation-navigation [aria-current]")
                ?.getAttribute("href"),
        ).toBe(home + "/audit");
        for (const link of links) {
            const name = link
                .querySelector(".workspace-nav-icon .icon")
                ?.getAttribute("data-icon");
            expect(name).toMatch(/^[a-z0-9-]+$/);
            const png = "/icons/page-favicons/" + name + ".png";
            expect(existsSync(".generated/static" + png), png).toBe(true);
            const path = "/icons/lucide/" + name + ".svg";
            expect(existsSync(".generated/static" + path), path).toBe(true);
            expect(
                masks.includes(
                    '.icon[data-icon="' +
                        name +
                        '"]{--icon-mask:url("' +
                        path +
                        '")}',
                ),
                path,
            ).toBe(true);
        }
        expect(doc.querySelectorAll("h1").length).toBe(1);
        expect(doc.querySelector("h1")?.textContent).toBe(
            l.moderation.audit_title,
        );
        expect(doc.querySelector("a[rel=next]")).toBeTruthy();
        expect(doc.querySelectorAll(".workspace-body li").length).toBe(
            catalog.staff.pageSize,
        );
        expect(
            html.includes(member.email) ||
                html.includes(member.secret) ||
                html.includes(member.session),
        ).toBe(false);
    }
    const switched = await member.request("/en/language", {
        locale: "de",
        return_to: staffPath + "/profile",
    });
    expect(switched.headers.get("location")).toBe("/de/moderation/profile");
    for (const suffix of ["enroll", "challenge", "invalid", "enroll/other"]) {
        const mfa = await member.request("/en/language", {
            locale: "de",
            return_to: staffPath + "/mfa/" + suffix + "?private=discard",
        });
        expect(mfa.headers.get("location")).toBe(
            ["enroll", "challenge"].includes(suffix)
                ? "/de/moderation/mfa/" + suffix
                : "/de",
        );
    }
    expect((await member.request(staffPath + "/audit?page=-1")).status).toBe(
        404,
    );
});

test("synthetic delivery is encrypted, guarded by the preceding mutation, expires and is collected", async () => {
    const db = env.db,
        source = {
            DB: db,
            LAB: "synthetic",
            TEST_KEY: key,
            CLOCK: now,
        } as const;
    const email = randomUUID() + "@example.invalid",
        code = randomUUID();
    const change = (id: number) =>
        db.prepare("UPDATE stories SET version=version+1 WHERE id=?").bind(id);
    await db.batch([
        change(-1),
        audit(source, "1", "grant", "2"),
        await mail(source, "invite", email, code),
    ]);
    expect(await delivered(db, key, "invite", email)).toBeNull();
    expect(
        await db.prepare("SELECT COUNT(*) n FROM staff_audit").first("n"),
    ).toBe(0);
    await db.batch([
        change(1),
        audit(source, "1", "grant", "2"),
        await mail(source, "invite", email, code),
    ]);
    expect((await delivered(db, key, "invite", email)) === code).toBe(true);
    const data = JSON.stringify(
        (await db.prepare("SELECT * FROM staff_mail").all()).results,
    );
    expect(data.includes(email) || data.includes(code)).toBe(false);
    expect(await delivered(db, "unrelated", "invite", email)).toBeNull();
    await expect(
        mail(source, "profile", "unroutable@example.org", code),
    ).rejects.toThrow();
    await db.prepare("UPDATE staff_mail SET expires=0").run();
    expect(await delivered(db, key, "invite", email)).toBeNull();
    const [hour, minute] = catalog.readCleanup.split(":").map(Number);
    await (
        await env.mf.getWorker()
    ).scheduled({
        cron: minute + " " + hour + " * * *",
        scheduledTime: Date.now(),
    });
    expect(
        await db.prepare("SELECT COUNT(*) n FROM staff_mail").first("n"),
    ).toBe(0);
});

test("audit filters are combined, date ranges are inclusive and no unrelated identifiers escape", async () => {
    const admin = await staffFixture(env);
    const audit = staffPath + "/audit";
    const excluded = randomUUID(),
        target = randomUUID(),
        other = randomUUID();
    const add =
        "INSERT INTO staff_audit(actor,action,target,created_at) VALUES(?,?,?,unixepoch(?))";
    await env.db.batch([
        env.db
            .prepare(add)
            .bind(admin.id, "grant", target, "2026-12-01 23:59:59"),
        env.db
            .prepare(add)
            .bind(other, "grant", excluded, "2026-12-01 00:00:00"),
        env.db
            .prepare(add)
            .bind(admin.id, "revoke", excluded, "2026-12-01 23:59:59"),
        env.db
            .prepare(add)
            .bind(admin.id, "grant", excluded, "2026-12-02 00:00:00"),
    ]);
    const query =
        "?type=moderator_grant&decision=grant&actor=" +
        admin.id +
        "&from=2026-12-01&until=2026-12-01";
    const reply = await admin.request(audit + query);
    expect(reply.status).toBe(200);
    const page = await reply.text();
    expect(page.includes(target)).toBe(true);
    expect(page.includes(excluded) || page.includes(other)).toBe(false);
    for (const suffix of [
        "?type=unknown",
        "?from=2026-02-29",
        "?target=x&target=y",
        "?until=2026-12-01&from=2026-12-02",
        "?actor=user%40example.invalid",
        "?decision=__proto__",
    ]) {
        expect((await admin.request(audit + suffix)).status).toBe(404);
    }
});
