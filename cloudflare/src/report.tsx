import { Hono, type Context } from "hono";
import type { Child } from "hono/jsx";
import { lang, visible, type Bindings, type Language } from "./data";
import { liveComment, pages } from "./detail-data";
import { Icon } from "./feed";
import {
    csrfToken,
    recoveryHash,
    sessionHash,
    participationSeed,
} from "./session";
import { requestKey, validKey } from "./support";
import { Page } from "./view";

type App = { Bindings: Bindings; Variables: { now: string } };
type Channel = "community" | "legal";
type Target = { title: string; story_public: string; origin: string | null };
type Outcome = "new" | "updated" | "duplicate";
type Errors = { reason?: string; details?: string; key?: string };

function targetQuery(
    locale: string,
    comment: boolean,
    id: string,
    now: string,
) {
    const source =
        "(SELECT id, public_id, title FROM stories WHERE locale=? AND " +
        visible +
        ") s";
    if (!comment)
        return {
            sql:
                "SELECT s.id AS story,s.id AS target_id,s.public_id AS story_public,s.title,NULL AS origin FROM " +
                source +
                " WHERE s.public_id=?",
            args: [locale, now, id],
        };
    return {
        sql:
            "SELECT s.id AS story,m.id AS target_id,s.public_id AS story_public,m.author_alias AS title,m.origin FROM " +
            source +
            " JOIN reader_comments m ON m.story=s.id WHERE m.public_id=? AND " +
            liveComment("m") +
            " AND (m.parent IS NULL OR EXISTS (SELECT 1 FROM reader_comments p WHERE p.id=m.parent AND p.story=m.story AND p.parent IS NULL AND " +
            liveComment("p") +
            "))",
        args: [locale, now, id, now, now],
    };
}

// A sealed message is the 12-byte nonce followed by AES-GCM ciphertext and
// authentication tag. Bind the payload fingerprint so records cannot be swapped.
export async function seal(
    c: Context<App>,
    details: string,
    fingerprint: string,
    domain: "report" | "appeal" = "report",
) {
    const raw = await recoveryHash(c, "reader-" + domain + "-details:v1");
    const key = await crypto.subtle.importKey(
        "raw",
        Uint8Array.from(raw.match(/../g)!, (v) => parseInt(v, 16)),
        "AES-GCM",
        false,
        ["encrypt"],
    );
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encoder = new TextEncoder();
    const encrypted = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: encoder.encode(fingerprint) },
        key,
        encoder.encode(details),
    );
    const box = new Uint8Array(iv.length + encrypted.byteLength);
    box.set(iv);
    box.set(new Uint8Array(encrypted), iv.length);
    return box.buffer;
}

type Submission = {
    session: string;
    reason: string;
    details: string;
    key: string;
};

async function submit(
    c: Context<App>,
    target: ReturnType<typeof targetQuery>,
    type: string,
    id: string,
    channel: Channel,
    form: Submission,
) {
    const reporter = await recoveryHash(c, "reporter:" + form.session);
    const token = await recoveryHash(c, "report:" + reporter + ":" + form.key);
    const fingerprint = await recoveryHash(
        c,
        JSON.stringify([
            "report",
            type,
            id,
            channel,
            form.reason,
            form.details,
        ]),
    );
    const box = form.details ? await seal(c, form.details, fingerprint) : null;
    const db = c.env.DB;
    // The visibility check, insert and status lookup share a single D1 transaction.
    // Only a successful insert fires the grouping trigger. A duplicate cannot
    // re-open a closed group or increment the count.
    const [inserted, state] = await db.batch([
        db
            .prepare(
                "WITH target AS (" +
                    target.sql +
                    ") " +
                    "INSERT INTO reader_report_submissions(target_type,target_id,story,channel,reporter_hash,idempotency_hash,payload_fingerprint,reason_code,encrypted_details,created_at) " +
                    "SELECT ?,target_id,story,?,?,?,?,?,?,? FROM target WHERE 1 ON CONFLICT DO NOTHING RETURNING id",
            )
            .bind(
                ...target.args,
                type,
                channel,
                reporter,
                token,
                fingerprint,
                form.reason,
                box,
                c.get("now"),
            ),
        db
            .prepare(
                "WITH target AS (" +
                    target.sql +
                    ") " +
                    "SELECT t.story_public,g.report_count,(SELECT payload_fingerprint FROM reader_report_submissions WHERE idempotency_hash=?) AS prior " +
                    "FROM target t LEFT JOIN reader_report_groups g ON g.target_id=t.target_id AND g.target_type=? AND g.channel=?",
            )
            .bind(...target.args, token, type, channel),
    ]);
    const row = state!.results[0] as
        | { story_public: string; report_count: number; prior: string | null }
        | undefined;
    if (!row) return 404;
    if (row.prior && row.prior !== fingerprint) return 409;
    const outcome: Outcome = !inserted!.results.length
        ? "duplicate"
        : row.report_count === 1
          ? "new"
          : "updated";
    return { outcome, story: row.story_public };
}

