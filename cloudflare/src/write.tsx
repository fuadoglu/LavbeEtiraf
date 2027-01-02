import { draftMarker } from "./staff-draft";
import { Hono, type Context } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import type { Child } from "hono/jsx";
import catalog from "../.generated/catalog.json";
import { lang, languages, type Bindings, type Language } from "./data";
import { Icon } from "./feed";
import {
    grants,
    granted,
    latest,
    privateStory,
    safeId,
    type Owned,
} from "./grants";
import { TopicPicker } from "./search-page";
import {
    csrfToken,
    stagedDevice,
    freshToken,
    recoveryHash,
    sessionHash,
} from "./session";
import { Page } from "./view";

type Env = { Bindings: Bindings; Variables: { now: string } };
type RequestContext = Context<Env>;
export const write = new Hono<Env>();
const textFields = ["title", "body", "author_display_name"] as const;
const fields = [
    ...textFields,
    "content_locale",
    "category_key",
    "subtopic_key",
    "response_expectation",
    "reviews_open",
    "age_confirmed",
    "remember_device",
    "idempotency_key",
] as const;
type Form = Partial<Record<(typeof fields)[number], string>>;
type Validation = { input: Form; errors: Form };
const length = (s: string) => Array.from(s).length;
const accepts = (v?: string) =>
    v !== undefined && ["yes", "on", "1", "true"].includes(v);
const byCode = (code: string) => languages.find((l) => l.code === code);
const parentOf = (l: Language, key: string) =>
    Object.keys(l.categories).find((cat) =>
        Object.hasOwn(l.categories[cat]!.subtopics, key),
    );
const path = (l: Language) => "/" + l.segment + "/write";
const keyPattern = (l: Language) =>
    new RegExp(
        "^[A-Za-z0-9_-]{" + l.write.keyMin + "," + l.write.keyMax + "}$",
    );

function initial(l: Language, url: URL): Form {
    const subtopic = url.searchParams.get("subtopic") ?? "";
    const category = url.searchParams.get("category") || parentOf(l, subtopic);
    if (!category || !Object.hasOwn(l.categories, category)) return {};
    return {
        category_key: category,
        subtopic_key: Object.hasOwn(l.categories[category]!.subtopics, subtopic)
            ? subtopic
            : "",
    };
}

function validate(l: Language, data: FormData, revision = false): Validation {
    const input: Form = {},
        errors: Form = {},
        t = l.write;
    for (const key of revision ? textFields : fields) {
        const values = data.getAll(key);
        if (!values.length) continue;
        // The HTML checkbox follows its hidden default. No other repeated field is valid.
        if (
            (values.length > 1 &&
                !(
                    key === "reviews_open" &&
                    values.length === 2 &&
                    values[0] === "0" &&
                    values[1] === "1"
                )) ||
            typeof values.at(-1) !== "string" ||
            (values.at(-1) as string).includes("\0")
        ) {
            errors[key] = t.validation_refresh;
            continue;
        }
        const value = (values.at(-1) as string).trim();
        input[key] = key === "body" ? value.replace(/\r\n?/g, "\n") : value;
    }
    if (!input.title) errors.title = t.validation_title_required;
    else if (length(input.title) > t.titleLimit)
        errors.title = t.validation_title_max;
    if (!input.body) errors.body = t.validation_body_required;
    else if (length(input.body) > t.bodyLimit)
        errors.body = t.validation_body_max;
    if (
        input.author_display_name &&
        length(input.author_display_name) > t.authorLimit
    )
        errors.author_display_name = t["max.string"];
    if (revision) return { input, errors };
    if (input.content_locale !== undefined && !byCode(input.content_locale))
        errors.content_locale = t.content_language_invalid;
    if (!input.category_key && input.subtopic_key)
        input.category_key = parentOf(l, input.subtopic_key);
    const cat = input.category_key;
    if (cat && !Object.hasOwn(l.categories, cat))
        errors.category_key = t.validation_topic;
    if (
        input.subtopic_key &&
        (!cat ||
            !Object.hasOwn(l.categories, cat) ||
            !Object.hasOwn(l.categories[cat]!.subtopics, input.subtopic_key))
    )
        errors.subtopic_key = t.invalid;
    if (
        input.response_expectation &&
        !["share", "similar", "advice"].includes(input.response_expectation)
    )
        errors.response_expectation = t.validation_expectation;
    if (
        input.reviews_open !== undefined &&
        !["1", "0"].includes(input.reviews_open)
    )
        errors.reviews_open = t.boolean;
    if (!accepts(input.age_confirmed))
        errors.age_confirmed = t.validation_age_required;
    if (input.remember_device !== undefined && !accepts(input.remember_device))
        errors.remember_device = t.accepted;
    if (
        !keyPattern(l).test(input.idempotency_key ?? "") ||
        data.get("publish_at")
    )
        errors.idempotency_key = t.validation_refresh;
    for (const [key, val] of data) {
        if (typeof val !== "string" || val.includes("\0") || key.includes("["))
            errors.idempotency_key = t.validation_refresh;
    }
    return { input, errors };
}

