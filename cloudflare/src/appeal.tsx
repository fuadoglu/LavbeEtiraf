import { Hono } from "hono";
import type { Child } from "hono/jsx";
import { lang, visible } from "./data";
import { commentAppeal, liveThread, pages } from "./detail-data";
import { Icon } from "./feed";
import {
    grants,
    granted,
    commentsGranted,
    safeId,
    type ReaderApp,
    type ReaderContext,
} from "./grants";
import { seal } from "./report";
import { csrfToken, recoveryHash } from "./session";
import { requestKey, validKey } from "./support";
import { Page } from "./view";

type Type = "confession" | "comment";

async function targetQuery(
    c: ReaderContext,
    locale: string,
    type: Type,
    id: string,
) {
    const auth = await grants(c);
    if (type === "confession")
        return {
            sql:
                "SELECT s.id AS story,s.id AS target_id,s.version FROM stories s " +
                "WHERE s.public_id=? AND s.locale=? AND s.status='hidden' AND s.deleted_at IS NULL AND s.id IN (" +
                granted +
                ")",
            args: [id, locale, ...auth.stories],
        };
    return {
        sql:
            "SELECT m.story,m.id AS target_id,d.target_type,d.id AS audit,a.id AS submitted FROM reader_comments m " +
            commentAppeal +
            "WHERE m.public_id=? AND m.status='hidden' AND d.id IS NOT NULL AND " +
            commentsGranted +
            " AND " +
            liveThread +
            " AND m.story IN (SELECT id FROM stories WHERE locale=? AND " +
            visible +
            ")",
        args: [id, ...auth.comments, c.get("now"), locale, c.get("now")],
    };
}

async function submit(
    c: ReaderContext,
    target: Awaited<ReturnType<typeof targetQuery>>,
    type: Type,
    id: string,
    key: string,
    details: string,
) {
    // Ownership can move to a new device. The author of this target remains the same.
    const owner = await recoveryHash(c, "appeal-owner|" + type + "|" + id);
    const token = await recoveryHash(c, "appeal-submit|" + owner + "|" + key);
    const fingerprint = await recoveryHash(
        c,
        JSON.stringify(["appeal", type, id, details]),
    );
    const box = await seal(c, details, fingerprint, "appeal");
    // A restore supersedes the older hide. Never search backwards past it.
    const scope =
        type === "comment"
            ? "WITH eligible AS (" + target.sql + ") "
            : "WITH owned AS (" +
              target.sql +
              "), eligible AS (" +
              "SELECT t.target_id,t.story,d.id AS audit,d.target_type FROM owned t " +
              "JOIN moderation_decisions d ON d.id=(SELECT id FROM moderation_decisions " +
              "WHERE target_type=? AND target_id=t.target_id ORDER BY id DESC LIMIT 1) " +
              "WHERE d.story=t.story AND d.decision=? AND d.resulting_lock_version<=t.version) ";
    const args =
        type === "comment" ? target.args : [...target.args, type, "hide"];
    const db = c.env.DB;
    // D1 batches execute transactionally. Recheck the live grant, hidden state,
    // parent and latest decision inside the same transaction as the insert.
    const [, state] = await db.batch([
        db
            .prepare(
                scope +
                    "INSERT INTO reader_appeals(target_type,target_id,story,hide_audit_id,owner_hash,idempotency_hash,payload_fingerprint,encrypted_details,created_at) " +
                    "SELECT target_type,target_id,story,audit,?,?,?,?,? FROM eligible WHERE 1 ON CONFLICT DO NOTHING",
            )
            .bind(...args, owner, token, fingerprint, box, c.get("now")),
        db
            .prepare(
                scope +
                    "SELECT EXISTS(SELECT 1 FROM reader_appeals a WHERE a.hide_audit_id=e.audit " +
                    "AND a.idempotency_hash=? AND a.payload_fingerprint=?) AS accepted FROM eligible e",
            )
            .bind(...args, token, fingerprint),
    ]);
    const row = state!.results[0] as { accepted: number } | undefined;
    if (!row) return 404;
    return row.accepted ? 202 : 409;
}

