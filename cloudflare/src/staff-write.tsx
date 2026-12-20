import { Hono } from "hono";
import catalog from "../.generated/catalog.json";
import { languages, lang } from "./data";
import type { ReaderApp, ReaderContext } from "./grants";
import { currentStaff } from "./staff-auth";
import { StaffPage } from "./staff-shell";
import { validateStory } from "./write";
import { TopicPicker } from "./search-page";
import { csrfToken, recoveryHash } from "./session";
import { freshToken } from "./session";
import {
    canPublishNow,
    fingerprint,
    publicationStatements,
    type PublicationRow,
} from "./staff-publish";
import { cancelSchedule, schedule, scheduleTime } from "./staff-calendar";

export const staffWrite = new Hono<ReaderApp>();
const base = "/:locale/moderation";
async function composer(c: ReaderContext, timed: boolean) {
    const l = lang(c.req.param("locale") ?? ""),
        staff = await currentStaff(c);
    if (!l || !staff || (timed && !staff.admin)) return c.notFound();
    const choices = languages.filter(
        (language) => staff.admin || staff.locales.includes(language.code),
    );
    const preferred =
        choices.find((choice) => choice.code === l.code) ?? choices[0];
    if (!preferred) return c.notFound();
    const home = "/" + l.segment + "/moderation",
        path = home + (timed ? "/calendar" : "/write");
    const t = l.write,
        m = l.moderation,
        ttl = l.calendar,
        now = c.get("now"),
        db = c.env.DB;
    const csrf = csrfToken(c);
    const page = Number(c.req.query("page") ?? 1),
        size = catalog.staff.pageSize;
    if (
        !Number.isInteger(page) ||
        page < 1 ||
        page > 999999 ||
        (!timed && page !== 1)
    )
        return c.notFound();
    const period = ttl.window.replace(
        ":days",
        String(catalog.staff.calendar.days),
    );
    const input: Record<string, string> = { content_locale: preferred.code },
        errors: Record<string, string> = {};
    let raw = "";
    if (c.req.method === "POST") {
        const form = await c.req.raw.formData().catch(() => null);
        if (!form) return c.body(null, 400);
        if (timed) {
            const times = form.getAll("publish_at");
            if (times.length === 1 && typeof times[0] === "string")
                raw = times[0];
            form.delete("publish_at");
        } else if (form.has("publish_at")) return c.body(null, 422);
        const checked = validateStory(l, form);
        Object.assign(input, checked.input);
        Object.assign(errors, checked.errors);
        const lang = choices.find(
            (choice) => choice.code === input.content_locale,
        );
        if (!lang) return c.notFound();
        if (!input.category_key) errors.category_key = t.validation_topic;
        const when = timed ? scheduleTime(raw, now) : undefined;
        if (timed && !when) errors.publish_at = period;
        if (Object.keys(errors).length === 0) {
            const row: PublicationRow = {
                locale: lang.code,
                category_key: input.category_key!,
                subtopic_key: input.subtopic_key || null,
                title: input.title!,
                body: input.body!,
                author_display_name: input.author_display_name || null,
                reviews_open: input.reviews_open !== "0",
                response_expectation: input.response_expectation || null,
            };
            const key = await recoveryHash(
                c,
                "staff:" +
                    staff.id +
                    ":" +
                    (timed ? "calendar" : "direct") +
                    ":" +
                    input.idempotency_key,
            );
            if (when)
                return (await schedule(c, staff, row, key, when))
                    ? c.redirect(path, 303)
                    : c.text(t.write_conflict_body, 409);
            const gate = canPublishNow(staff, row.locale);
            const replay = async () =>
                db
                    .prepare(
                        "SELECT public_id FROM stories WHERE staff_actor=? AND publication_key=? AND publication_fingerprint=? AND status='public' AND approved=1 AND deleted_at IS NULL AND EXISTS(" +
                            gate.sql +
                            ")",
                    )
                    .bind(staff.id, key, await fingerprint(row), ...gate.args)
                    .first<string>("public_id");
            let id = await replay();
            for (let attempt = 0; !id && attempt < 5; attempt++) {
                const draft = await publicationStatements(
                    c,
                    staff,
                    row,
                    key,
                    gate,
                );
                try {
                    const [created] = await db.batch(draft.statements);
                    if (!created?.results.length) return c.notFound();
                    id = draft.publicId;
                } catch (error) {
                    if (
                        error instanceof Error &&
                        error.message.includes("stories.author_alias")
                    )
                        continue;
                    id = await replay();
                    if (!id)
                        return error instanceof Error &&
                            error.message.includes("stories.publication_key")
                            ? c.text(t.write_conflict_body, 409)
                            : c.text(t.write_unavailable, 503);
                }
            }
            if (!id) return c.text(t.write_unavailable, 503);
            return c.redirect("/" + lang.segment + "/confession/" + id, 303);
        }
    }
    const entries = timed
        ? (
              await db
                  .prepare(
                      "SELECT id,publish_at,locale,category_key FROM staff_calendar WHERE status='scheduled' ORDER BY publish_at,id LIMIT ? OFFSET ?",
                  )
                  .bind(size + 1, (page - 1) * size)
                  .all<{
                      id: number;
                      publish_at: string;
                      locale: string;
                      category_key: string;
                  }>()
          ).results
        : [];
    if (page > 1 && !entries.length) return c.notFound();
    const title = timed ? ttl.title : t.write_title;
    const [beforeRules, afterRules] = t.write_age.split(":rules");
    return c.html(
        <StaffPage l={l} staff={staff} title={title} csrf={csrf}>
            <form
                method="post"
                action={path}
                class="moderation-card write-form"
            >
                <p>{timed ? period : m.staff_publish_notice}</p>
                <input type="hidden" name="_token" value={csrf} />
                <input
                    type="hidden"
                    name="idempotency_key"
                    value={
                        errors.idempotency_key
                            ? freshToken()
                            : input.idempotency_key || freshToken()
                    }
                />
                {Object.keys(errors).length > 0 && (
                    <ul role="alert">
                        {Object.values(errors).map((error) => (
                            <li>{error}</li>
                        ))}
                    </ul>
                )}
                <label class="form-field">
                    <span>{t.content_language}</span>
                    <select name="content_locale" required>
                        {choices.map((item) => (
                            <option
                                value={item.code}
                                selected={item.code === input.content_locale}
                                lang={item.code}
                            >
                                {item.native}
                            </option>
                        ))}
                    </select>
                </label>
                <TopicPicker
                    l={l}
                    required
                    category={input.category_key ?? ""}
                    subtopic={input.subtopic_key ?? ""}
                />
                <label class="form-field">
                    <span>{t.write_subject}</span>
                    <input
                        required
                        name="title"
                        dir="auto"
                        maxlength={t.titleLimit}
                        value={input.title ?? ""}
                    />
                </label>
                <label class="form-field">
                    <span>{t.write_body}</span>
                    <textarea
                        required
                        name="body"
                        dir="auto"
                        rows={10}
                        maxlength={t.bodyLimit}
                    >
                        {input.body ?? ""}
                    </textarea>
                </label>
                <label class="form-field">
                    <span>{t.author_name_label}</span>
                    <input
                        name="author_display_name"
                        dir="auto"
                        maxlength={t.authorLimit}
                        value={input.author_display_name ?? ""}
                    />
                    <small>{t.author_name_hint}</small>
                </label>
                <label class="form-field">
                    <span>{t.write_expectation}</span>
                    <select name="response_expectation">
                        <option value="">—</option>
                        {(["share", "similar", "advice"] as const).map(
                            (key) => (
                                <option
                                    value={key}
                                    selected={
                                        input.response_expectation === key
                                    }
                                >
                                    {
                                        t[
                                            ("write_" + key) as
                                                | "write_share"
                                                | "write_similar"
                                                | "write_advice"
                                        ]
                                    }
                                </option>
                            ),
                        )}
                    </select>
                </label>
                <input type="hidden" name="reviews_open" value="0" />
                <label class="check-field">
                    <input
                        type="checkbox"
                        name="reviews_open"
                        value="1"
                        checked={input.reviews_open !== "0"}
                    />
                    <span>{t.reviews_open}</span>
                </label>
                {timed && (
                    <label class="form-field">
                        <span>{ttl.time} (UTC)</span>
                        <input
                            type="datetime-local"
                            required
                            name="publish_at"
                            value={raw}
                        />
                    </label>
                )}
                <label class="check-field">
                    <input
                        type="checkbox"
                        name="age_confirmed"
                        value="1"
                        required
                    />
                    <span>
                        {beforeRules}
                        <a
                            href={"/" + l.segment + "/legal/community"}
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            {t.write_rules}
                        </a>
                        {afterRules}
                    </span>
                </label>
                <button class="button button-primary" type="submit">
                    {timed ? ttl.plan : m.staff_publish}
                </button>
            </form>
            {timed && (
                <section>
                    <h2>{ttl.scheduled}</h2>
                    {entries.slice(0, size).map((row) => (
                        <form
                            class="moderation-card"
                            method="post"
                            action={path + "/" + row.id + "/cancel"}
                        >
                            <input type="hidden" name="_token" value={csrf} />
                            <p>
                                {row.publish_at} UTC · {row.locale} ·{" "}
                                {l.categories[row.category_key]?.label}
                            </p>
                            <button
                                class="button button-secondary"
                                type="submit"
                            >
                                {ttl.cancel}
                            </button>
                        </form>
                    ))}
                    <nav aria-label={l.ui.pagination}>
                        {page > 1 && (
                            <a rel="prev" href={"?page=" + (page - 1)}>
                                {page - 1}
                            </a>
                        )}{" "}
                        <span aria-current="page">{page}</span>{" "}
                        {entries.length > size && (
                            <a rel="next" href={"?page=" + (page + 1)}>
                                {page + 1}
                            </a>
                        )}
                    </nav>
                </section>
            )}
        </StaffPage>,
        Object.keys(errors).length ? 422 : 200,
    );
}
for (const name of ["write", "calendar"])
    staffWrite.on(["GET", "POST"], base + "/" + name, (c) =>
        composer(c, name === "calendar"),
    );
staffWrite.post(base + "/calendar/:entry/cancel", async (c) => {
    const member = await currentStaff(c),
        id = Number(c.req.param("entry"));
    if (!member?.admin || !Number.isSafeInteger(id) || id <= 0)
        return c.notFound();
    return (await cancelSchedule(c, member, id))
        ? c.redirect("/" + c.req.param("locale") + "/moderation/calendar", 303)
        : c.body(null, 409);
});