// Keep correction data out of the URL and out of cleartext storage. The short-lived
// browser token alone cannot restore the form in another session or locale.
const flashCookie = "__Host-lavbe-write-validation";
const cookieOptions = {
    httpOnly: true,
    secure: true,
    sameSite: "Strict",
    path: "/",
} as const;
const encoder = new TextEncoder();
const flashLifetime = 300;
function seconds(c: RequestContext) {
    return Math.floor(Date.parse(c.get("now").replace(" ", "T") + "Z") / 1000);
}
async function flashMaterial(
    c: RequestContext,
    l: Language,
    token: string,
    session: string,
) {
    const scope = JSON.stringify(["write-validation", l.code, token, session]);
    const lookup = await recoveryHash(c, scope);
    const material = await crypto.subtle.digest(
        "SHA-256",
        encoder.encode(scope),
    );
    const key = await crypto.subtle.importKey(
        "raw",
        material,
        "AES-GCM",
        false,
        ["encrypt", "decrypt"],
    );
    return { lookup, key };
}
async function saveErrors(c: RequestContext, l: Language, form: Validation) {
    const token = freshToken(),
        session = await sessionHash(c, true);
    const { lookup, key } = await flashMaterial(c, l, token, session);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        key,
        encoder.encode(JSON.stringify(form)),
    );
    const now = seconds(c);
    await c.env.DB.batch([
        c.env.DB.prepare(
            "DELETE FROM write_form_flash WHERE expires_at<=?",
        ).bind(now),
        c.env.DB.prepare(
            "INSERT INTO write_form_flash(token_hash,ciphertext,nonce,expires_at) VALUES(?,?,?,?)",
        ).bind(lookup, ciphertext, iv, now + flashLifetime),
    ]);
    setCookie(c, flashCookie, token, {
        ...cookieOptions,
        maxAge: flashLifetime,
    });
}
async function takeErrors(
    c: RequestContext,
    l: Language,
): Promise<Validation | undefined> {
    const token = getCookie(c, flashCookie);
    if (!token || !keyPattern(l).test(token)) return;
    const session = await sessionHash(c, false);
    if (!session) return;
    const { lookup, key } = await flashMaterial(c, l, token, session);
    const row = await c.env.DB.prepare(
        "DELETE FROM write_form_flash WHERE token_hash=? AND NOT EXISTS(SELECT 1 FROM reader_participants WHERE seed=? OR previous=?) RETURNING nonce,ciphertext,expires_at",
    )
        .bind(lookup, session, session)
        .first<{ nonce: number[]; ciphertext: number[]; expires_at: number }>();
    if (!row) return;
    deleteCookie(c, flashCookie, cookieOptions);
    if (row.expires_at <= seconds(c)) return;
    const plaintext = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: new Uint8Array(row.nonce) },
        key,
        new Uint8Array(row.ciphertext),
    );
    return JSON.parse(new TextDecoder().decode(plaintext));
}

function Field({
    name,
    label,
    error,
    hint,
    children,
}: {
    name: string;
    label: string;
    error?: string;
    hint?: string;
    children: Child;
}) {
    return (
        <div class={"form-field" + (error ? " form-field--invalid" : "")}>
            <label for={name}>{label}</label>
            {children}
            {(error || hint) && (
                <p class="field-description" id={name + "-description"}>
                    {error || hint}
                </p>
            )}
        </div>
    );
}