function reportForm(
    l: Language,
    base: string,
    channel: Channel,
    type: string,
    id: string,
    target: Target,
    csrf: string,
    reason: string,
    errors: Errors,
) {
    const legal = channel === "legal";
    const t = l.report;
    const detail = l.detail;
    const suffix = "/" + type + "/" + encodeURIComponent(id);
    return (
        <section class="write-page">
            <header class="page-heading">
                <h1>{legal ? detail.legal_title : detail.community_title}</h1>
                <p>
                    {type === "comment"
                        ? t.target_comment
                        : t.target_confession}
                    :{" "}
                    <bdi>
                        {target.origin === "ai"
                            ? detail.question_label
                            : target.title || detail.untitled_confession}
                    </bdi>
                </p>
            </header>
            <ReportFields
                {...{ l, base, channel, suffix, csrf, reason, errors }}
            />
            {!legal && (
                <a href={base + "/legal/report" + suffix}>
                    {detail.legal_title}
                </a>
            )}
        </section>
    );
}

// Both the dialog and the standalone route post to the same private handler.
export function ReportFields({
    l,
    base,
    channel,
    suffix,
    csrf,
    reason = "",
    errors = {},
}: {
    l: Language;
    base: string;
    channel: Channel;
    suffix: string;
    csrf: string;
    reason?: string;
    errors?: Errors;
}) {
    const legal = channel === "legal";
    const t = l.report;
    const reasonId = "reason_code-" + channel,
        detailsId = "details-" + channel;
    return (
        <>
            {legal && (
                <div
                    role="status"
                    data-nosnippet=""
                    class="status status-warning"
                >
                    <Icon name="triangle-alert" />
                    <div>
                        <div>{t.legal_separation}</div>
                    </div>
                </div>
            )}
            <form
                method="post"
                action={base + "/report/" + channel + suffix}
                class="write-form"
            >
                <input
                    type="hidden"
                    name="_token"
                    value={csrf}
                    autocomplete="off"
                />
                <input
                    type="hidden"
                    name="idempotency_key"
                    value={requestKey()}
                />
                {errors.key && <p role="alert">{errors.key}</p>}
                <div
                    class={
                        "form-field" +
                        (errors.reason ? " form-field--invalid" : "")
                    }
                >
                    <label for={reasonId}>{t.reason}</label>
                    <div class="write-select">
                        <select
                            id={reasonId}
                            name="reason_code"
                            required
                            aria-invalid={errors.reason ? "true" : "false"}
                            autofocus={!!errors.reason}
                            aria-describedby={
                                errors.reason
                                    ? reasonId + "-description"
                                    : undefined
                            }
                        >
                            {Object.entries(t.reasons[channel]).map(
                                ([value, label]) => (
                                    <option
                                        value={value}
                                        selected={value === reason}
                                    >
                                        {label}
                                    </option>
                                ),
                            )}
                        </select>
                        <Icon name="chevron-down" cls="icon-small" />
                    </div>
                    {errors.reason && (
                        <p
                            id={reasonId + "-description"}
                            class="field-description"
                        >
                            {errors.reason}
                        </p>
                    )}
                </div>
                <div
                    class={
                        "form-field" +
                        (errors.details ? " form-field--invalid" : "")
                    }
                >
                    <label for={detailsId}>
                        {legal ? t.legal_details : t.details}
                    </label>
                    <textarea
                        id={detailsId}
                        name="details"
                        required={legal}
                        maxlength={t.limit}
                        aria-invalid={errors.details ? "true" : "false"}
                        aria-describedby={detailsId + "-description"}
                        autofocus={!!errors.details && !errors.reason}
                    ></textarea>
                    <p
                        id={detailsId + "-description"}
                        class="field-description"
                    >
                        {errors.details || t.details_hint}
                    </p>
                </div>
                <button class="button button-primary" type="submit">
                    {legal ? t.submit_legal : t.submit}
                </button>
            </form>
        </>
    );
}

