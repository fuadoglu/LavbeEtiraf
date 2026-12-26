import { randomUUID, randomBytes } from "node:crypto";
import { parseHTML } from "linkedom";
import { describe, expect, test } from "vitest";
import { hash, lab, now, origin } from "./lab";
import { lang, languages } from "../src/data";
import { description } from "../src/detail-data";

const l = lang("az")!,
    d = l.detail;
const row = (category_key = "family") => ({
    locale: l.code,
    category_key,
    subtopic: category_key === "family" ? "mother" : null,
    public_id: randomUUID(),
    status: "public",
    title: "Sample " + category_key,
    published_at: "2026-12-01 10:15:30",
    body: "Synthetic reader sample.",
    author_alias: "Synthetic #" + randomUUID(),
});
const base = origin + "/" + l.segment,
    url = (id: string) => base + "/confession/" + id;
const key = () => randomBytes(16).toString("hex"),
    token = () => randomBytes(32).toString("base64url");
const csrf = token();
const identity = () =>
    "__Host-lavbe-csrf=" + csrf + "; __Host-lavbe-session=" + token();
function request(cookie: string, fields: Record<string, string>) {
    return {
        method: "POST",
        redirect: "manual" as const,
        headers: {
            Origin: origin,
            Cookie: cookie,
            "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ _token: csrf, ...fields }).toString(),
    };
}
const publicComment =
    "INSERT INTO reader_comments(story,public_id,parent,author_alias,status,approved,body,published_at) VALUES (?,?,?,'Participant','public',1,?,?)";

function expectCommentNotice(doc: Document, id: string, language = l) {
    const field = doc.querySelector("textarea#" + id)!;
    const form = field.closest("form")!;
    const notice = form.querySelector(".comment-age-notice[data-nosnippet]")!;
    const age = id + "-age";
    const correction = id === "correct-body";
    expect(doc.querySelectorAll("#" + age)).toHaveLength(1);
    expect(notice.querySelector("p#" + age)?.textContent).toBe(
        language.detail.comment_age_notice,
    );
    expect(field.getAttribute("aria-describedby")).toBe(
        correction ? "discussion-error " + age : age,
    );
    if (correction)
        expect(
            doc.querySelectorAll('#discussion-error[role="alert"]'),
        ).toHaveLength(1);
    expect(form.querySelector("input[type=checkbox][required]")).toBeNull();
    const links = notice.querySelectorAll(".comment-age-links a");
    expect(links).toHaveLength(2);
    for (const [i, key] of (["terms", "community"] as const).entries()) {
        const a = links[i]!;
        expect(new URL(a.getAttribute("href")!, origin).href).toBe(
            origin + "/" + language.segment + "/legal/" + key,
        );
        expect(a.textContent?.trim()).toBe(language.legal[key].title);
        expect(a.getAttribute("target")).toBe("_blank");
        expect(a.getAttribute("rel")?.split(/\s+/)).toEqual(
            expect.arrayContaining(["noopener", "noreferrer"]),
        );
    }
}

test("localized 18+ notices stay with each comment, reply and author response in all 17 languages", async () => {
    const stories = languages.map(({ code }) => ({ ...row(), locale: code }));
    const { db, mf } = await lab(stories);
    const owner = identity();
    const session = owner.split("__Host-lavbe-session=")[1]!;
    const roots = stories.map(() => randomUUID());
    try {
        expect(languages).toHaveLength(17);
        await db.batch(
            roots.flatMap((root, i) => [
                db.prepare(publicComment).bind(i + 1, root, null, "Root", now),
                db
                    .prepare(
                        "INSERT INTO ownership(story,session_hash,recovery_hash) VALUES(?,?,?)",
                    )
                    .bind(i + 1, hash("session:" + session), hash(token())),
            ]),
        );
        for (const [i, language] of languages.entries()) {
            const target =
                origin +
                "/" +
                language.segment +
                "/confession/" +
                stories[i]!.public_id;
            const read = async (path: string, Cookie?: string) => {
                const response = await mf.dispatchFetch(path, {
                    headers: Cookie ? { Cookie } : {},
                });
                expect(response.status).toBe(200);
                return parseHTML(await response.text()).document;
            };
            expect(language.detail.comment_age_notice).toContain("18");
            const guest = await read(target);
            expectCommentNotice(guest, "comment-body-new", language);
            expectCommentNotice(guest, "comment-body-" + roots[i], language);
            expectCommentNotice(
                await read(target + "/comment"),
                "comment-body",
                language,
            );
            const author = await read(target, owner);
            expectCommentNotice(author, "response-body-" + roots[i], language);
            const continuation = author
                .querySelector("#continuation-body")!
                .closest("form")!;
            expect(
                continuation.querySelector(".comment-age-notice"),
            ).toBeNull();
            expect(
                continuation.querySelector(
                    "[name=confirm_continuation][required]",
                ),
            ).not.toBeNull();
        }
    } finally {
        await mf.dispose();
    }
});

describe("Public confession detail", () => {
    test("approved prose, localized dates, canonical and share metadata, safe links and diverse recommendations survive a withdrawal", async () => {
        const source = {
            ...row(),
            title: "Topic <script>no</script>",
            body:
                "Synthetic <img src=x>\nline\n\n" +
                "native ".repeat(14) +
                "ends here. " +
                "second ".repeat(19),
        };
        const pool = [
            "relationships",
            "grief",
            "life-changes",
            "work",
            "identity",
            "education",
            "values",
        ].map((v) => row(v));
        const blocked = [
            { ...row("everyday"), locale: "en" },
            { ...row("friends"), status: "hidden" },
            { ...row("money"), published_at: "2099-01-01 00:00:00" },
            row(),
        ];
        const { db, mf } = await lab([source, ...pool, ...blocked]);
        try {
            await db
                .prepare(
                    "UPDATE stories SET unique_read_count=1234,author_display_name=?,public_updated_at=?,active_supports=4 WHERE id=1",
                )
                .bind("Test name", now)
                .run();
            const canonical = url(source.public_id),
                response = await mf.dispatchFetch(
                    canonical + "?utm_source=ignored",
                );
            expect(response.status).toBe(200);
            expect(response.headers.get("Cache-Control")).toContain("no-store");
            expect(response.headers.get("X-Robots-Tag")).toBe("index, follow");
            const html = await response.text(),
                { document } = parseHTML(html);
            expect(document.querySelectorAll("main h1")).toHaveLength(1);
            expect(
                document.querySelector("#confession-title")?.textContent,
            ).toBe(source.title);
            expect(
                document.querySelector(".confession-author-meta bdi")
                    ?.textContent,
            ).toBe("Test name");
            expect(
                document.querySelector(".confession-author-meta time")
                    ?.textContent,
            ).toBe("1 " + d.months[11] + " 2026");
            expect(
                document.querySelectorAll(
                    ".confession-text .confession-body p",
                ),
            ).toHaveLength(2);
            expect(
                document.querySelectorAll(".confession-text br"),
            ).toHaveLength(1);
            expect(
                document.querySelector(
                    ".confession-detail img,.confession-detail script",
                ),
            ).toBeNull();
            expect(
                document.querySelectorAll(".confession-breadcrumb a"),
            ).toHaveLength(3);
            expect(
                document
                    .querySelector("link[rel=canonical]")
                    ?.getAttribute("href"),
            ).toBe(canonical);
            expect(
                document
                    .querySelector("meta[name=description]")
                    ?.getAttribute("content"),
            ).toBe(
                "Synthetic <img src=x> line " +
                    "native ".repeat(14) +
                    "ends here.",
            );
            expect(
                document
                    .querySelector('meta[property="article:modified_time"]')
                    ?.getAttribute("content"),
            ).toBe("2026-12-16T12:00:00+00:00");
            expect(
                document
                    .querySelector("[data-share-url]")
                    ?.getAttribute("data-share-url"),
            ).toBe(canonical);
            expect(
                document.querySelector("[data-support-stat]")?.textContent,
            ).toBe("4");
            expect(
                document.querySelector(".confession-stats .story-stat")
                    ?.textContent,
            ).toBe("1,234");
            const report = document.querySelectorAll(
                ".report-choice-actions a",
            );
            expect([...report].map((a) => a.getAttribute("href"))).toEqual([
                base + "/report/confession/" + source.public_id,
                base + "/legal/report/confession/" + source.public_id,
            ]);
            const json = JSON.parse(
                document.querySelector('script[type="application/ld+json"]')!
                    .textContent!,
            );
            expect(json.name).toBe(source.title);
            expect(json.breadcrumb.itemListElement.at(-1).item).toBe(canonical);
            const picks = (doc: typeof document) =>
                [...doc.querySelectorAll(".recommended-story-link")].map((a) =>
                    a.getAttribute("href"),
                );
            const selected = picks(document);
            expect(selected).toHaveLength(d.recommendations);
            const categories = selected.map(
                (href) =>
                    pool.find((r) => url(r.public_id) === href)?.category_key,
            );
            expect(categories).not.toContain(undefined);
            expect(new Set(categories).size).toBe(selected.length);
            expect(categories.some((k) => !d.related.family.includes(k!))).toBe(
                true,
            );
            const returned = response.headers
                .getSetCookie()
                .find((s) => s.startsWith("__Host-lavbe-recent="));
            expect(returned).toContain("HttpOnly");
            const headers = { Cookie: returned!.split(";")[0]! };
            const again = await mf.dispatchFetch(canonical, { headers });
            expect(picks(parseHTML(await again.text()).document)).toEqual(
                selected,
            );
            await db
                .prepare(
                    "UPDATE stories SET status='withdrawn' WHERE public_id=?",
                )
                .bind(selected[0]!.split("/").pop()!)
                .run();
            const after = await mf.dispatchFetch(canonical, { headers });
            expect(picks(parseHTML(await after.text()).document)).not.toContain(
                selected[0],
            );
            const preload = await mf.dispatchFetch(canonical, {
                headers: { Purpose: "prefetch" },
            });
            expect(
                preload.headers
                    .getSetCookie()
                    .some((v) => v.startsWith("__Host-lavbe-recent=")),
            ).toBe(false);
        } finally {
            await mf.dispose();
        }
    });
    test("description bounds respect Unicode, complete sentences and word boundaries", () => {
        expect(description("example\n \ttext", 50)).toBe("example text");
        expect(description("二三四五六七。八九十十一", 10)).toBe(
            "二三四五六七。",
        );
        expect(description("𐐷".repeat(20), 8)).toBe("𐐷".repeat(7) + "…");
        expect(description("I saw six sunflowers", 13)).toBe("I saw six…");
    });
    test("paginates public continuations, public root comments and their own approved replies separately", async () => {
        const source = row(),
            { db, mf } = await lab([source]);
        const canonical = url(source.public_id),
            root = randomUUID();
        try {
            const query = (id: string, parent: number | null, body: string) =>
                db.prepare(publicComment).bind(1, id, parent, body, now);
            await db.batch(
                Array.from({ length: d.comments + 1 }, (_, i) =>
                    query(i === 0 ? root : randomUUID(), null, "Root " + i),
                ),
            );
            await db.batch(
                Array.from({ length: d.replies + 1 }, (_, i) =>
                    query(randomUUID(), 1, "Reply " + i),
                ),
            );
            await db.batch(
                Array.from({ length: d.continuations + 1 }, (_, i) =>
                    db
                        .prepare(
                            "INSERT INTO reader_continuations(story,status,approved,body,published_at) VALUES(1,'public',1,?,?)",
                        )
                        .bind("Series " + i, now),
                ),
            );
            await db.batch([
                db.prepare(
                    "UPDATE reader_comments SET response='Public response',response_approved=1 WHERE id=1",
                ),
                db.prepare(
                    "UPDATE reader_comments SET response='Excluded pending response' WHERE id=2",
                ),
                db.prepare("UPDATE reader_comments SET origin='ai' WHERE id=3"),
                db
                    .prepare(
                        "INSERT INTO reader_continuations(story,status,approved,body,published_at) VALUES(1,'public',0,'Excluded continuation',?)",
                    )
                    .bind(now),
                db
                    .prepare(
                        "INSERT INTO reader_comments(story,public_id,author_alias,status,approved,body,published_at) VALUES(1,?,'Bot','public',0,'Excluded root',?)",
                    )
                    .bind(randomUUID(), now),
                db
                    .prepare(
                        "INSERT INTO reader_comments(story,public_id,parent,author_alias,status,approved,body,published_at) VALUES(1,?,1,'Bot','hidden',1,'Excluded child',?)",
                    )
                    .bind(randomUUID(), now),
                query(
                    randomUUID(),
                    d.comments + d.replies + 3,
                    "Excluded orphan",
                ),
            ]);
            const first = await mf.dispatchFetch(canonical);
            const text = await first.text(),
                doc = parseHTML(text).document;
            expect(first.status).toBe(200);
            expect(text.includes("Excluded")).toBe(false);
            expect(
                doc.querySelector(".author-response")?.textContent,
            ).toContain("Public response");
            expect(doc.querySelector(".story-stat-link")?.textContent).toBe(
                String(d.comments),
            );
            expect(
                doc.querySelectorAll(".comment-card:not(.comment-reply-card)"),
            ).toHaveLength(d.comments);
            expect(doc.querySelectorAll(".comment-reply-card")).toHaveLength(
                d.preview,
            );
            expect(
                doc.querySelectorAll(
                    ".confession-continuations .participation-card",
                ),
            ).toHaveLength(d.continuations);
            expect(
                doc
                    .querySelector(".comment-more-replies")
                    ?.getAttribute("href"),
            ).toBe(canonical + "?thread=" + root + "#comment-" + root);
            const expanded = await mf.dispatchFetch(
                canonical +
                    "?thread=" +
                    root +
                    "&reply_page=2&continuations_page=2",
            );
            const page = parseHTML(await expanded.text()).document;
            expect(page.querySelectorAll(".comment-reply-card")).toHaveLength(
                1,
            );
            expect(
                page.querySelector(".comment-reply-card .confession-body")
                    ?.textContent,
            ).toBe("Reply " + d.replies);
            expect(
                page.querySelector(".confession-continuations .confession-body")
                    ?.textContent,
            ).toBe("Series " + d.continuations);
            expect(
                page.querySelector("link[rel=canonical]")?.getAttribute("href"),
            ).toBe(canonical);
            const second = await mf.dispatchFetch(
                canonical + "?comments_page=2",
            );
            expect(
                parseHTML(await second.text()).document.querySelectorAll(
                    ".comment-card",
                ),
            ).toHaveLength(1);
            for (const bad of [
                "comments_page=0",
                "comments_page=1&comments_page=2",
                "comments_page[]=1",
                "comments_page=3",
                "continuations_page=3",
                "thread=" + root + "&reply_page=3",
                "reply_page=1",
                "reply_page=12",
                "thread=invalid&reply_page=2",
                "thread=" + randomUUID() + "&reply_page=1",
                "thread=" + root + "&thread=" + root + "&reply_page=2",
                "thread[]=" + root + "&reply_page=2",
                "thread=" + root + "&thread[]=1&reply_page=2",
            ]) {
                expect(
                    (await mf.dispatchFetch(canonical + "?" + bad)).status,
                ).toBe(404);
            }
        } finally {
            await mf.dispose();
        }
    });
    test("guest submission remains private, with idempotency, rotating recovery and owner-only withdrawal", async () => {
        const source = row(),
            { db, mf } = await lab([source]),
            target = url(source.public_id);
        const owner = identity(),
            stranger = identity();
        try {
            const fields = {
                body: "Unpublished private sample.",
                remember_device: "1",
                idempotency_key: key(),
            };
            const send = (f: typeof fields) =>
                mf.dispatchFetch(target + "/comments", request(owner, f));
            const badCsrf = await mf.dispatchFetch(
                target + "/comments",
                request(owner, { ...fields, _token: token() }),
            );
            expect(badCsrf.status).toBe(403);
            const submitted = await send(fields);
            expect(submitted.status).toBe(201);
            expect(submitted.headers.get("Cache-Control")).toContain(
                "no-store",
            );
            const device = submitted.headers
                .getSetCookie()
                .find((s) => s.startsWith("__Host-lavbe-device="))!
                .split(";")[0]!;
            const result = parseHTML(await submitted.text()).document;
            const status = result
                .querySelector('main a[href*="/comment/"]')!
                .getAttribute("href")!;
            const code = result.querySelector("code")!.textContent!;
            expect(code).toHaveLength(43);
            expect(status).not.toContain(code);
            const repeat = await send(fields);
            expect(repeat.status).toBe(201);
            expect(
                parseHTML(await repeat.text()).document.querySelector("code"),
            ).toBeNull();
            expect(
                (await send({ ...fields, body: "Changed payload" })).status,
            ).toBe(409);
            const oversized = await send({
                ...fields,
                idempotency_key: key(),
                body: "x".repeat(d.commentLength + 1),
            });
            expect(oversized.status).toBe(422);
            expect(oversized.headers.get("Cache-Control")).toContain(
                "no-store",
            );
            expect(oversized.headers.get("X-Robots-Tag")).toContain("noindex");
            const error = parseHTML(await oversized.text()).document;
            expectCommentNotice(error, "correct-body");
            expect(
                error.querySelector('main [role="alert"]')?.textContent,
            ).toBe(
                l.validation.max.string.replace(
                    ":max",
                    String(d.commentLength),
                ),
            );
            expect(
                error.querySelector('main a[href$="#comments"]'),
            ).not.toBeNull();
            const correction = error.querySelector(
                "main textarea#correct-body",
            )!;
            expect(correction.textContent).toBe(
                "x".repeat(d.commentLength + 1),
            );
            expect(correction.hasAttribute("autofocus")).toBe(true);
            expect(correction.getAttribute("data-codepoint-limit")).toBe(
                String(d.commentLength),
            );
            correction.remove();
            expect(error.body.textContent).not.toContain(
                "x".repeat(d.commentLength + 1),
            );
            const stored = await db
                .prepare(
                    "SELECT count(*) n,status,approved,recovery_hash FROM reader_comments",
                )
                .first();
            expect(stored).toMatchObject({
                n: 1,
                status: "unpublished",
                approved: 0,
            });
            expect(stored!.recovery_hash).not.toBe(code);
            const publicPage = await mf.dispatchFetch(target, {
                headers: { Cookie: owner },
            });
            expect((await publicPage.text()).includes(fields.body)).toBe(false);
            const read = (Cookie: string) =>
                mf.dispatchFetch(status, { headers: { Cookie } });
            expect((await read(stranger)).status).toBe(404);
            expect((await read(device)).status).toBe(200);
            expect(await (await read(owner)).text()).toContain(fields.body);
            const recover = (Cookie: string) =>
                mf.dispatchFetch(
                    status + "/recover",
                    request(Cookie, { recovery_code: code }),
                );
            const recovered = await recover(stranger);
            expect(recovered.status).toBe(200);
            const newCode = parseHTML(
                await recovered.text(),
            ).document.querySelector("code")?.textContent;
            expect(newCode).toHaveLength(43);
            expect(newCode).not.toBe(code);
            expect((await recover(owner)).status).toBe(404);
            expect((await read(owner)).status).toBe(404);
            expect((await read(device)).status).toBe(404);
            const rotatedCookie = recovered.headers
                .getSetCookie()
                .find((s) => s.startsWith("__Host-lavbe-session="))!
                .split(";")[0]!;
            const rotated = "__Host-lavbe-csrf=" + csrf + "; " + rotatedCookie;
            expect((await read(stranger)).status).toBe(404);
            expect((await read(rotated)).status).toBe(200);
            const withdraw = { idempotency_key: key(), confirm_withdraw: "1" };
            const submit = (Cookie: string) =>
                mf.dispatchFetch(
                    status + "/withdraw",
                    request(Cookie, withdraw),
                );
            expect((await submit(owner)).status).toBe(404);
            expect((await submit(stranger)).status).toBe(404);
            expect((await submit(rotated)).status).toBe(302);
            expect((await submit(rotated)).status).toBe(302);
            expect(
                await db
                    .prepare("SELECT status,approved FROM reader_comments")
                    .first(),
            ).toMatchObject({ status: "withdrawn", approved: 0 });
        } finally {
            await mf.dispose();
        }
    });
    test("same-story roots only, closed discussions and idempotent reactions on approved replies", async () => {
        const source = row(),
            other = row(),
            { db, mf } = await lab([source, other]),
            cookie = identity();
        const root = randomUUID(),
            reply = randomUUID(),
            canonical = url(source.public_id);
        try {
            await db.batch([
                db.prepare(publicComment).bind(1, root, null, "Root", now),
                db.prepare(publicComment).bind(1, reply, 1, "Reply", now),
            ]);
            const post = (url: string, parent: string) =>
                mf.dispatchFetch(
                    url + "/comments",
                    request(cookie, {
                        idempotency_key: key(),
                        body: "Submitted reply",
                        parent_public_id: parent,
                    }),
                );
            expect((await post(url(other.public_id), root)).status).toBe(404);
            expect((await post(canonical, reply)).status).toBe(404);
            expect((await post(canonical, root)).status).toBe(201);
            await db
                .prepare("UPDATE stories SET reviews_open=0 WHERE id=1")
                .run();
            expect((await post(canonical, root)).status).toBe(409);
            const closed = parseHTML(
                await (await mf.dispatchFetch(canonical)).text(),
            ).document;
            expect(
                closed.querySelector(
                    "#comment-composer,.comment-reply-composer,.comment-age-notice",
                ),
            ).toBeNull();
            const command = key(),
                react = (action: string, k: string) =>
                    mf.dispatchFetch(
                        canonical +
                            "/comments/" +
                            reply +
                            "/reaction?thread=" +
                            root +
                            "&tracking=no",
                        request(cookie, { idempotency_key: k, action }),
                    );
            const first = await react("react", command);
            expect(first.status).toBe(302);
            expect(first.headers.get("Location")).toBe(
                canonical + "?thread=" + root + "#comment-" + reply,
            );
            expect((await react("react", command)).status).toBe(302);
            expect((await react("unreact", command)).status).toBe(409);
            const reactions = () =>
                db
                    .prepare(
                        "SELECT reaction_count FROM reader_comments WHERE public_id=?",
                    )
                    .bind(reply)
                    .first("reaction_count");
            expect(await reactions()).toBe(1);
            expect((await react("unreact", key())).status).toBe(302);
            expect((await react("react", command)).status).toBe(302);
            expect(await reactions()).toBe(0);
            await db
                .prepare(
                    "UPDATE reader_comments SET status='hidden' WHERE id=1",
                )
                .run();
            expect((await react("react", key())).status).toBe(404);
            const hidden = await mf.dispatchFetch(
                canonical + "?thread=" + root,
            );
            expect(
                parseHTML(await hidden.text()).document.querySelector(
                    ".comment-card",
                ),
            ).toBeNull();
        } finally {
            await mf.dispose();
        }
    });
});

describe("Confession author participation", () => {
    async function setup() {
        const story = row(),
            { db, mf } = await lab([story]);
        const owner = identity(),
            session = owner.split("__Host-lavbe-session=")[1]!;
        const root = randomUUID(),
            urlBase = url(story.public_id);
        await db.batch([
            db
                .prepare(
                    "INSERT INTO ownership(story,session_hash,recovery_hash) VALUES(1,?,?)",
                )
                .bind(hash("session:" + session), hash(token())),
            db
                .prepare(publicComment)
                .bind(1, root, null, "Public reader comment", now),
        ]);
        const post = (
            path: string,
            cookie: string,
            f: Record<string, string>,
        ) => mf.dispatchFetch(urlBase + path, request(cookie, f));
        const read = async (Cookie: string) =>
            parseHTML(
                await (
                    await mf.dispatchFetch(urlBase, { headers: { Cookie } })
                ).text(),
            ).document;
        return { db, mf, owner, root, post, read };
    }
    test("missing confirmation keeps continuation text private and permits correction", async () => {
        const { db, mf, owner, post } = await setup();
        try {
            const fields = {
                body: "Synthetic continuation",
                confirm_continuation: "1",
                idempotency_key: key(),
            };
            const invalid = await post("/continuations", owner, {
                ...fields,
                confirm_continuation: "0",
            });
            expect(invalid.status).toBe(422);
            const error = parseHTML(await invalid.text()).document;
            expect(error.querySelector(".comment-age-notice")).toBeNull();
            expect(
                error.querySelector('main [role="alert"]')?.textContent,
            ).toBe(l.validation.accepted);
            expect(
                error.querySelector(
                    'main a[href$="#owner-continuation-heading"]',
                ),
            ).not.toBeNull();
            const editor = error.querySelector("main textarea#correct-body")!;
            expect(editor.getAttribute("aria-describedby")).toBe(
                "discussion-error",
            );
            expect(editor.textContent).toBe(fields.body);
            expect(
                error.querySelector("[name=confirm_continuation][autofocus]"),
            ).not.toBeNull();
            editor.remove();
            expect(error.body.textContent).not.toContain(fields.body);
            expect(
                await db
                    .prepare("SELECT count(*) n FROM reader_continuations")
                    .first("n"),
            ).toBe(0);
            expect((await post("/continuations", owner, fields)).status).toBe(
                201,
            );
        } finally {
            await mf.dispose();
        }
    });
    test("invalid replies and author responses retain their target and both descriptions", async () => {
        const { mf, owner, post, root } = await setup();
        try {
            for (const [path, cookie, field] of [
                ["/comments", identity(), "parent_public_id"],
                [
                    "/comments/" + root + "/response",
                    owner,
                    "response_comment_public_id",
                ],
            ] as const) {
                const response = await post(path, cookie, {
                    [field]: root,
                    body: "",
                    idempotency_key: key(),
                });
                expect(response.status).toBe(422);
                const doc = parseHTML(await response.text()).document;
                expectCommentNotice(doc, "correct-body");
                expect(
                    doc
                        .querySelector('main input[name="' + field + '"]')
                        ?.getAttribute("value"),
                ).toBe(root);
            }
        } finally {
            await mf.dispose();
        }
    });
    test("only the current owner can submit a continuation, and approval is separate", async () => {
        const { db, mf, owner, post, read } = await setup();
        try {
            const fields = {
                body: "Synthetic continuation",
                confirm_continuation: "1",
                idempotency_key: key(),
            };
            expect(
                (await read(identity())).querySelector("#continuation-body"),
            ).toBeNull();
            const form = (await read(owner)).querySelector(
                "#continuation-body",
            );
            expect(form?.getAttribute("data-codepoint-limit")).toBe(
                String(d.continuationLength),
            );
            const unauthorized = await post(
                "/continuations",
                identity(),
                fields,
            );
            expect(unauthorized.status).toBe(404);
            const submitted = await post("/continuations", owner, fields);
            expect(submitted.status).toBe(201);
            expect(
                (await submitted.text()).includes(d.continuation_pending),
            ).toBe(true);
            expect((await post("/continuations", owner, fields)).status).toBe(
                201,
            );
            expect(
                await db
                    .prepare(
                        "SELECT count(*) n,status,approved FROM reader_continuations",
                    )
                    .first(),
            ).toMatchObject({ n: 1, status: "unpublished", approved: 0 });
            expect(
                (await read(identity())).querySelector(
                    ".confession-continuations",
                ),
            ).toBeNull();
            await db
                .prepare(
                    "UPDATE reader_continuations SET status='public',approved=1,published_at=?",
                )
                .bind(now)
                .run();
            expect(
                (await read(identity())).querySelector(
                    ".confession-continuations .confession-body",
                )?.textContent,
            ).toBe(fields.body);
        } finally {
            await mf.dispose();
        }
    });
    test("pending author replies are editable only with the current revision, never exposed to readers, and hidden comments are ineligible", async () => {
        const { db, mf, owner, post, read, root } = await setup();
        try {
            const path = "/comments/" + root + "/response",
                fields = { body: "Pending response", idempotency_key: key() };
            const guest = identity();
            expect(
                (await read(guest)).querySelector(".comment-inline-form"),
            ).toBeNull();
            expect((await post(path, guest, fields)).status).toBe(404);
            const form = (await read(owner)).querySelector(
                ".comment-inline-form",
            );
            expect(form?.getAttribute("action")).toContain(path);
            expect((await post(path, owner, fields)).status).toBe(302);
            const hidden = await read(guest);
            expect(hidden.querySelector(".author-response")).toBeNull();
            expect(hidden.body.textContent?.includes(fields.body)).toBe(false);
            const pending = (await read(owner)).querySelector(
                ".comment-inline-form",
            );
            expect(pending?.querySelector("textarea")?.textContent).toBe(
                fields.body,
            );
            const prior = pending!
                .querySelector("input[name=replace_revision]")!
                .getAttribute("value")!;
            const replacement = {
                body: "Revised response",
                replace_revision: prior,
                idempotency_key: key(),
            };
            expect((await post(path, owner, replacement)).status).toBe(302);
            expect(
                (
                    await post(path, owner, {
                        ...replacement,
                        idempotency_key: key(),
                    })
                ).status,
            ).toBe(409);
            expect(
                (
                    await db
                        .prepare(
                            "SELECT revision,status FROM reader_response_revisions ORDER BY revision",
                        )
                        .all()
                ).results,
            ).toEqual([
                { revision: 1, status: "cancelled" },
                { revision: 2, status: "pending" },
            ]);
            await db
                .prepare(
                    "UPDATE reader_comments SET status='hidden' WHERE id=1",
                )
                .run();
            expect((await post(path, owner, replacement)).status).toBe(404);
            expect(
                (await read(owner)).body.textContent?.includes(
                    replacement.body,
                ),
            ).toBe(false);
        } finally {
            await mf.dispose();
        }
    });
});

test("standalone comment and recovery forms enforce visibility, existence and private headers", async () => {
    const source = row(),
        hidden = { ...row(), status: "hidden" },
        unpublished = { ...row(), status: "unpublished" };
    const { db, mf } = await lab([source, hidden, unpublished]);
    try {
        const check = async (path: string, status: number) => {
            const res = await mf.dispatchFetch(path, { redirect: "manual" });
            expect(res.status).toBe(status);
            expect(res.headers.get("Cache-Control")).toContain("private");
            expect(res.headers.get("Cache-Control")).toContain("no-store");
            expect(res.headers.get("Pragma")).toBe("no-cache");
            expect(res.headers.get("X-Robots-Tag")).toContain("noindex");
            expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");
            return parseHTML(await res.text()).document;
        };
        const canonical = url(source.public_id);
        const open = await check(canonical + "/comment", 200);
        const form = open.querySelector("form.participation-form");
        expect(form?.getAttribute("method")).toBe("post");
        expect(form?.getAttribute("action")).toBe(canonical + "/comments");
        expect(form?.querySelector("textarea[name=body]")).not.toBeNull();
        expect(
            form
                ?.querySelector("input[name=comment_scope]")
                ?.getAttribute("value"),
        ).toBe("standalone");
        expect(
            !!form?.querySelector("input[name=_token]")?.getAttribute("value"),
        ).toBe(true);
        expect(
            !!form
                ?.querySelector("input[name=idempotency_key]")
                ?.getAttribute("value"),
        ).toBe(true);
        for (const address of [
            url(hidden.public_id),
            url(unpublished.public_id),
            url(randomUUID()),
            canonical.replace("/az/", "/en/"),
        ])
            await check(address + "/comment", 404);
        await db.prepare("UPDATE stories SET reviews_open=0 WHERE id=1").run();
        const closed = await check(canonical + "/comment", 200);
        expect(closed.querySelector("form.participation-form")).toBeNull();
        expect(closed.querySelector(".comment-age-notice")).toBeNull();
        expect(
            closed
                .querySelector("main")
                ?.textContent?.includes(d.comments_closed),
        ).toBe(true);
        const comment = randomUUID(),
            target = base + "/comment/" + comment;
        await check(target, 404);
        await check(target + "/recover", 404);
        await db
            .prepare(
                "INSERT INTO reader_comments(story,public_id,author_alias,status,approved,body) VALUES(1,?,'Test participant','unpublished',0,'Private synthetic reply')",
            )
            .bind(comment)
            .run();
        await check(target, 404);
        const recovery = await check(target + "/recover", 200);
        expect(
            recovery
                .querySelector("main")
                ?.textContent?.includes("Private synthetic reply"),
        ).toBe(false);
        const restore = recovery.querySelector("form.write-form");
        expect(restore?.getAttribute("action")).toBe(target + "/recover");
        expect(restore?.getAttribute("method")).toBe("post");
        expect(
            !!restore
                ?.querySelector("input[name=_token]")
                ?.getAttribute("value"),
        ).toBe(true);
        const code = restore?.querySelector("input[name=recovery_code]");
        expect(code?.getAttribute("type")).toBe("password");
        expect(code?.getAttribute("autocomplete")).toBe("off");
        expect(code?.getAttribute("value")).toBeNull();
    } finally {
        await mf.dispose();
    }
});

test("the transfer view keeps exact string keys and does not require the rotation index", async () => {
    const main = row("family"),
        other = row("work");
    const { db, mf } = await lab([main, other]);
    try {
        const { detailQueries } = await import("../src/detail-data");
        await db.prepare("ALTER TABLE stories RENAME TO backing").run();
        await db
            .prepare(
                "CREATE VIEW stories AS SELECT printf('%020d',9007199254740992+id) id,public_id,locale,category_key,active_supports,unique_read_count,title,body,status,deleted_at,published_at,approved,ever_public,public_revision,author_display_name FROM backing",
            )
            .run();
        const rows = await detailQueries(
            db,
            now,
            l,
            "00009007199254740993",
            "family",
        )[3]!.all<{ id: string }>();
        expect(rows.results.map((r) => r.id)).toEqual([
            "00009007199254740994",
            "00009007199254740994",
        ]);
    } finally {
        await mf.dispose();
    }
}, 90000);

test("the reserved slot covers older language batches even with large gaps in IDs", async () => {
    const { detailQueries, selectCandidates } =
        await import("../src/detail-data");
    const { insert, values } = await import("./lab");
    const topics = Object.keys(l.categories);
    const sample = topics.flatMap((key, i) =>
        Array.from({ length: 6 }, (_, j) => ({
            ...row(key),
            id: 100000 * i + 1 + j,
        })),
    );
    const { db, mf } = await lab();
    try {
        const sql = insert
            .replace("stories (", "stories (id,")
            .replace("VALUES (", "VALUES (?,");
        const chosen = new Set<string>();
        for (let start = 0; start < sample.length; start += 12) {
            await db.batch(
                sample
                    .slice(start, start + 12)
                    .map((r) => db.prepare(sql).bind(r.id, ...values(r))),
            );
        }
        for (let start = 0; start < sample.length; start += 12) {
            const chunk = sample.slice(start, start + 12);
            const responses = await db.batch<
                import("../src/detail-data").Candidate
            >(
                chunk.map(
                    (r) => detailQueries(db, now, l, r.id, r.category_key)[3]!,
                ),
            );
            for (const [j, result] of responses.entries()) {
                const current = chunk[j]!;
                const selected = selectCandidates(
                    result.results,
                    current as import("../src/detail-data").ReaderStory,
                    l,
                    new Map(),
                );
                expect(selected).toHaveLength(3);
                expect(selected[0]!.pass).toBe(-1);
                expect(selected[0]!.category_key).not.toEqual(
                    current.category_key,
                );
                chosen.add(selected[0]!.public_id);
            }
        }
        expect(chosen.size).toBe(sample.length);
    } finally {
        await mf.dispose();
    }
}, 90000);