export function Composer({
    marker,
    attempt,
    l,
    csrf,
    input,
    errors,
    staff,
}: {
    l: Language;
    csrf: string;
    marker?: string;
    attempt?: string;
    staff?: {
        scope: string;
        marker: string;
        action: string;
        choices: Language[];
        preferred: string;
        calendar?:
            | {
                  value: string;
                  min: string;
                  max: string;
                  window: string;
                  error?: string | undefined;
              }
            | undefined;
    };
} & Validation) {
    const t = l.write,
        rules = l.legal.community;
    const key =
        input.idempotency_key && keyPattern(l).test(input.idempotency_key)
            ? input.idempotency_key
            : freshToken();
    const body = input.body ?? "";
    const [before, after] = t.write_age.split(":rules");
    const focus = Object.keys(errors)[0];
    const attrs = (field: keyof Form, described?: string) => ({
        "aria-invalid": errors[field] ? ("true" as const) : ("false" as const),
        "aria-describedby":
            described ?? (errors[field] ? field + "-description" : undefined),
        autofocus: focus === field,
    });
    return (
        <section
            class={staff ? "moderation-compose" : "write-page composer-page"}
            aria-labelledby={staff ? "moderation-page-title" : "write-title"}
        >
            {!staff && (
                <header class="page-heading">
                    <h1 id="write-title">{t.write_title}</h1>
                    <div class="write-disclosure" role="note">
                        <Icon name="shield-check" />
                        <p>
                            <strong>{t.write_anonymous}</strong>{" "}
                            {t.write_public_search_notice}
                        </p>
                    </div>
                </header>
            )}
            <form
                id="write-editor"
                class="write-form confession-write-form"
                data-confession-draft={staff?.scope ?? "guest"}
                data-draft-marker={staff?.marker ?? marker}
                data-draft-attempt={attempt}
                data-default-content-language={staff?.preferred ?? l.code}
                method="post"
                action={staff?.action ?? path(l)}
            >
                <input
                    type="hidden"
                    name="_token"
                    value={csrf}
                    autocomplete="off"
                />
                <input type="hidden" name="idempotency_key" value={key} />
                {errors.idempotency_key && (
                    <p class="field-description" role="alert">
                        {errors.idempotency_key}
                    </p>
                )}
                <Field
                    name="body"
                    label={t.write_body}
                    hint={t.write_body_hint}
                    error={errors.body}
                >
                    <textarea
                        {...attrs("body", "body-description body-remaining")}
                        id="body"
                        name="body"
                        rows={8}
                        data-character-count-input=""
                        data-over={t.excess}
                        required
                    >
                        {body}
                    </textarea>
                    <p class="character-counter">
                        <output
                            id="body-remaining"
                            for="body"
                            data-character-count=""
                            aria-live="off"
                            data-max={t.bodyLimit}
                        >
                            {Math.max(0, t.bodyLimit - length(body))}
                        </output>{" "}
                        {t.characters_remaining}
                    </p>
                </Field>
                <Field
                    name="title"
                    label={t.write_subject}
                    error={errors.title}
                >
                    <input
                        {...attrs("title")}
                        type="text"
                        id="title"
                        name="title"
                        required
                        data-codepoint-limit={t.titleLimit}
                        data-over={t.excess}
                        value={input.title ?? ""}
                        autocomplete="off"
                    />
                </Field>
                <Field
                    name="content_locale"
                    label={t.content_language}
                    hint={t.content_language_hint}
                    error={errors.content_locale}
                >
                    <div class="write-select">
                        <select
                            {...attrs(
                                "content_locale",
                                "content_locale-description",
                            )}
                            id="content_locale"
                            name="content_locale"
                            required
                        >
                            {(staff?.choices ?? languages).map((lang) => (
                                <option
                                    value={lang.code}
                                    lang={lang.code}
                                    selected={
                                        lang.code ===
                                        (input.content_locale ??
                                            staff?.preferred ??
                                            l.code)
                                    }
                                >
                                    {lang.native}
                                </option>
                            ))}
                        </select>
                        <Icon name="chevron-down" cls="icon-small" />
                    </div>
                </Field>
                <TopicPicker
                    required={!!staff}
                    focus={focus}
                    l={l}
                    category={input.category_key}
                    subtopic={input.subtopic_key}
                    categoryError={errors.category_key}
                    subtopicError={errors.subtopic_key}
                />
                {!staff && (
                    <p class="field-description topic-optional">
                        {t.topic_optional}
                    </p>
                )}
                <details class="topic-guide">
                    <summary>{t.topic_guide}</summary>
                    <ul>
                        {Object.entries(l.categories).map(([k, v]) => (
                            <li data-topic={k}>
                                <div class="topic-guide-name">
                                    <Icon name={v.icon} cls="icon-small" />
                                    {v.label}
                                </div>
                                <span>{v.description}</span>
                                <span class="topic-guide-ideas">
                                    {Object.values(v.subtopics)
                                        .map((x) => x.label)
                                        .join(" · ")}
                                </span>
                            </li>
                        ))}
                    </ul>
                </details>
                <section
                    class="sharing-options"
                    aria-labelledby="sharing-options-heading"
                >
                    <h2 id="sharing-options-heading">{t.write_options}</h2>
                    <Field
                        name="author_display_name"
                        label={t.author_name_label}
                        error={errors.author_display_name}
                    >
                        <input
                            {...attrs(
                                "author_display_name",
                                "author-visibility" +
                                    (errors.author_display_name
                                        ? " author_display_name-description"
                                        : ""),
                            )}
                            id="author_display_name"
                            name="author_display_name"
                            data-codepoint-limit={t.authorLimit}
                            data-over={t.excess}
                            value={input.author_display_name ?? ""}
                            autocomplete="off"
                        />
                        <p class="field-description" id="author-visibility">
                            {t.author_name_hint}
                        </p>
                    </Field>
                    <Field
                        name="response_expectation"
                        label={t.write_expectation}
                        error={errors.response_expectation}
                    >
                        <div class="write-select">
                            <select
                                {...attrs("response_expectation")}
                                id="response_expectation"
                                name="response_expectation"
                            >
                                <option value="">—</option>
                                {(["share", "similar", "advice"] as const).map(
                                    (option) => (
                                        <option
                                            value={option}
                                            selected={
                                                input.response_expectation ===
                                                option
                                            }
                                        >
                                            {
                                                t[
                                                    ("write_" + option) as
                                                        | "write_share"
                                                        | "write_similar"
                                                        | "write_advice"
                                                ]
                                            }
                                        </option>
                                    ),
                                )}
                            </select>
                            <Icon name="chevron-down" cls="icon-small" />
                        </div>
                    </Field>
                    <input type="hidden" name="reviews_open" value="0" />
                    <label class="age-confirmation">
                        <input
                            type="checkbox"
                            name="reviews_open"
                            value="1"
                            checked={input.reviews_open !== "0"}
                        />
                        <span>{t.reviews_open}</span>
                    </label>
                    {errors.reviews_open && (
                        <p class="field-description" role="alert">
                            {errors.reviews_open}
                        </p>
                    )}
                </section>
                <div
                    class="draft-storage-controls"
                    data-draft-controls=""
                    data-new-submission={t.draft_retry_new}
                    data-keep={t.keep_writing}
                    data-exit={t.leave_unsaved}
                    data-saved={t.draft_saved}
                    data-failed={t.draft_failed}
                    data-sending={t.sending}
                    data-unavailable={t.write_unavailable}
                    data-leave={t.leave}
                    data-draft-retention-ms={t.retention}
                >
                    <div class="draft-storage-actions">
                        <label class="age-confirmation">
                            <input
                                type="checkbox"
                                data-draft-opt-in=""
                                disabled
                                aria-describedby="draft-storage-unavailable"
                            />
                            <span>{t.draft_save_label}</span>
                        </label>
                        <button
                            class="button button-secondary"
                            type="button"
                            data-draft-clear=""
                            disabled
                            title={t.draft_clear}
                        >
                            {t.draft_clear_short}
                        </button>
                    </div>
                    <p
                        data-draft-status=""
                        role="status"
                        class="field-description"
                        hidden
                    />
                    <p
                        id="draft-storage-unavailable"
                        class="field-description"
                        data-draft-unavailable=""
                    >
                        {t.draft_unavailable}
                    </p>
                    <p id="draft-storage-note" class="field-description" hidden>
                        {t.draft_storage_note}
                    </p>
                    <p
                        class="field-description"
                        data-draft-conflict=""
                        role="alert"
                        hidden
                    >
                        {t.draft_conflict}
                    </p>
                </div>
                <div class="age-confirmation">
                    <input
                        {...attrs(
                            "age_confirmed",
                            errors.age_confirmed
                                ? "age-confirmation-error"
                                : undefined,
                        )}
                        id="age_confirmed"
                        type="checkbox"
                        name="age_confirmed"
                        value="1"
                        required
                        aria-labelledby="age-confirmation-label"
                        checked={accepts(input.age_confirmed)}
                    />
                    <span id="age-confirmation-label">
                        <label for="age_confirmed">{before}</label>
                        <a
                            class="write-rules-link"
                            href={"/" + l.segment + "/legal/community"}
                            data-dialog-open="community-rules-dialog"
                            aria-haspopup="dialog"
                        >
                            {t.write_rules}
                        </a>
                        <label for="age_confirmed">{after}</label>
                    </span>
                </div>
                {errors.age_confirmed && (
                    <p
                        id="age-confirmation-error"
                        class="field-description"
                        role="alert"
                    >
                        {errors.age_confirmed}
                    </p>
                )}
                {staff ? (
                    staff.calendar ? (
                        <Field
                            name="publish_at"
                            label={l.calendar.time + " (UTC)"}
                            hint={staff.calendar.window}
                            error={staff.calendar.error}
                        >
                            <input
                                type="datetime-local"
                                name="publish_at"
                                id="publish_at"
                                required
                                value={staff.calendar.value}
                                min={staff.calendar.min}
                                max={staff.calendar.max}
                                autofocus={focus === "publish_at"}
                                aria-invalid={
                                    staff.calendar.error ? "true" : "false"
                                }
                                aria-describedby="publish_at-description"
                            />
                        </Field>
                    ) : (
                        <p class="write-review-note">
                            {l.moderation.staff_publish_notice}
                        </p>
                    )
                ) : (
                    <>
                        <label class="age-confirmation">
                            <input
                                type="checkbox"
                                name="remember_device"
                                value="1"
                                checked={accepts(input.remember_device)}
                            />
                            <span>{t.write_remember_device}</span>
                        </label>
                        {errors.remember_device && (
                            <p class="field-description" role="alert">
                                {errors.remember_device}
                            </p>
                        )}
                    </>
                )}
                <button class="button button-primary" type="submit">
                    {staff
                        ? staff.calendar
                            ? l.calendar.plan
                            : l.moderation.staff_publish
                        : t.write_submit}
                </button>
            </form>
            <dialog
                id="community-rules-dialog"
                class="dialog"
                aria-labelledby="community-rules-dialog-title"
            >
                <div class="dialog-panel">
                    <header class="dialog-header">
                        <h2 id="community-rules-dialog-title">{rules.title}</h2>
                        <button
                            class="icon-button"
                            type="button"
                            data-dialog-close=""
                            aria-label={t.close}
                        >
                            <Icon name="x" />
                        </button>
                    </header>
                    <div class="dialog-content">
                        <p>{rules.body}</p>
                        {rules.sections.map((s) => (
                            <section class="legal-section">
                                <h3>{s.heading}</h3>
                                <p>{s.text}</p>
                            </section>
                        ))}
                    </div>
                </div>
            </dialog>
        </section>
    );
}

