import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, expect, test } from "vitest";
import catalog from "../.generated/catalog.json";
import { lab, now, origin } from "./lab";

const lang = catalog.languages.find((l) => l.code === "az")!;
const storyId = randomUUID();
const commentId = randomUUID();
const story = {
    locale: "az",
    category_key: "family",
    subtopic: "mother",
    public_id: storyId,
    status: "public",
    title: "Synthetic <unsafe>",
    body: "Fixture story body",
    published_at: "2026-12-12 00:00:00",
};
const testKey = "base64:" + randomBytes(32).toString("base64");
const nextKey = () => randomBytes(catalog.reader.keyLength / 2).toString("hex");
const base = origin + "/az";
const path = base + "/report/confession/" + storyId;
const privateDetails = "Synthetic report explanation";
let env: Awaited<ReturnType<typeof lab>>;
beforeEach(async () => {
    env = await lab([story], true, testKey);
    await env.db
        .prepare(
            "INSERT INTO reader_comments(story,public_id,author_alias,body,status,approved,published_at) VALUES(1,?,'Synthetic author','Fixture comment body','public',1,?)",
        )
        .bind(commentId, now)
        .run();
});
afterEach(async () => {
    await env?.mf.dispose();
});

function privateHeaders(r: Awaited<ReturnType<typeof env.mf.dispatchFetch>>) {
    expect(r.headers.get("Cache-Control")).toContain("no-store");
    expect(r.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(r.headers.get("X-Robots-Tag")).toContain("noindex");
    expect(r.headers.has("Location")).toBe(false);
}
async function start(legal = false, comment = false) {
    const suffix = comment ? "/comment/" + commentId : "/confession/" + storyId;
    const channel = legal ? "legal" : "community";
    const r = await env.mf.dispatchFetch(
        base + (legal ? "/legal" : "") + "/report" + suffix,
    );
    privateHeaders(r);
    expect(r.status).toBe(200);
    const { document: d } = parseHTML(await r.text());
    const form = d.querySelector(".write-form")!;
    expect(d.querySelector(".page-heading bdi")?.textContent).toBe(
        comment ? "Synthetic author" : story.title,
    );
    expect(d.querySelector(".page-heading unsafe")).toBeNull();
    expect(d.body.textContent?.includes(story.body)).toBe(false);
    expect(d.body.textContent?.includes("Fixture comment body")).toBe(false);
    expect(form.querySelector("textarea")?.hasAttribute("required")).toBe(
        legal,
    );
    expect(form.querySelector("textarea")?.getAttribute("maxlength")).toBe(
        String(lang.report.limit),
    );
    expect(
        [...form.querySelectorAll("option")].map((o) =>
            o.getAttribute("value"),
        ),
    ).toEqual(Object.keys(lang.report.reasons[channel]));
    const cookie = r.headers
        .getSetCookie()
        .map((s) => s.split(";")[0])
        .join("; ");
    const token = form
        .querySelector("input[name=_token]")!
        .getAttribute("value")!;
    const key = form
        .querySelector("input[name=idempotency_key]")!
        .getAttribute("value")!;
    const action = form.getAttribute("action")!;
    expect(action).toBe(base + "/report/" + channel + suffix);
    const post = async (fields: Record<string, string> = {}, to = action) => {
        const res = await env.mf.dispatchFetch(to, {
            method: "POST",
            headers: {
                Origin: origin,
                Cookie: cookie,
                "Content-Type": "application/x-www-form-urlencoded",
            },
            body: new URLSearchParams({
                _token: token,
                idempotency_key: key,
                reason_code: "privacy",
                details: privateDetails,
                ...fields,
            }).toString(),
        });
        privateHeaders(res);
        const html = await res.text();
        expect(html.includes(privateDetails)).toBe(false);
        return { status: res.status, document: parseHTML(html).document };
    };
    return { post, action };
}

test("story report dialogs post independent community and legal forms without losing the first-party fallback", async () => {
    const response = await env.mf.dispatchFetch(
        base + "/confession/" + storyId,
    );
    expect(response.status).toBe(200);
    const { document } = parseHTML(await response.text());
    const cookie = response.headers
        .getSetCookie()
        .map((s) => s.split(";")[0])
        .join("; ");
    const keys = new Set<string>();
    for (const channel of ["community", "legal"] as const) {
        const legal = channel === "legal";
        const fallback =
            base + (legal ? "/legal" : "") + "/report/confession/" + storyId;
        const link = document.querySelector(
            '.report-choice-actions a[href="' + fallback + '"]',
        );
        const dialog = document.getElementById(
            link!.getAttribute("data-dialog-open")!,
        );
        expect(dialog?.querySelector("bdi")?.textContent).toBe(story.title);
        expect(dialog?.querySelector("unsafe")).toBeNull();
        expect(!!dialog?.querySelector(".status-warning")).toBe(legal);
        const form = dialog!.querySelector("form.write-form")!;
        expect(form.querySelector("textarea")?.hasAttribute("required")).toBe(
            legal,
        );
        expect(form.querySelector("textarea")?.id).toBe("details-" + channel);
        expect(form.querySelector("select")?.id).toBe("reason_code-" + channel);
        const action = form.getAttribute("action")!;
        expect(action).toBe(
            base + "/report/" + channel + "/confession/" + storyId,
        );
        const data = new URLSearchParams({
            reason_code: "privacy",
            details: privateDetails,
        });
        for (const field of form.querySelectorAll('input[type="hidden"]'))
            data.set(field.getAttribute("name")!, field.getAttribute("value")!);
        keys.add(data.get("idempotency_key")!);
        const result = await env.mf.dispatchFetch(action, {
            method: "POST",
            headers: {
                Origin: origin,
                Cookie: cookie,
                "Content-Type": "application/x-www-form-urlencoded",
            },
            body: data.toString(),
        });
        privateHeaders(result);
        expect(result.status).toBe(202);
        expect((await result.text()).includes(privateDetails)).toBe(false);
    }
    expect(keys.size).toBe(2);
});
test("tag-enabled stories keep both destinations but never embed report fields", async () => {
    const tagged = await lab([story], true, testKey, "compare", "both");
    try {
        const response = await tagged.mf.dispatchFetch(
            base + "/confession/" + storyId,
        );
        const { document } = parseHTML(await response.text());
        expect(
            document.querySelectorAll(".report-choice-actions a[href]"),
        ).toHaveLength(2);
        expect(
            document.querySelector(".report-choice-actions [data-dialog-open]"),
        ).toBeNull();
        expect(document.querySelector('textarea[name="details"]')).toBeNull();
    } finally {
        await tagged.mf.dispose();
    }
});

test("parallel reports deduplicate, conflicting re-use fails, a new fact reopens only its group", async () => {
    const { post } = await start();
    const outcomes = await Promise.all([post(), post()]);
    expect(outcomes.map((o) => o.status).sort()).toEqual([200, 202]);
    const duplicate = await post({ idempotency_key: nextKey() });
    expect(duplicate.status).toBe(200);
    expect(
        duplicate.document.querySelector(".submission-result p")?.textContent,
    ).toBe(lang.report.received_duplicate);
    expect((await post({ reason_code: "threat" })).status).toBe(409);
    const group = () =>
        env.db
            .prepare(
                "SELECT status,priority,urgent_reason,report_count,lock_version,resolution FROM reader_report_groups",
            )
            .first();
    expect(await group()).toMatchObject({
        priority: "urgent",
        urgent_reason: "privacy",
        report_count: 1,
        lock_version: 2,
    });
    await env.db
        .prepare(
            "UPDATE reader_report_groups SET status='resolved', resolution='dismiss'",
        )
        .run();
    const update = await post({
        reason_code: "spam",
        idempotency_key: nextKey(),
    });
    expect(update.status).toBe(202);
    expect(
        update.document.querySelector(".submission-result p")?.textContent,
    ).toBe(lang.report.received_updated);
    expect(await group()).toMatchObject({
        status: "pending",
        priority: "normal",
        urgent_reason: null,
        report_count: 2,
        lock_version: 3,
        resolution: null,
    });
    expect((await post()).status).toBe(429);
    expect(
        await env.db.prepare("SELECT status FROM stories").first("status"),
    ).toBe("public");
});

test("moderation and legal reports use separate queues, private details are sealed and comments point back to the story", async () => {
    const community = await start(false, true);
    const legal = await start(true, true);
    const other = await start(false, true);
    expect((await community.post({ reason_code: "threat" })).status).toBe(202);
    expect((await other.post()).status).toBe(202);
    const received = await legal.post({
        reason_code: "copyright",
        details: "<b>" + privateDetails + "</b>",
    });
    expect(received.status).toBe(202);
    expect(
        received.document
            .querySelector(".submission-result a")
            ?.getAttribute("href"),
    ).toBe(base + "/confession/" + storyId);
    expect(
        (
            await env.db
                .prepare(
                    "SELECT target_type,priority,urgent_reason,report_count FROM reader_report_groups ORDER BY channel",
                )
                .all()
        ).results,
    ).toEqual([
        {
            target_type: "comment",
            priority: "urgent",
            urgent_reason: "threat",
            report_count: 2,
        },
        {
            target_type: "comment",
            priority: "legal",
            urgent_reason: null,
            report_count: 1,
        },
    ]);
    const row = await env.db
        .prepare(
            "SELECT encrypted_details,payload_fingerprint FROM reader_report_submissions WHERE channel='legal'",
        )
        .first<{ encrypted_details: number[]; payload_fingerprint: string }>();
    const box = Buffer.from(row!.encrypted_details);
    expect(box.includes(privateDetails)).toBe(false);
    const material = createHmac("sha256", testKey)
        .update("reader-report-details:v1")
        .digest();
    const key = await crypto.subtle.importKey(
        "raw",
        material,
        "AES-GCM",
        false,
        ["decrypt"],
    );
    const clear = await crypto.subtle.decrypt(
        {
            name: "AES-GCM",
            iv: box.subarray(0, 12),
            additionalData: Buffer.from(row!.payload_fingerprint),
        },
        key,
        box.subarray(12),
    );
    expect(new TextDecoder().decode(clear)).toBe(privateDetails);
});

test("reports reject missing legal justification, mixed channels, oversized fields, missing CSRF and untrusted keys", async () => {
    const { post } = await start(true);
    for (const fields of [
        { details: "  " },
        { details: "<b></b>" },
        { details: "x".repeat(lang.report.limit + 1) },
        { reason_code: "spam" },
        { idempotency_key: "bad" },
    ]) {
        expect((await post(fields)).status).toBe(422);
    }
    const community = await start();
    expect((await community.post({ _token: "" })).status).toBe(403);
    expect((await community.post({ reason_code: "court_order" })).status).toBe(
        422,
    );
    expect((await community.post({ "details[]": "invalid" })).status).toBe(422);
    expect(
        await env.db
            .prepare("SELECT count(*) n FROM reader_report_groups")
            .first("n"),
    ).toBe(0);
    expect((await community.post({ details: "" })).status).toBe(202);
    expect(
        await env.db
            .prepare("SELECT encrypted_details FROM reader_report_submissions")
            .first("encrypted_details"),
    ).toBeNull();
});

test("wrong locale, future, withdrawn and unapproved targets cannot be reported even after a valid GET", async () => {
    const c = await start(false, true);
    const s = await start();
    expect(
        (await env.mf.dispatchFetch(path.replace("/az/", "/en/"))).status,
    ).toBe(404);
    await env.db.prepare("UPDATE reader_comments SET approved=0").run();
    expect((await c.post()).status).toBe(404);
    await env.db.prepare("UPDATE reader_comments SET approved=1").run();
    await env.db
        .prepare("UPDATE stories SET published_at='2028-01-01 00:00:00'")
        .run();
    expect((await env.mf.dispatchFetch(path)).status).toBe(404);
    await env.db
        .prepare("UPDATE stories SET published_at=?,status='withdrawn'")
        .bind(now)
        .run();
    expect((await s.post()).status).toBe(404);
    expect((await c.post()).status).toBe(404);
    expect(
        await env.db
            .prepare("SELECT count(*) n FROM reader_report_submissions")
            .first("n"),
    ).toBe(0);
});
