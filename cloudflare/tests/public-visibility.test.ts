import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { submissionKind, visible, visibleAs } from "../src/data";
import { randomBytes, randomUUID } from "node:crypto";
import { lab, origin, now } from "./lab";
import catalog from "../.generated/catalog.json";
import { runDiscovery } from "../src/discovery-jobs";

test("only the current approved edition can reach a public page, sitemap, read or interaction", async () => {
    // Rows 1 and 2 are valid, respectively an approved projection and a
    // historical snapshot with a pending edit. All flat flags say 'public'.
    const items = Array.from({ length: 12 }, (_, i) => ({
        public_id: randomUUID(),
        title: "Synthetic visibility " + (i + 1),
        body: "Edition fixture " + (i + 1),
        locale: "en",
        category_key: i === 1 ? "friends" : "family",
        subtopic: null,
        status: "public",
        published_at: now,
    }));
    const { db, mf } = await lab(items);
    const proof = randomBytes(32).toString("base64url");
    const session = randomBytes(32).toString("base64url");
    const names = catalog.languages[0]!.consent.cookies;
    const path = (index: number) => "/en/confession/" + items[index]!.public_id;
    const request = (path: string, form?: Record<string, string>) =>
        mf.dispatchFetch(origin + path, {
            method: form ? "POST" : "GET",
            redirect: "manual",
            headers: {
                Origin: origin,
                Cookie:
                    "__Host-lavbe-csrf=" +
                    proof +
                    "; __Host-lavbe-session=" +
                    session +
                    "; " +
                    names.reads +
                    "=accepted",
                "Content-Type": "application/x-www-form-urlencoded",
            },
            body: form
                ? new URLSearchParams({ ...form, _token: proof }).toString()
                : undefined,
        });
    const sql = (text: string) => db.prepare(text).run();
    try {
        await sql(
            "INSERT INTO write_revisions(story,revision,title,body,category_key,reviews_open,status,submitted_at,submission_key_hash,payload_fingerprint) SELECT id,1,title,body,category_key,1,CASE WHEN id IN (3,10) THEN 'pending' WHEN id IN (4,11) THEN 'rejected' ELSE 'approved' END,published_at,lower(hex(randomblob(32))),lower(hex(randomblob(32))) FROM stories WHERE id NOT IN (2,5)",
        );
        await sql(
            "INSERT INTO write_revisions(story,revision,title,body,reviews_open,status,submitted_at,submission_key_hash,payload_fingerprint) SELECT id,2,CASE WHEN id=2 THEN title ELSE 'Pending revision' END,'Do not display',1,'pending',published_at,lower(hex(randomblob(32))),lower(hex(randomblob(32))) FROM stories WHERE id IN (1,2)",
        );
        await sql("UPDATE stories SET public_revision=1 WHERE id<9 AND id<>2");
        await sql(
            "UPDATE stories SET title='Mismatched public title' WHERE id=6",
        );
        await sql(
            "UPDATE stories SET body='Mismatched public body' WHERE id=7",
        );
        await sql(
            "UPDATE stories SET author_display_name='Mismatched byline' WHERE id=8",
        );
        // Legacy 2 has the same title as its edit. Rows 10 and 11 copied
        // unapproved text while 12 lost the pointer to an approved edition.
        // Revision 2 exists on another story, never on this one.
        await sql("UPDATE stories SET public_revision=2 WHERE id=9");
        const matches = () =>
            db
                .prepare(
                    "SELECT rowid FROM terms WHERE terms MATCH 'visibility' ORDER BY rowid",
                )
                .raw();
        expect(await matches()).toEqual([[1], [2]]);
        for (let i = 0; i < items.length; i++) {
            const res = await request(path(i));
            expect(res.status).toBe(i < 2 ? 200 : 404);
            const body = await res.text();
            expect(body.includes(items[i]!.body)).toBe(i < 2);
            expect(
                /Pending revision|Do not display|Mismatched/.test(body),
            ).toBe(false);
        }
        for (const [url, fields] of [
            ["/en", undefined],
            ["/en/topics/family", undefined],
            ["/en/search", { q: "visibility" }],
            ["/sitemap-en-1.xml", undefined],
            [path(1), undefined],
        ] as const) {
            const response = await request(url, fields);
            expect(response.status).toBe(200);
            const body = await response.text();
            expect(body.includes(items[0]!.public_id)).toBe(true);
            for (const bad of items.slice(2))
                expect(body.includes(bad.public_id)).toBe(false);
        }
        const support = (i: number) =>
            request(path(i) + "/support", {
                action: "support",
                idempotency_key: randomBytes(
                    catalog.reader.keyLength / 2,
                ).toString("hex"),
            });
        expect((await support(0)).status).toBe(302);
        expect((await support(2)).status).toBe(404);
        expect(
            (
                await request(path(6) + "/comments", {
                    body: "Synthetic comment",
                    idempotency_key: randomBytes(
                        catalog.languages[0]!.detail.keyLength / 2,
                    ).toString("hex"),
                })
            ).status,
        ).toBe(404);
        expect(
            await db
                .prepare("SELECT count(*) n FROM reader_comments")
                .first("n"),
        ).toBe(0);
        expect(
            await db
                .prepare("SELECT count(*) n FROM reader_uniques WHERE story>2")
                .first("n"),
        ).toBe(0);
        expect(
            (await (await request("/en/supported")).text()).includes(
                items[0]!.public_id,
            ),
        ).toBe(true);
        await sql(
            "UPDATE write_revisions SET status='cancelled' WHERE story=1 AND revision=1",
        );
        expect(await matches()).toEqual([[2]]);
        expect((await request(path(0))).status).toBe(404);
        expect(
            (await (await request("/en/supported")).text()).includes(
                items[0]!.public_id,
            ),
        ).toBe(false);
        await sql(
            "INSERT OR IGNORE INTO effects(kind,event_key,story) SELECT 'public',public_id||':'||version,id FROM stories",
        );
        const delivered = await runDiscovery(
            { DB: db, LAB: "synthetic", DISCOVERY_JOBS: "synthetic" },
            "indexnow",
            now,
        );
        expect(delivered.delivered).toBe(1);
        expect(
            await db
                .prepare("SELECT story FROM growth_deliveries")
                .first("story"),
        ).toBe(2);
    } finally {
        await mf.dispose();
    }
});