function render(
    c: RequestContext,
    l: Language,
    title: string,
    content: Child,
    status: 200 | 201 | 409 | 503 = 200,
) {
    const url = new URL(c.req.url);
    const chosen = initial(l, url);
    const filters = new URLSearchParams();
    if (chosen.category_key) filters.set("category", chosen.category_key);
    if (chosen.subtopic_key) filters.set("subtopic", chosen.subtopic_key);
    return c.html(
        <Page
            language={l}
            title={title}
            heading={title}
            rows={[]}
            origin={url.origin}
            iconName="pen-line"
            editing={c.req.method === "GET" && status === 200}
            returnTo={path(l) + (filters.size ? "?" + filters : "")}
            csrf={csrfToken(c)}
            content={content}
        />,
        status,
    );
}

function message(
    c: RequestContext,
    l: Language,
    status: 200 | 409 | 503,
    marker?: string,
) {
    const t = l.write;
    const title =
        status === 503 ? t.write_unavailable : t.write_duplicate_title;
    return render(
        c,
        l,
        title,
        <section
            class="write-page submission-result"
            role="status"
            data-submission={status === 200 ? marker : undefined}
            data-clear-confession-draft={status === 200 ? "guest" : undefined}
        >
            <h1>{title}</h1>
            {status !== 503 && (
                <p>
                    {status === 409
                        ? t.write_conflict_body
                        : t.write_duplicate_body}
                </p>
            )}
            <a href={"/" + l.segment}>
                <Icon name="arrow-left" cls="icon-small" />
                {t.back}
            </a>
        </section>,
        status,
    );
}
function receipt(
    c: RequestContext,
    l: Language,
    content: Language,
    publicId: string,
    alias: string,
    recovery: string,
    marker: string,
    hasPublicName: boolean,
) {
    const t = l.write;
    return render(
        c,
        l,
        t.write_pending_title,
        <section
            class="write-page submission-result"
            data-clear-confession-draft="guest"
            data-submission={marker}
        >
            <h1>{t.write_pending_title}</h1>
            <p>{t.write_pending_body}</p>
            <p class="submission-alias">{alias}</p>
            <p data-public-signature="">
                {hasPublicName
                    ? t.write_signature_named
                    : t.write_signature_anonymous}
            </p>
            <p>
                {t.content_language} ·{" "}
                <span lang={content.code}>{content.native}</span>
            </p>
            <div class="recovery-code" aria-labelledby="recovery-heading">
                <h2 id="recovery-heading">{t.write_recovery_title}</h2>
                <p>{t.write_recovery_once}</p>
                <code dir="ltr">{recovery}</code>
                <button
                    type="button"
                    class="button button-secondary"
                    data-copy-recovery=""
                    hidden
                    data-copied={t.write_copied}
                    data-manual={t.write_copy_manual}
                >
                    {t.write_copy_code}
                </button>
                <p role="status" data-copy-status=""></p>
            </div>
            <a href={"/" + l.segment + "/my/" + publicId}>
                {t.write_owner_link}
            </a>
        </section>,
        201,
    );
}
export function authorAlias(l: Language) {
    const n = l.write.aliasLength;
    const suffix = Array.from(
        crypto.getRandomValues(new Uint8Array(Math.ceil(n / 2))),
        (v) => v.toString(16).padStart(2, "0"),
    )
        .join("")
        .slice(0, n)
        .toUpperCase();
    return catalog.site + " #" + suffix;
}
// A reference can select a submission digest only in the issuing guest
// session. It carries neither a raw form key nor an ownership credential.
async function draftAttempt(
    c: RequestContext,
    session: string,
    digest: string,
    expires: number,
) {
    const reference = digest + "." + expires;
    return (
        reference +
        "." +
        (await recoveryHash(c, "guest-draft:v1:" + session + ":" + reference))
    );
}