async function handle(c: ReaderContext) {
    c.header("Cache-Control", "private, no-store, max-age=0");
    c.header("X-Robots-Tag", "noindex, nofollow, noarchive");
    c.header("Referrer-Policy", "no-referrer");
    const url = new URL(c.req.url);
    const l = lang(c.req.param("locale") ?? "");
    const type = c.req.param("type");
    const id = c.req.param("id");
    if (
        !l ||
        !id ||
        !safeId(id) ||
        (type !== "confession" && type !== "comment") ||
        !pages(url.searchParams)
    )
        return c.body(null, 404);

    const target = await targetQuery(c, l.code, type, id);
    const t = l.report;
    const base = url.origin + "/" + l.segment;
    const render = (content: Child, status: 200 | 202 | 422) =>
        c.html(
            <Page
                language={l}
                origin={url.origin}
                title={t.appeal_title}
                heading={t.appeal_title}
                rows={[]}
                returnTo={url.pathname}
                csrf={csrfToken(c)}
                content={content}
            />,
            status,
        );
    let error: string | undefined;
    let keyError = false;
    if (c.req.method === "POST") {
        const form = await c.req.parseBody({ all: true });
        const key = form.idempotency_key;
        const raw = form.details;
        const ambiguous = (name: string) =>
            Object.keys(form).some((k) => k.startsWith(name + "["));
        const trimmed = typeof raw === "string" ? raw.trim() : "";
        let details = "";
        keyError = !validKey(key) || ambiguous("idempotency_key");
        if (
            (raw !== undefined && typeof raw !== "string") ||
            ambiguous("details") ||
            trimmed.includes("\0")
        )
            error = t.invalid;
        else if (Array.from(trimmed).length > t.appealMax) error = t.appealLong;
        else {
            details = trimmed.replace(/<[^>]*>/gu, "").trim();
            if (!details) error = t.required;
            else if (Array.from(details).length < t.appealMin)
                error = t.appealShort;
        }
        if (!keyError && !error && validKey(key)) {
            const status = await submit(c, target, type, id, key, details);
            if (status !== 202) return c.body(null, status);
            return render(
                <section class="write-page submission-result">
                    <h1>{t.appeal_title}</h1>
                    <div
                        role="status"
                        data-nosnippet=""
                        class="status status-success"
                    >
                        <Icon name="circle-check" />
                        <div>
                            <div>{t.appeal_received}</div>
                        </div>
                    </div>
                    <a href={base}>
                        <Icon name="arrow-left" cls="icon-small" />
                        {l.title}
                    </a>
                </section>,
                202,
            );
        }
    }

    const owned = await c.env.DB.prepare(target.sql)
        .bind(...target.args)
        .first<{ submitted?: number | null }>();
    if (!owned || owned.submitted) return c.body(null, 404);
    return render(
        <section class="write-page">
            <h1>{t.appeal_title}</h1>
            <p>{t.appeal_intro}</p>
            {keyError && (
                <p role="alert" class="status status-error">
                    {l.write.validation_refresh}
                </p>
            )}
            <form
                class="write-form"
                method="post"
                action={base + "/appeal/" + type + "/" + id}
            >
                <input
                    type="hidden"
                    name="_token"
                    value={csrfToken(c)}
                    autocomplete="off"
                />
                <input
                    type="hidden"
                    name="idempotency_key"
                    value={requestKey()}
                />
                <div
                    class={"form-field" + (error ? " form-field--invalid" : "")}
                >
                    <label for="details">{t.appeal_details}</label>
                    <textarea
                        aria-describedby={
                            error ? "details-description" : undefined
                        }
                        aria-invalid={error ? "true" : "false"}
                        autofocus={!!error}
                        id="details"
                        name="details"
                        rows={6}
                        minlength={t.appealMin}
                        maxlength={t.appealMax}
                        required
                    ></textarea>
                    {error && (
                        <p id="details-description" class="field-description">
                            {error}
                        </p>
                    )}
                </div>
                <button class="button button-primary" type="submit">
                    {t.appeal_submit}
                </button>
            </form>
        </section>,
        c.req.method === "POST" ? 422 : 200,
    );
}

export const appeal = new Hono<ReaderApp>();
appeal.get("/:locale/appeal/:type/:id", handle);
appeal.post("/:locale/appeal/:type/:id", handle);