async function handle(c: Context<App>, channel: Channel) {
    c.header("Cache-Control", "private, no-store, max-age=0");
    c.header("X-Robots-Tag", "noindex, nofollow, noarchive");
    c.header("Referrer-Policy", "no-referrer");
    const url = new URL(c.req.url);
    const l = lang(c.req.param("locale") ?? "");
    const type = c.req.param("type"),
        id = c.req.param("id");
    if (
        !l ||
        (type !== "confession" && type !== "comment") ||
        !id ||
        !pages(url.searchParams)
    )
        return c.body(null, 404);
    const base = url.origin + "/" + l.segment;
    const target = targetQuery(l.code, type === "comment", id, c.get("now"));
    const legal = channel === "legal";
    const title = legal ? l.detail.legal_title : l.detail.community_title;
    const t = l.report;
    const render = (content: Child, heading: string, status: 200 | 202 | 422) =>
        c.html(
            <Page
                language={l}
                origin={url.origin}
                title={heading}
                heading={heading}
                rows={[]}
                iconName={legal ? "triangle-alert" : "message-circle"}
                returnTo={url.pathname}
                csrf={csrfToken(c)}
                content={content}
            />,
            status,
        );
    const errors: Errors = {};
    let reason = "";
    if (c.req.method === "POST") {
        const session = await sessionHash(c, false);
        if (!session) return c.body(null, 403);
        const form = await c.req.parseBody({ all: true });
        const key = form.idempotency_key;
        const text = form.details ?? "";
        const ambiguous = (name: string) =>
            Object.keys(form).some((k) => k.startsWith(name + "["));
        if (!validKey(key) || ambiguous("idempotency_key"))
            errors.key = l.write.validation_refresh;
        if (typeof form.reason_code === "string")
            reason = form.reason_code.trim();
        if (
            !Object.hasOwn(t.reasons[channel], reason) ||
            ambiguous("reason_code")
        )
            errors.reason = t.invalid;
        const raw = typeof text === "string" ? text.trim() : "";
        let details = "";
        if (
            typeof text !== "string" ||
            ambiguous("details") ||
            raw.includes("\0")
        )
            errors.details = t.invalid;
        else if (Array.from(raw).length > t.limit) errors.details = t.tooLong;
        else {
            details = raw.replace(/<[^>]*>/gu, "").trim();
            if (legal && !details) errors.details = t.required;
        }
        if (!Object.keys(errors).length && validKey(key)) {
            const result = await submit(c, target, type, id, channel, {
                session: participationSeed(c, session),
                reason,
                details,
                key,
            });
            if (typeof result === "number") return c.body(null, result);
            const { outcome, story } = result;
            return render(
                <section class="write-page submission-result">
                    <h1>{t.received_title}</h1>
                    <p>
                        {outcome === "duplicate"
                            ? t.received_duplicate
                            : outcome === "updated"
                              ? t.received_updated
                              : legal
                                ? t.received_legal
                                : t.received_community}
                    </p>
                    <a href={base + "/confession/" + encodeURIComponent(story)}>
                        <Icon name="arrow-left" cls="icon-small" />
                        {l.detail.back_to_story}
                    </a>
                </section>,
                t.received_title,
                outcome === "duplicate" ? 200 : 202,
            );
        }
    }
    const row = await c.env.DB.prepare(target.sql)
        .bind(...target.args)
        .first<Target>();
    if (!row) return c.body(null, 404);
    await sessionHash(c, true);
    return render(
        reportForm(
            l,
            base,
            channel,
            type,
            id,
            row,
            csrfToken(c),
            reason,
            errors,
        ),
        title,
        c.req.method === "POST" ? 422 : 200,
    );
}
export const report = new Hono<App>();
report.get("/:locale/report/:type/:id", (c) => handle(c, "community"));
report.get("/:locale/legal/report/:type/:id", (c) => handle(c, "legal"));
report.post("/:locale/report/:channel/:type/:id", (c) => {
    const channel = c.req.param("channel");
    return channel === "community" || channel === "legal"
        ? handle(c, channel)
        : c.notFound();
});