async function store(
    c: RequestContext,
    l: Language,
    f: Form,
    attempts: ReturnType<FormData["getAll"]>,
) {
    const content = byCode(f.content_locale ?? l.code)!;
    const marker = await draftMarker(c, "guest", f.idempotency_key!);
    const revision = {
        title: f.title!,
        body: f.body!,
        author: f.author_display_name || null,
        category: f.category_key || null,
        subtopic: f.subtopic_key || null,
        reviews: f.reviews_open === "0" ? 0 : 1,
        expectation: f.response_expectation || null,
    };
    // Idempotency is global across interface languages. The browser's current
    // locale, device preference and correlation tokens are not story content.
    let key = await recoveryHash(c, "submission:" + f.idempotency_key);
    const session = await sessionHash(c, true);
    if (attempts.length) {
        const retry = attempts[0];
        const parts =
            typeof retry === "string" &&
            /^([a-f0-9]{64})\.([0-9]{10})\.[a-f0-9]{64}$/.exec(retry);
        if (
            attempts.length !== 1 ||
            !parts ||
            Number(parts[2]) <= seconds(c) ||
            retry !==
                (await draftAttempt(c, session, parts[1]!, Number(parts[2])))
        ) {
            return message(c, l, 409);
        }
        // A concurrent first delivery and a retry use one D1 unique index.
        key = parts[1]!;
    }
    const fingerprint = await recoveryHash(
        c,
        "payload:" + JSON.stringify([content.code, revision]),
    );
    const db = c.env.DB;
    const device = accepts(f.remember_device)
        ? await stagedDevice(c, session)
        : null;
    const previous = async () => {
        const prior = await db
            .prepare(
                `SELECT r.payload_fingerprint, r.story IN (${granted}) AS owned,
                    EXISTS (SELECT 1 FROM ownership o JOIN stories s ON s.id=o.story
                        WHERE o.story=r.story AND o.legacy_owner IS NULL
                        AND o.credential_version=1 AND o.session_hash=? AND o.device_hash=?
                        AND s.deleted_at IS NULL AND s.status!='deleted') AS remembered
                 FROM write_revisions r WHERE r.revision=1 AND r.submission_key_hash=?`,
            )
            .bind(
                ...(await grants(c)).stories,
                session,
                device?.hash ?? null,
                key,
            )
            .first<{
                payload_fingerprint: string;
                owned: number;
                remembered: number;
            }>();
        if (!prior) return;
        if (!prior.owned || prior.payload_fingerprint !== fingerprint)
            return message(c, l, 409, marker);
        // A lost 201 may have taken the first Set-Cookie with it. Only
        // deliver that same grant, never create or rotate one on replay.
        if (prior.remembered) device?.commit();
        return message(c, l, 200, marker);
    };
    if (attempts.length) {
        const prior = await previous();
        if (prior) return prior;
    }
    const publicId = crypto.randomUUID(),
        recovery = freshToken();
    const recoveryDigest = await recoveryHash(c, recovery);
    const now = c.get("now");
    for (let attempt = 0; attempt < 5; attempt++) {
        const alias = authorAlias(l);
        try {
            // No unpublished text in the public projection, preview or FTS index.
            // A failed owner grant or duplicate revision rolls the whole batch back.
            await db.batch([
                db
                    .prepare(
                        "INSERT INTO stories(public_id,author_alias,locale,status,category_key,reviews_open,title,body,folded_title,folded_body,content_hash) VALUES(?,?,?,'unpublished',?,?,'','','','','')",
                    )
                    .bind(
                        publicId,
                        alias,
                        content.code,
                        revision.category ?? "",
                        revision.reviews,
                    ),
                db
                    .prepare(
                        "INSERT INTO write_revisions(story,revision,title,body,author_display_name,category_key,subtopic_key,reviews_open,response_expectation,submitted_at,age_confirmed_at,submission_key_hash,payload_fingerprint) SELECT id,1,?,?,?,?,?,?,?,?,?,?,? FROM stories WHERE public_id=?",
                    )
                    .bind(
                        revision.title,
                        revision.body,
                        revision.author,
                        revision.category,
                        revision.subtopic,
                        revision.reviews,
                        revision.expectation,
                        now,
                        now,
                        key,
                        fingerprint,
                        publicId,
                    ),
                db
                    .prepare(
                        "INSERT INTO ownership(story,session_hash,device_hash,recovery_hash) SELECT id,?,?,? FROM stories WHERE public_id=?",
                    )
                    .bind(
                        session,
                        device?.hash ?? null,
                        recoveryDigest,
                        publicId,
                    ),
            ]);
            device?.commit();
            return receipt(
                c,
                l,
                content,
                publicId,
                alias,
                recovery,
                marker,
                Boolean(revision.author),
            );
        } catch (error) {
            if (
                error instanceof Error &&
                error.message.includes("stories.author_alias")
            )
                continue;
            const prior = await previous();
            if (!prior) throw error;
            return prior;
        }
    }
    return message(c, l, 503);
}