test("read-only Laravel view requires an approved, matching textual BIGINT revision even for a reused title", () => {
    const db = new DatabaseSync(":memory:");
    try {
        db.exec(`
            CREATE TABLE lv_confessions(id TEXT PRIMARY KEY, public_id TEXT, author_alias,locale,status,ever_public,deleted_at,published_at,public_updated_at,public_revision_id TEXT,unique_read_count,reviews_open,category_key,origin);
            CREATE TABLE lv_confession_ownerships(confession_id TEXT);
            CREATE TABLE lv_confession_revisions(id TEXT PRIMARY KEY,confession_id TEXT,status,author_display_name,response_expectation,title,body,category_key);
            CREATE TABLE lv_confession_comments(id,confession_id,public_revision_id,author_alias,origin,status,published_at);
            CREATE TABLE lv_confession_comment_revisions(id,comment_id,status);
            CREATE TABLE lv_confession_support_reactions(confession_id,is_active);
            CREATE TABLE lv_confession_subtopics(confession_id,revision_id,locale,category_key,subtopic_key,content_hash);
            CREATE TABLE lv_confession_search_documents(confession_id,title,body);
            INSERT INTO lv_confessions(id,public_id,locale,status,ever_public,published_at,public_revision_id,category_key,origin)
            VALUES('9007199254740993','fixture','en','public',1,'2026-12-15 00:00:00','9007199254740995','family','guest');
            INSERT INTO lv_confession_revisions(id,confession_id,status,title,body,category_key) VALUES
                ('9007199254740995','9007199254740993','approved','Synthetic title','Approved fixture','family'),
                ('9007199254740996','9007199254740993','pending','Synthetic title','Pending fixture','family'),
                ('9007199254740997','9007199254740994','approved','Synthetic title','Another story','family');
        `);
        db.exec(readFileSync("import/public.sql", "utf8"));
        const source = db.prepare(
            "SELECT " + submissionKind("stories") + " AS kind FROM stories",
        );
        expect(source.get()?.kind).toBe("unknown");
        db.exec(
            "INSERT INTO lv_confession_ownerships VALUES('9007199254740993')",
        );
        expect(source.get()?.kind).toBe("guest");
        const statements = [
            db.prepare("SELECT body FROM stories WHERE " + visible),
            db.prepare("SELECT body FROM stories s WHERE " + visibleAs("s")),
        ];
        for (const statement of statements)
            expect(statement.get(now)?.body).toBe("Approved fixture");
        for (const pointer of [
            "9007199254740996",
            "9007199254740997",
            "9007199254740998",
            null,
        ]) {
            db.prepare("UPDATE lv_confessions SET public_revision_id=?").run(
                pointer,
            );
            for (const statement of statements)
                expect(statement.get(now)).toBeUndefined();
        }
    } finally {
        db.close();
    }
});
