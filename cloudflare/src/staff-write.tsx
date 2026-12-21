import { Hono } from "hono";
import catalog from "../.generated/catalog.json";
import { languages, lang } from "./data";
import type { ReaderApp, ReaderContext } from "./grants";
import { currentStaff } from "./staff-auth";
import { StaffPage } from "./staff-shell";
import { Composer, validateStory } from "./write";
import { Pagination } from "./search-page";
import { csrfToken, recoveryHash } from "./session";
import { freshToken } from "./session";
import {
    canPublishNow,
    fingerprint,
    publicationStatements,
    type PublicationRow,
} from "./staff-publish";
import {
    completedStaffDraft,
    draftMarker,
    draftScope,
    publishedRedirect,
} from "./staff-draft";
import {
    epoch,
    calendarPage,
    cancelSchedule,
    schedule,
    scheduleTime,
} from "./staff-calendar";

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
        ttl = l.calendar,
        now = c.get("now"),
        db = c.env.DB;
    const csrf = csrfToken(c);
    const scope = await draftScope(c, staff.id, timed);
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
                    ? publishedRedirect(c, path, scope, input.idempotency_key!)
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
            return publishedRedirect(
                c,
                "/" + lang.segment + "/confession/" + id,
                scope,
                input.idempotency_key!,
            );
        }
    }
    const entries = timed ? await calendarPage(c, staff, page, size) : [];
    if (page > 1 && !entries.length) return c.notFound();
    const title = timed ? ttl.title : t.write_title;
    const receipt = timed ? await completedStaffDraft(c) : undefined;
    const submitted = receipt?.scope === scope ? receipt : undefined;
    if (errors.idempotency_key || !input.idempotency_key)
        input.idempotency_key = freshToken();
    const marker = await draftMarker(c, scope, input.idempotency_key);
    const stamp = (delta: number) =>
        new Date(epoch(now) + delta).toISOString().slice(0, 16);
    const total = entries[0]?.total ?? 0;
    return c.html(
        <StaffPage l={l} staff={staff} title={title} csrf={csrf}>
            {staff.admin && (
                <div class="moderation-actions">
                    <a
                        class="button button-secondary"
                        href={home + (timed ? "/write" : "/calendar")}
                    >
                        {timed ? t.write_title : ttl.title}
                    </a>
                </div>
            )}
            {submitted && (
                <p
                    class="moderation-panel"
                    role="status"
                    data-clear-confession-draft={submitted.scope}
                    data-submission={submitted.submission}
                >
                    {ttl.scheduled}
                </p>
            )}
            {timed && (
                <section class="moderation-panel">
                    <h2>
                        {ttl.scheduled} · {total}
                    </h2>
                    {entries.map((row) => (
                        <form
                            class="calendar-item"
                            method="post"
                            action={path + "/" + row.id + "/cancel"}
                        >
                            <input type="hidden" name="_token" value={csrf} />
                            <div>
                                <time
                                    datetime={row.when.replace(" ", "T") + "Z"}
                                >
                                    {row.when} UTC
                                </time>{" "}
                                · {row.locale} ·{" "}
                                {l.categories[row.category]?.label}
                                {row.subtopic && (
                                    <>
                                        {" "}
                                        ·{" "}
                                        {
                                            l.categories[row.category]
                                                ?.subtopics[row.subtopic]?.label
                                        }
                                    </>
                                )}
                                <strong dir="auto">
                                    {row.title ?? ttl.blocked}
                                </strong>
                            </div>
                            <button
                                class="button button-secondary"
                                type="submit"
                            >
                                {ttl.cancel}
                            </button>
                        </form>
                    ))}
                    <Pagination
                        l={l}
                        page={page}
                        last={Math.ceil(total / size)}
                        href={(n) => (n === 1 ? path : path + "?page=" + n)}
                    />
                </section>
            )}
            <Composer
                l={l}
                csrf={csrf}
                input={input}
                errors={errors}
                staff={{
                    scope,
                    marker,
                    action: path,
                    choices,
                    preferred: preferred.code,
                    calendar: timed
                        ? {
                              value: raw,
                              min: stamp(60000),
                              max: stamp(
                                  catalog.staff.calendar.days * 86400000,
                              ),
                              window: period,
                              error: errors.publish_at,
                          }
                        : undefined,
                }}
            />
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