write.on(["GET", "POST"], "/:locale/write", async (c) => {
    c.header("Cache-Control", "private, no-store, max-age=0");
    c.header("Pragma", "no-cache");
    c.header("X-Robots-Tag", "noindex, nofollow, noarchive");
    const l = lang(c.req.param("locale"));
    if (!l) return c.notFound();
    try {
        if (c.req.method === "GET") {
            const saved = await takeErrors(c, l);
            const session = await sessionHash(c, true);
            const form = saved ?? {
                input: initial(l, new URL(c.req.url)),
                errors: {},
            };
            if (
                !form.input.idempotency_key ||
                !keyPattern(l).test(form.input.idempotency_key)
            ) {
                form.input.idempotency_key = freshToken();
            }
            const marker = await draftMarker(
                c,
                "guest",
                form.input.idempotency_key,
            );
            return render(
                c,
                l,
                l.write.write_title,
                <Composer
                    marker={marker}
                    attempt={await draftAttempt(
                        c,
                        session,
                        await recoveryHash(
                            c,
                            "submission:" + form.input.idempotency_key,
                        ),
                        seconds(c) + Math.floor(l.write.retention / 1000),
                    )}
                    l={l}
                    csrf={csrfToken(c)}
                    {...form}
                />,
            );
        }
        const data = await c.req.formData();
        const form = validate(l, data);
        if (Object.keys(form.errors).length) {
            await saveErrors(c, l, form);
            return c.redirect(new URL(path(l), c.req.url).href, 302);
        }
        return await store(c, l, form.input, data.getAll("draft_attempt"));
    } catch {
        // Never emit form text, session values or SQL parameters on a storage error.
        return message(c, l, 503);
    }
});

function canRevise(story: Owned) {
    if (story.status === "public") return true;
    if (story.status === "unpublished")
        return (
            story.review === "pending" || story.review === "changes_requested"
        );
    return (
        story.status === "withdrawn" &&
        !!story.republish_requested_at &&
        story.review === "changes_requested"
    );
}

export function WriteRevision({
    l,
    story,
    csrf,
    base,
    invalid,
}: {
    l: Language;
    story: Owned;
    csrf: string;
    base: string;
    invalid?: Validation;
}) {
    if (!canRevise(story)) return null;
    const t = l.write;
    const errors = invalid?.errors ?? {};
    const focus = Object.keys(errors)[0];
    const props = (key: (typeof textFields)[number]) => ({
        id: key,
        name: key,
        lang: story.locale,
        autofocus: focus === key,
        "aria-invalid": errors[key] ? ("true" as const) : ("false" as const),
        "aria-describedby":
            errors[key] || key === "author_display_name"
                ? key + "-description"
                : undefined,
    });
    return (
        <details open={!!invalid}>
            <summary>{l.guest.revise_confession}</summary>
            <form
                class="write-form"
                method="post"
                action={base + "/my/" + story.public_id + "/revision"}
            >
                <input
                    type="hidden"
                    name="_token"
                    value={csrf}
                    autocomplete="off"
                />
                <input
                    type="hidden"
                    name="expected_lock_version"
                    value={story.version}
                />
                <Field
                    name="title"
                    label={t.write_subject}
                    error={errors.title}
                >
                    <input
                        {...props("title")}
                        required
                        autocomplete="off"
                        data-codepoint-limit={t.titleLimit}
                        data-over={t.excess}
                        value={invalid?.input.title ?? story.title}
                    />
                </Field>
                <Field
                    name="author_display_name"
                    label={t.author_name_label}
                    hint={t.author_name_hint}
                    error={errors.author_display_name}
                >
                    <input
                        {...props("author_display_name")}
                        autocomplete="off"
                        data-codepoint-limit={t.authorLimit}
                        data-over={t.excess}
                        value={
                            invalid?.input.author_display_name ??
                            story.author_display_name ??
                            ""
                        }
                    />
                </Field>
                <Field name="body" label={t.write_body} error={errors.body}>
                    <textarea
                        {...props("body")}
                        rows={8}
                        required
                        data-codepoint-limit={t.bodyLimit}
                        data-over={t.excess}
                    >
                        {invalid?.input.body ?? story.body}
                    </textarea>
                </Field>
                <button class="button button-primary" type="submit">
                    {t.write_submit}
                </button>
            </form>
        </details>
    );
}

// Repeat both the ownership and state checks in the mutation. The previous public
// text and its search index remain untouched until moderation approves a revision.
const revisionInsert = `INSERT INTO write_revisions
    (story,revision,title,body,author_display_name,category_key,subtopic_key,reviews_open,
     response_expectation,submitted_at,age_confirmed_at,submission_key_hash,payload_fingerprint)
    SELECT s.id,COALESCE(r.revision,0)+1,?,?,?,
        CASE WHEN r.story IS NULL THEN s.category_key ELSE r.category_key END,
        CASE WHEN r.story IS NULL THEN s.subtopic ELSE r.subtopic_key END,
        s.reviews_open,
        CASE WHEN r.story IS NULL THEN s.response_expectation ELSE r.response_expectation END,
        ?,r.age_confirmed_at,?,?
    FROM stories s ${latest}
    WHERE s.public_id=? AND s.version=? AND s.deleted_at IS NULL
      AND s.id IN (${granted})
      AND (s.status='public'
        OR (s.status='unpublished' AND r.status IN ('pending','changes_requested'))
        OR (s.status='withdrawn' AND s.republish_requested_at IS NOT NULL AND r.status='changes_requested'))`;

write.post("/:locale/my/:id/revision", async (c) => {
    c.header("Cache-Control", "private, no-store, max-age=0");
    c.header("X-Robots-Tag", "noindex, nofollow, noarchive");
    const l = lang(c.req.param("locale")),
        id = c.req.param("id");
    if (!l || !safeId(id)) return c.notFound();
    const db = c.env.DB;
    const base = "/" + l.segment;
    const status = base + "/my/" + id;
    const csrf = csrfToken(c);
    const reply = (code: 409 | 422 | 503, content: Child) =>
        c.html(
            <Page
                language={l}
                title={l.guest.revise_confession}
                heading={l.guest.revise_confession}
                origin={new URL(c.req.url).origin}
                rows={[]}
                csrf={csrf}
                returnTo={status}
                iconName="user-round"
                content={
                    <section class="write-page">
                        <h1>{l.guest.revise_confession}</h1>
                        {content}
                        <a href={status}>{l.write.write_owner_link}</a>
                    </section>
                }
            />,
            code,
        );
    const conflict = () =>
        reply(409, <p role="alert">{l.write.write_conflict_body}</p>);
    try {
        const { stories } = await grants(c);
        const find = () =>
            db
                .prepare(privateStory + " AND s.public_id=?")
                .bind(...stories, id)
                .first<Owned>();
        const story = await find();
        if (!story) return c.notFound();
        const data = await c.req.formData();
        const versions = data.getAll("expected_lock_version");
        if (
            versions.length !== 1 ||
            typeof versions[0] !== "string" ||
            !/^[1-9]\d*$/.test(versions[0])
        )
            return reply(422, <p role="alert">{l.write.validation_refresh}</p>);
        if (versions[0] !== String(story.version) || !canRevise(story))
            return conflict();
        const form = validate(l, data, true);
        if (Object.keys(form.errors).length)
            return reply(
                422,
                <WriteRevision
                    l={l}
                    story={story}
                    base={base}
                    csrf={csrf}
                    invalid={form}
                />,
            );
        const { title, body, author_display_name } = form.input;
        const author =
            author_display_name === undefined
                ? story.author_display_name
                : author_display_name || null;
        // Both follow-up updates depend on a freshly generated, single-use insert
        // key, so a concurrent edit or revoked grant cannot cancel another draft.
        const key = await recoveryHash(c, "revision:" + freshToken());
        const fingerprint = await recoveryHash(
            c,
            "payload:" +
                JSON.stringify([id, story.version, title, body, author]),
        );
        const [inserted] = await db.batch([
            db
                .prepare(revisionInsert)
                .bind(
                    title!,
                    body!,
                    author,
                    c.get("now"),
                    key,
                    fingerprint,
                    id,
                    story.version,
                    ...stories,
                ),
            db
                .prepare(
                    "UPDATE write_revisions SET status='cancelled' WHERE story=(SELECT story FROM write_revisions WHERE submission_key_hash=?) AND submission_key_hash<>? AND status='pending'",
                )
                .bind(key, key),
            db
                .prepare(
                    "UPDATE stories SET version=version+1 WHERE id=(SELECT story FROM write_revisions WHERE submission_key_hash=?)",
                )
                .bind(key),
        ]);
        if (!inserted?.meta.changes)
            return (await find()) ? conflict() : c.notFound();
        return c.redirect(status, 302);
    } catch {
        return reply(503, <p role="alert">{l.write.write_unavailable}</p>);
    }
});

export { validate as validateStory };
