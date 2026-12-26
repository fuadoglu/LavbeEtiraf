import { Hono } from "hono";
import type { Child } from "hono/jsx";
import catalog from "../.generated/catalog.json";
import { languages, lang, type Language } from "./data";
import { safeId, type ReaderApp, type ReaderContext as C } from "./grants";
import {
    currentStaff,
    staffChallenge,
    activeStaffSql,
    activeAdminSql,
    freshAdminSql,
    type Staff,
} from "./staff-auth";
import { audit } from "./staff-effects";
import { StaffPage } from "./staff-shell";
import { csrfToken, recoveryHash } from "./session";
import {
    assessments,
    brief,
    calendar,
    cancel,
    controls,
    cycle,
    dates,
    editorSamples,
    forecast,
    getRules,
    kinds,
    monthLimit,
    phases,
    plan,
    previewRule,
    publish,
    purposes,
    readDraft,
    ready,
    reviewScope,
    spending,
    summary,
    synchronize,
    type Controls,
    type Rule,
    type Task,
    type Kind,
} from "./automation-jobs";

export const staffAutomation = new Hono<ReaderApp>();
const route = "/:locale/moderation/automation";
const home = (l: Language) => "/" + l.segment + "/moderation/automation";
const config = catalog.automation;
const tabs = ["plan", "drafts", "review", "settings"] as const;
const buckets = ["urgent", "sample"] as const;
type Section = (typeof tabs)[number];
type Selection = {
    section: Section;
    language: string;
    kind: Kind;
    topic: string;
    state: string;
    page: number;
};
type Props = {
    c: C;
    l: Language;
    staff: Staff;
    csrf: string;
    settings: Controls;
    now: string;
};
// The production wrapper grants only draft generation and shadow review.
// These checks also apply to hand-crafted POSTs and previously saved controls.
function allowed(p: Props, action: (typeof purposes)[number]) {
    if (!p.c.env.PRODUCTION) return true;
    const ai = p.c.env.SERVICES?.ai;
    if (action === "generate")
        return ai?.generate === true && ai.dailyDrafts > 0;
    return action === "review" && !!ai?.noticeSince && ai.noticeSince <= p.now;
}
function draftAllowed(p: Props, locale: string, kind: Kind) {
    return (
        !p.c.env.PRODUCTION ||
        (kind === "confession" &&
            allowed(p, "generate") &&
            !!p.c.env.SERVICES?.ai?.languages.includes(locale))
    );
}
const time = () => Math.floor(Date.now() / 1000);
const num = (s: string) =>
    /^(0|[1-9]\d*)$/.test(s) && Number.isSafeInteger(Number(s))
        ? Number(s)
        : -1;
const input = (f: FormData, k: string) =>
    f.getAll(k).length === 1 && typeof f.get(k) === "string"
        ? String(f.get(k))
        : "";
const checked = (f: FormData, key: string) =>
    ["1", "on", "yes", "true"].includes(input(f, key));
const unique = <T extends string>(
    f: FormData,
    key: string,
    values: readonly T[],
) => {
    const all = f.getAll(key + "[]"),
        matches = values.filter((v) => all.includes(v));
    return all.length === matches.length ? matches : null;
};
const options = (p: Props) =>
    languages.filter((l) => p.staff.locales.includes(l.code));
const fields = async (c: C) => c.req.formData().catch(() => new FormData());
async function props(c: C, admin = false) {
    const l = lang(c.req.param("locale") ?? ""),
        staff = await currentStaff(c);
    if (!l || !staff || (admin && !staff.admin)) return null;
    return {
        c,
        l,
        staff,
        csrf: csrfToken(c),
        settings: await controls(c.env),
        now: c.get("now"),
    };
}
function choose(p: Props, form?: FormData): Selection | null {
    const { staff, l, c } = p;
    const q = new URL(c.req.url).searchParams;
    if ([...q.keys()].some((k) => q.getAll(k).length !== 1)) return null;
    const value = (key: string, defaultValue: string) =>
        form ? input(form, key) : (q.get(key) ?? defaultValue);
    const language = value(
        "language",
        staff.locales.includes(l.code) ? l.code : staff.locales[0]!,
    );
    const section = form
        ? "plan"
        : (q.get("section") ?? (staff.admin ? "plan" : "review"));
    const kind = value("kind", "confession"),
        topic = value("topic", Object.keys(l.categories)[0]!);
    const state = q.get("state") ?? (section === "drafts" ? "draft" : "urgent"),
        page = num(q.get("page") ?? "1");
    if (
        !tabs.some((k) => k === section) ||
        !staff.locales.includes(language) ||
        (!staff.admin && section !== "review") ||
        !kinds.some((k) => k === kind) ||
        !Object.hasOwn(l.categories, topic) ||
        (section === "drafts" && !phases.some((v) => v === state)) ||
        (section === "review" && !buckets.some((v) => v === state)) ||
        page < 1 ||
        page > 1_000_000
    )
        return null;
    return {
        language,
        section: section as Section,
        kind: kind as Kind,
        topic,
        state,
        page,
    };
}
function Hidden({ data }: { data: Record<string, string | number> }) {
    return (
        <>
            {Object.entries(data).map(([name, value]) => (
                <input
                    type="hidden"
                    name={name}
                    value={value}
                    autocomplete="off"
                />
            ))}
        </>
    );
}
const link = (l: Language, args: Record<string, string>) =>
    home(l) + "?" + new URLSearchParams(args);
function pager(l: Language, s: Selection, next: boolean) {
    const href = (page: number) =>
        link(l, {
            language: s.language,
            topic: s.topic,
            kind: s.kind,
            section: s.section,
            state: s.state,
            page: String(page),
        });
    return (
        <nav class="pagination" aria-label={l.ui.pagination}>
            {s.page > 1 && (
                <a rel="prev" href={href(s.page - 1)}>
                    {l.ui.back}
                </a>
            )}
            <span aria-current="page">{s.page}</span>
            {next && (
                <a rel="next" href={href(s.page + 1)}>
                    {l.panel.next}
                </a>
            )}
        </nav>
    );
}
const select = (
    name: string,
    label: string,
    choices: Record<string, string>,
    selected: string,
) => (
    <label>
        {label}
        <select name={name}>
            {Object.entries(choices).map(([key, word]) => (
                <option value={key} selected={selected === key}>
                    {word}
                </option>
            ))}
        </select>
    </label>
);
const numbers = (name: string, label: string, value: number, max: number) => (
    <label>
        {label}
        <input
            type="number"
            min={0}
            max={max}
            value={value}
            name={name}
            required
        />
    </label>
);
function serverSummary(p: Props) {
    const { c, settings, l } = p,
        t = l.automation;
    const ai = c.env.PRODUCTION ? c.env.SERVICES?.ai : undefined;
    if (!ai) return t.offline;
    const state = (on: boolean) =>
        on ? l.moderation.workspace_enabled : l.moderation.workspace_disabled;
    const active = ready(c.env, settings);
    return (
        <>
            <strong>OpenAI · {ai.model}</strong>
            {(["generate", "review"] as const).map((k) => (
                <div>
                    {k === "generate"
                        ? t.generate + " (" + t.confession + ")"
                        : t.shadow}{" "}
                    · {l.studio.server} · {state(allowed(p, k))} · {t.settings}{" "}
                    · {state(active && !!settings[k] && allowed(p, k))}
                </div>
            ))}
            <div>
                {t.limits} · {ai.dailyDrafts} {t.drafts} · {ai.dailyCents}{" "}
                {t.cents} · {l.aiBudget.monthly} · {ai.monthlyCents} {t.cents}
            </div>
        </>
    );
}
function render(p: Props, s: Selection, body: Child, status: 200 | 422 = 200) {
    const { l, staff, csrf, settings, c } = p,
        t = l.automation,
        m = l.moderation;
    const { section, kind, language, topic, state } = s;
    return c.html(
        <StaffPage
            l={l}
            staff={staff}
            csrf={csrf}
            title={staff.admin ? t.title : t.review}
        >
            <div class="studio">
                {staff.admin && (
                    <>
                        {(!!settings.generate || !!settings.review) && (
                            <form action={home(l) + "/settings"} method="post">
                                <Hidden
                                    data={{
                                        _token: csrf,
                                        version: settings.version,
                                    }}
                                />
                                <button
                                    class="button button-secondary"
                                    name="action"
                                    value="stop"
                                >
                                    {t.stop}
                                </button>
                            </form>
                        )}
                        <nav class="workspace-tabs" aria-label={t.title}>
                            {tabs.map((tab) => (
                                <a
                                    href={link(l, {
                                        section: tab,
                                        language,
                                        kind,
                                        topic,
                                    })}
                                    aria-current={
                                        section === tab ? "page" : undefined
                                    }
                                >
                                    {t[tab]}
                                </a>
                            ))}
                        </nav>
                        <div class="studio-notice">{serverSummary(p)}</div>
                    </>
                )}
                {section !== "settings" && (
                    <form
                        method="get"
                        action={home(l)}
                        class="moderation-filters workspace-toolbar"
                    >
                        <Hidden data={{ section }} />
                        {select(
                            "language",
                            m.target_language,
                            Object.fromEntries(
                                options(p).map((o) => [o.code, o.native]),
                            ),
                            language,
                        )}
                        {section === "plan" &&
                            select(
                                "topic",
                                m.topic,
                                Object.fromEntries(
                                    Object.entries(l.categories).map(
                                        ([k, v]) => [k, v.label],
                                    ),
                                ),
                                topic,
                            )}
                        {section !== "drafts" &&
                            select(
                                "kind",
                                t.kind,
                                {
                                    confession: t.confession,
                                    comment: t.comment,
                                },
                                kind,
                            )}
                        {section !== "plan" &&
                            select(
                                "state",
                                m.state,
                                Object.fromEntries(
                                    (section === "drafts"
                                        ? phases
                                        : buckets
                                    ).map((k) => [k, t[k]]),
                                ),
                                state,
                            )}
                        <button class="button button-secondary" type="submit">
                            {m.workspace_filter}
                        </button>
                    </form>
                )}
                {body}
            </div>
        </StaffPage>,
        status,
    );
}
type Proposal = {
    fields: Record<string, string | number>;
    impact: { affected: number; maximum: number; ceiling: number };
    signature: string;
};
async function planPage(p: Props, s: Selection, preview?: Proposal) {
    const { l, c, now, settings, csrf } = p,
        t = l.automation;
    const daily = await plan(c.env, now, settings),
        { language, kind, topic } = s;
    const rows = daily.rows.filter(
            (r) => r.kind === kind && r.locale === language,
        ),
        row = rows.find((r) => r.category === topic)!;
    const week = await forecast(c.env, now, row);
    const info = await brief(c.env, {
        ...row,
        slot: row.attempts + 1,
        day: daily.d.day,
    });
    const content = languages.find((o) => o.code === language)!;
    const limit = config.production.max_target,
        canDraft = draftAllowed(p, language, kind),
        fields = {
            _token: csrf,
            version: settings.version,
            language,
            kind,
            topic,
        };
    const action = home(l) + "/rule";
    const suggestion = Math.max(
        0,
        Math.min(
            row.ceiling,
            Math.ceil((row.minimum + row.maximum) / 2 - row.people / 28),
        ),
    );
    return render(
        p,
        s,
        <>
            <section class="moderation-panel">
                <h2>
                    {t.plan} · {daily.d.day}
                </h2>
                <dl class="studio-stats studio-plan-summary">
                    <div>
                        <dt>{t.limits}</dt>
                        <dd>
                            {daily.minimum}–{daily.maximum}
                        </dd>
                    </div>
                    <div>
                        <dt>{t.target}</dt>
                        <dd>{daily.target}</dd>
                    </div>
                    <div>
                        <dt>{l.studio.people}</dt>
                        <dd>{daily.people}</dd>
                    </div>
                    <div>
                        <dt>{t.available}</dt>
                        <dd>{daily.available}</dd>
                    </div>
                    <div>
                        <dt>{t.reserved}</dt>
                        <dd>{daily.allocated}</dd>
                    </div>
                </dl>
                <div
                    class="workspace-table-wrap"
                    role="region"
                    tabindex={0}
                    aria-labelledby="plan-rules"
                >
                    <table class="workspace-bulk-table studio-plan-table">
                        <caption id="plan-rules">{t.rules}</caption>
                        <thead>
                            <tr>
                                <th>{l.moderation.topic}</th>
                                {(
                                    [
                                        "target",
                                        "guest",
                                        "staff",
                                        "pending",
                                        "ai",
                                        "reserved",
                                        "remaining",
                                    ] as const
                                ).map((k) => (
                                    <th>{t[k]}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((r) => (
                                <tr>
                                    <th scope="row">
                                        <a
                                            aria-current={
                                                r.category === topic
                                                    ? "true"
                                                    : undefined
                                            }
                                            href={
                                                link(l, {
                                                    section: "plan",
                                                    language,
                                                    kind,
                                                    topic: r.category,
                                                }) + "#plan-editor"
                                            }
                                        >
                                            {l.categories[r.category]!.label}
                                        </a>
                                    </th>
                                    <td>{r.target}</td>
                                    <td>{r.guest}</td>
                                    <td>{r.staff}</td>
                                    <td>{r.pending}</td>
                                    <td>{r.ai}</td>
                                    <td>{r.reserved}</td>
                                    <td>{r.remaining}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <h3 id="plan-editor" tabindex={-1}>
                    {l.categories[topic]!.label} · {t[row.source]}
                </h3>
                <p>{t.priority}</p>
                <p>
                    {t.recent} · {l.studio.people} {row.people} · {t.ai}{" "}
                    {row.recentAI} · {t.suggested} {suggestion}
                </p>
                <p>
                    {l.aiBudget.reduction} {row.reduction} ·{" "}
                    {l.aiBudget.people_window.replace(":days", "7")} {row.week}{" "}
                    · {l.aiBudget.people_window.replace(":days", "30")}{" "}
                    {row.total}
                </p>
                {preview && (
                    <form
                        class="moderation-decision-form"
                        method="post"
                        action={action}
                    >
                        <Hidden
                            data={{
                                ...preview.fields,
                                _token: csrf,
                                signature: preview.signature,
                            }}
                        />
                        <p>
                            {t.affected} {preview.impact.affected} · {t.maximum}{" "}
                            {preview.impact.maximum} · {t.ceiling}{" "}
                            {preview.impact.ceiling}
                        </p>
                        <button
                            class="button button-primary"
                            name="action"
                            value="apply"
                        >
                            {t.apply}
                        </button>
                    </form>
                )}
                <form
                    class="moderation-decision-form"
                    action={action}
                    method="post"
                >
                    <Hidden data={fields} />
                    <div class="studio-fields">
                        {select(
                            "scope",
                            t.scope,
                            {
                                pair: t.pair,
                                language: t.language,
                                global: t.global,
                            },
                            "pair",
                        )}
                        {numbers("minimum", t.minimum, row.minimum, limit)}
                        {numbers("maximum", t.maximum, row.maximum, limit)}
                        {numbers(
                            "ceiling",
                            t.ceiling,
                            canDraft ? row.ceiling : 0,
                            canDraft ? limit : 0,
                        )}
                    </div>
                    <label class="age-confirmation">
                        <input type="checkbox" name="inherit" value="1" />{" "}
                        {l.studio.inherit}
                    </label>
                    <button
                        name="action"
                        value="preview"
                        class="button button-secondary"
                    >
                        {l.moderation.bulk_preview}
                    </button>
                </form>
            </section>
            <section class="moderation-panel">
                <h2>{l.studio.weekly}</h2>
                <dl class="studio-stats studio-week-summary">
                    {week.map((r) => (
                        <div>
                            <dt>{r.date}</dt>
                            <dd>{r.target}</dd>
                        </div>
                    ))}
                </dl>
                <h3>{l.studio.brief}</h3>
                <p>
                    {info.min}–{info.max} {l.studio.chars}
                </p>
                {"voice" in info && (
                    <p>
                        {l.studio[info.voice]} · {l.studio[info.form]} ·{" "}
                        {
                            content.categories[topic]!.subtopics[info.subject]!
                                .label
                        }
                    </p>
                )}
                <p lang={language}>{info.register}</p>
                <p lang={language}>{info.dialogue}</p>
                {"setting" in info && (
                    <p lang={language}>
                        {info.reference ? (
                            <a href={info.reference} rel="noreferrer noopener">
                                {info.setting}
                            </a>
                        ) : (
                            info.setting
                        )}
                    </p>
                )}
                {kind === "confession" && (
                    <details>
                        <summary>{t.rotation}</summary>
                        <p>{t.rotation_hint}</p>
                        <dl>
                            {Array.from({ length: cycle }, (_, i) =>
                                daily.d.date(i),
                            ).map((day) => (
                                <>
                                    <dt>{day}</dt>
                                    <dd>
                                        {[...calendar(language, day)]
                                            .map(
                                                ([cat, key]) =>
                                                    content.categories[cat]!
                                                        .subtopics[key]!.label,
                                            )
                                            .join(", ") || "—"}
                                    </dd>
                                </>
                            ))}
                        </dl>
                    </details>
                )}
            </section>
        </>,
    );
}
async function settingsPage(p: Props, s: Selection, error = false) {
    const { l, c, settings: a, csrf, now } = p,
        t = l.automation,
        b = l.aiBudget;
    const production = c.env.PRODUCTION,
        ai = c.env.SERVICES?.ai,
        cap = production
            ? Math.min(config.max_daily_cents, ai?.dailyCents ?? 0)
            : config.max_daily_cents,
        cost = await spending(c.env, now, a),
        ratings = production ? null : await editorSamples(c.env, a, now);
    const rates = (
        entries: Record<string, { input: number; output: number }>,
    ) =>
        Object.fromEntries(
            Object.entries(entries).map(([k, v]) => [
                k,
                k + " · " + v.input + " / " + v.output,
            ]),
        );
    return render(
        p,
        s,
        <>
            <section class="moderation-panel">
                {error && (
                    <p role="alert">
                        {production ? l.growth.invalid : t.controls_error}
                    </p>
                )}
                <form
                    class="moderation-decision-form"
                    method="post"
                    action={home(l) + "/settings"}
                >
                    <Hidden data={{ _token: csrf, version: a.version }} />
                    {production ? (
                        <Hidden
                            data={{
                                story_model: "",
                                model_profile: ai?.model ?? "",
                            }}
                        />
                    ) : (
                        <>
                            {select(
                                "story_model",
                                t.writer,
                                {
                                    "": t.shared_model,
                                    ...rates(config.story_profiles),
                                },
                                a.story_model ?? "",
                            )}
                            {select(
                                "model_profile",
                                t.checker,
                                {
                                    "": l.studio.missing,
                                    ...rates(config.profiles),
                                },
                                a.model_profile ?? "",
                            )}
                            <p>
                                {t.cents} · {l.studio.input} / {l.studio.output}{" "}
                                · 1,000,000
                            </p>
                        </>
                    )}
                    <input type="hidden" name="story_rotation" value="0" />
                    <label>
                        <input
                            type="checkbox"
                            name="story_rotation"
                            checked={!!a.story_rotation}
                            value="1"
                        />{" "}
                        {t.rotation}
                    </label>
                    <p>{t.rotation_hint}</p>
                    <fieldset class="workspace-bulk-choices">
                        <legend>{t.settings}</legend>
                        {purposes
                            .filter((k) => allowed(p, k))
                            .map((k) => (
                                <label>
                                    <input
                                        type="checkbox"
                                        name="purposes[]"
                                        value={k}
                                        checked={
                                            !!a[k] &&
                                            (!production ||
                                                a.live_enabled === 1)
                                        }
                                    />
                                    {k === "review" ? t.shadow : t[k]}
                                </label>
                            ))}
                    </fieldset>
                    {numbers(
                        "generation_budget",
                        t.generation_budget + " · " + t.cents,
                        allowed(p, "generate") ? a.generation_budget : 0,
                        allowed(p, "generate") ? cap : 0,
                    )}
                    {numbers(
                        "review_budget",
                        t.review_budget + " · " + t.cents,
                        allowed(p, "review") ? a.review_budget : 0,
                        allowed(p, "review") ? cap : 0,
                    )}
                    {numbers(
                        "monthly_budget",
                        b.monthly + " · " + t.cents,
                        cost.cap,
                        monthLimit(c.env),
                    )}
                    <fieldset class="workspace-bulk-choices">
                        <legend>{l.moderation.target_language}</legend>
                        {languages
                            .filter(
                                (o) =>
                                    !production ||
                                    ai?.languages.includes(o.code),
                            )
                            .map((o) => (
                                <label>
                                    <input
                                        type="checkbox"
                                        name="languages[]"
                                        value={o.code}
                                        checked={a.languages.includes(o.code)}
                                    />
                                    {o.native}
                                </label>
                            ))}
                    </fieldset>
                    {ratings && (
                        <>
                            <p>{t.pilot_hint}</p>
                            <p>
                                {b.sample_rule
                                    .replace(
                                        ":count",
                                        String(
                                            catalog.production.editor_samples,
                                        ),
                                    )
                                    .replace(
                                        ":days",
                                        String(catalog.production.editor_days),
                                    )}
                            </p>
                            <fieldset class="workspace-bulk-choices">
                                <legend>{t.pilot}</legend>
                                {languages.flatMap((o) =>
                                    kinds.map((k) => {
                                        const key = o.code + "|" + k;
                                        return (
                                            <label>
                                                <input
                                                    type="checkbox"
                                                    name="pilot[]"
                                                    value={key}
                                                    checked={a.pilot.includes(
                                                        key,
                                                    )}
                                                />
                                                {o.native} · {t[k]} (
                                                {ratings.get(key) ?? 0}/
                                                {
                                                    catalog.production
                                                        .editor_samples
                                                }
                                                )
                                            </label>
                                        );
                                    }),
                                )}
                            </fieldset>
                        </>
                    )}
                    <button
                        type="submit"
                        class="button button-primary"
                        disabled={production && !ai}
                        name="action"
                        value="save"
                    >
                        {l.moderation.settings_save}
                    </button>
                </form>
            </section>
            <section class="moderation-panel">
                <h2>
                    {b.monthly} · {cost.month}
                </h2>
                <p>
                    {b.committed} {cost.committed}/{cost.cap} {t.cents} ·{" "}
                    {b.threshold} {cost.threshold}%
                </p>
                <p>
                    {t.spent} · {t.generation_budget} {cost.generation} ·{" "}
                    {t.review_budget} {cost.review}
                </p>
                <p>{b.estimate_hint}</p>
                <div
                    class="workspace-table-wrap"
                    role="region"
                    tabindex={0}
                    aria-labelledby="plan-activity"
                >
                    <table class="workspace-bulk-table studio-activity-table">
                        <caption id="plan-activity">{t.activity}</caption>
                        <thead>
                            <tr>
                                <th>{l.moderation.target_language}</th>
                                <th>{t.kind}</th>
                                <th>{l.moderation.state}</th>
                                <th>{b.calls}</th>
                                <th>{l.studio.input}</th>
                                <th>{l.studio.output}</th>
                                <th>{b.committed}</th>
                                <th>{b.estimate}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {cost.grouped.map((v) => (
                                <tr>
                                    <th scope="row">{v.locale}</th>
                                    <td>{t[v.kind]}</td>
                                    <td>
                                        {t[v.purpose]} ·{" "}
                                        {
                                            t[
                                                v.status as
                                                    | "completed"
                                                    | "failed"
                                                    | "reserved"
                                            ]
                                        }
                                    </td>
                                    <td>{v.calls}</td>
                                    <td>{v.inputs ?? "—"}</td>
                                    <td>{v.outputs ?? "—"}</td>
                                    <td>{v.committed / 1e6}</td>
                                    <td>
                                        {v.estimate === null
                                            ? "—"
                                            : v.estimate / 1e6}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </section>
        </>,
        error ? 422 : 200,
    );
}

async function reviewPage(p: Props, s: Selection) {
    const { c, l, settings, now, csrf } = p,
        t = l.automation;
    const data = await summary(
        c.env,
        now,
        await reviewScope(settings, s.language, s.kind),
    );
    const size = catalog.staff.historySize,
        homePath = "/" + l.segment + "/moderation";
    const entries = (
        await c.env.DB.prepare(
            "SELECT a.id,a.target,a.story,CASE WHEN a.kind='comment' THEN m.body ELSE r.body END body,CASE WHEN a.kind='comment' THEN s.title ELSE r.title END title FROM ai_cases a JOIN stories s ON s.id=a.story LEFT JOIN reader_comments m ON m.story=a.story AND m.id=a.target AND a.kind='comment' LEFT JOIN write_revisions r ON r.story=a.story AND r.revision=1 AND a.kind='confession' WHERE a.locale=? AND a.kind=? AND a.bucket=? ORDER BY a.id LIMIT ? OFFSET ?",
        )
            .bind(s.language, s.kind, s.state, size + 1, (s.page - 1) * size)
            .all<{
                id: number;
                story: number;
                target: number;
                body: string;
                title: string;
            }>()
    ).results;
    return render(
        p,
        s,
        <>
            <section class="moderation-panel">
                <h2>
                    {data.stopped
                        ? t.stopped
                        : data.qualified
                          ? t.qualified
                          : t.evidence}
                </h2>
                <dl class="studio-stats studio-plan-summary">
                    {(
                        [
                            "matched",
                            "compared",
                            "disagreements",
                            "unsafe",
                            "referred",
                            "approved",
                            "hidden",
                            "restored",
                            "median",
                            "p95",
                        ] as const
                    ).map((k) => (
                        <div>
                            <dt>{t[k]}</dt>
                            <dd>{data[k] ?? "—"}</dd>
                        </div>
                    ))}
                </dl>
            </section>
            {entries.length === 0 && <p>{l.moderation.workspace_empty}</p>}
            {entries.slice(0, size).map((r) => (
                <article class="moderation-card">
                    <h2>{r.title}</h2>
                    <p>{r.body}</p>
                    <div class="moderation-actions">
                        <a
                            class="button button-secondary"
                            href={
                                homePath +
                                (s.kind === "confession"
                                    ? "/confessions/" +
                                      r.story +
                                      "?revision_id=1"
                                    : "/participation?" +
                                      new URLSearchParams({
                                          type: "comment",
                                          target: String(r.target),
                                          language: s.language,
                                          state:
                                              s.state === "urgent"
                                                  ? "pending"
                                                  : "public",
                                      }))
                            }
                        >
                            {l.moderation.open_review}
                        </a>
                        {s.state === "sample" && (
                            <form
                                method="post"
                                action={home(l) + "/samples/" + r.id}
                            >
                                <Hidden
                                    data={{
                                        _token: csrf,
                                        language: s.language,
                                        kind: s.kind,
                                    }}
                                />
                                <button class="button button-primary">
                                    {t.sample_ok}
                                </button>
                            </form>
                        )}
                    </div>
                </article>
            ))}
            {pager(l, s, entries.length > size)}
        </>,
    );
}
async function draftPage(p: Props, s: Selection) {
    const { l, c, now, settings, csrf } = p,
        t = l.automation,
        size = catalog.staff.pageSize;
    const rows = (
        await c.env.DB.prepare(
            "SELECT t.*,s.title,m.body FROM ai_production_tasks t " +
                "LEFT JOIN stories s ON s.id=COALESCE(t.parent,t.published_id) AND s.origin='ai' AND s.approved=1 AND s.status='public' AND s.deleted_at IS NULL AND s.published_at<=? AND s.locale=t.locale " +
                "LEFT JOIN reader_comments m ON m.id=t.published_id AND m.story=s.id AND m.origin='ai' AND m.status='public' AND m.approved=1 AND m.published_at<=? AND t.kind='comment' " +
                "WHERE t.locale=? AND t.status=? ORDER BY t.id DESC LIMIT ? OFFSET ?",
        )
            .bind(now, now, s.language, s.state, size + 1, (s.page - 1) * size)
            .all<Task & { title: string | null; body: string | null }>()
    ).results;
    const cards = await Promise.all(
        rows.slice(0, size).map(async (r) => {
            const content = await readDraft(c.env, r, now);
            const editable = r.status === "draft" && !!content;
            const available =
                editable || r.status === "published" || r.status === "reserved";
            const permitted =
                editable &&
                draftAllowed(p, r.locale, r.kind) &&
                (!c.env.PRODUCTION || settings.live_enabled === 1) &&
                ready(c.env, settings) &&
                settings.generate &&
                settings.languages.includes(r.locale);
            const title =
                    content?.title ||
                    (r.status === "published" || editable ? r.title : null),
                body =
                    content?.body ?? (r.status === "published" ? r.body : null);
            const form = (
                action: "batch" | "skip" | "withdraw" | "publish",
            ) => (
                <form
                    method="post"
                    class="moderation-decision-form"
                    action={home(l) + "/drafts"}
                >
                    <Hidden
                        data={{
                            _token: csrf,
                            language: s.language,
                            ...(action === "batch"
                                ? { batch: r.batch }
                                : { id: r.id }),
                        }}
                    />
                    {editable &&
                        (action === "skip" || action === "publish") &&
                        select(
                            "assessment",
                            l.aiBudget.editor,
                            {
                                "": l.aiBudget.unrated,
                                ...Object.fromEntries(
                                    assessments
                                        .filter(
                                            (k) =>
                                                (action === "publish") ===
                                                (k === "natural"),
                                        )
                                        .map((k) => [k, l.aiBudget[k]]),
                                ),
                            },
                            "",
                        )}
                    {action !== "skip" && (
                        <label>
                            <input
                                type="checkbox"
                                name="confirm"
                                value="1"
                                required
                            />
                            {t.confirm}
                        </label>
                    )}
                    <button
                        class="button button-secondary"
                        name="action"
                        value={action}
                    >
                        {action === "publish"
                            ? l.moderation.approve
                            : t[action]}
                    </button>
                </form>
            );
            return (
                <article class="moderation-card">
                    <p>
                        {r.day} · {t[r.kind]} ·{" "}
                        {l.categories[r.category]?.label} · {r.batch}
                    </p>
                    {title && <h2>{title}</h2>}
                    {body && <p>{body}</p>}
                    {available && (
                        <div class="moderation-actions">
                            {!!permitted && form("publish")}
                            {form(
                                r.status === "published" ? "withdraw" : "skip",
                            )}
                            {form("batch")}
                        </div>
                    )}
                </article>
            );
        }),
    );
    return render(
        p,
        s,
        <>
            {cards.length === 0 && <p>{l.moderation.workspace_empty}</p>}
            {cards}
            {pager(l, s, rows.length > size)}
        </>,
    );
}
staffAutomation.get(route, async (c) => {
    const p = await props(c),
        s = p && choose(p);
    if (!p || !s) return c.notFound();
    switch (s.section) {
        case "plan":
            return planPage(p, s);
        case "settings":
            return settingsPage(p, s);
        case "drafts":
            return draftPage(p, s);
        case "review":
            return reviewPage(p, s);
    }
});
const conflict = (p: Props) => p.c.text(p.l.write.validation_refresh, 409);
const invalid = (p: Props) => p.c.text(p.l.automation.controls_error, 422);
const bindAuth = (staff: Staff) => [staff.session, time(), staff.id];
const admin = (fresh: boolean) =>
    "EXISTS(" + (fresh ? freshAdminSql : activeAdminSql) + " AND u.id=?)";
staffAutomation.post(route + "/rule", async (c) => {
    const p = await props(c, true);
    if (!p) return c.notFound();
    if (!p.staff.fresh) return staffChallenge(c, home(p.l));
    const { staff, l, settings, now } = p,
        f = await fields(c),
        s = choose(p, f);
    const version = num(input(f, "version")),
        scope = input(f, "scope"),
        action = input(f, "action"),
        inherit = f.has("inherit");
    const minimum = num(input(f, "minimum")),
        maximum = num(input(f, "maximum")),
        ceiling = num(input(f, "ceiling"));
    if (
        !s ||
        version < 1 ||
        !["global", "language", "pair"].includes(scope) ||
        !["preview", "apply"].includes(action) ||
        minimum < 0 ||
        ceiling < 0 ||
        (ceiling > 0 && !draftAllowed(p, s.language, s.kind)) ||
        Math.max(minimum, ceiling) > maximum ||
        maximum > config.production.max_target ||
        (inherit && (scope === "global" || input(f, "inherit") !== "1"))
    )
        return invalid(p);
    if (version !== settings.version) return conflict(p);
    const { language, kind, topic } = s;
    const proposed = {
        kind,
        locale: scope === "global" ? "*" : language,
        category: scope === "pair" ? topic : "*",
        minimum,
        maximum,
        ceiling,
    };
    const impact = previewRule(await getRules(c.env), proposed, inherit);
    if (!impact) return conflict(p);
    const data = {
        version,
        scope,
        language,
        topic,
        kind,
        minimum,
        maximum,
        ceiling,
        ...(inherit ? { inherit: 1 } : {}),
    };
    const signature = await recoveryHash(
        c,
        "automation-rule|" +
            JSON.stringify([
                data,
                impact,
                staff.id,
                staff.session,
                p.csrf,
                dates(now).day,
            ]),
    );
    if (action === "preview")
        return planPage(p, s, { fields: data, impact, signature });
    const supplied = input(f, "signature");
    if (
        !/^[a-f0-9]{64}$/.test(supplied) ||
        !crypto.subtle.timingSafeEqual(
            new TextEncoder().encode(signature),
            new TextEncoder().encode(supplied),
        )
    )
        return conflict(p);
    const db = c.env.DB,
        key = [kind, proposed.locale, proposed.category];
    const gate =
        "EXISTS(SELECT 1 FROM automation_controls WHERE version=?) AND " +
        admin(true);
    const change = inherit
        ? db
              .prepare(
                  "DELETE FROM ai_production_rules WHERE kind=? AND locale=? AND category=? AND " +
                      gate +
                      " RETURNING kind",
              )
              .bind(...key, version, ...bindAuth(staff))
        : db
              .prepare(
                  "INSERT INTO ai_production_rules(kind,locale,category,minimum,maximum,ceiling) SELECT ?,?,?,?,?,? WHERE " +
                      gate +
                      " ON CONFLICT(kind,locale,category) DO UPDATE SET minimum=excluded.minimum,maximum=excluded.maximum,ceiling=excluded.ceiling RETURNING kind",
              )
              .bind(
                  ...key,
                  minimum,
                  maximum,
                  ceiling,
                  version,
                  ...bindAuth(staff),
              );
    const [done] = await db.batch([
        change,
        db.prepare(
            "UPDATE automation_controls SET version=version+1 WHERE id=1 AND changes()=1",
        ),
        audit(
            c,
            staff.id,
            "production_rule",
            [
                scope,
                kind,
                scope === "global" ? "all" : language,
                scope === "pair" ? topic : "all",
            ].join(":"),
        ),
    ]);
    if (!done?.results.length) return conflict(p);
    await synchronize(c.env, now);
    return c.redirect(link(l, { language, kind, topic }), 303);
});
staffAutomation.post(route + "/settings", async (c) => {
    const p = await props(c, true);
    if (!p) return c.notFound();
    const { staff, l, settings } = p,
        f = await fields(c);
    const version = num(input(f, "version")),
        action = input(f, "action"),
        stop = action === "stop";
    if (version < 1 || (!stop && action !== "save")) return invalid(p);
    if (!stop && !staff.fresh) return staffChallenge(c, home(l));
    const args: (string | number | null)[] = [];
    let changes = "generate=0,publish=0,review=0,approve=0";
    if (!stop) {
        if (version !== settings.version) return conflict(p);
        const language = unique(
                f,
                "languages",
                languages.map((o) => o.code),
            ),
            list = unique(f, "purposes", purposes);
        const pilot = unique(
            f,
            "pilot",
            (language ?? []).flatMap((o) => kinds.map((k) => o + "|" + k)),
        );
        const selected = (k: "story_model" | "model_profile") =>
            f.has(k) ? input(f, k) || null : settings[k];
        const model = selected("model_profile"),
            story = selected("story_model");
        const rotation = f.getAll("story_rotation"),
            value = rotation.length
                ? rotation.at(-1)
                : String(settings.story_rotation);
        const generation = num(input(f, "generation_budget")),
            review = num(input(f, "review_budget")),
            monthly = f.has("monthly_budget")
                ? num(input(f, "monthly_budget"))
                : settings.monthly_budget;
        const enabled = (purpose: (typeof purposes)[number]) =>
            !!list?.includes(purpose);
        const ai = c.env.SERVICES?.ai;
        if (
            !language ||
            !list ||
            !pilot ||
            (c.env.PRODUCTION &&
                (!ai ||
                    !!story ||
                    pilot.length > 0 ||
                    model !== ai.model ||
                    language.some((code) => !ai.languages.includes(code)) ||
                    list.some((action) => !allowed(p, action)) ||
                    generation + review > ai.dailyCents ||
                    (list.length > 0 && !monthly) ||
                    (enabled("generate") && !generation) ||
                    (enabled("review") && !review))) ||
            (list.length && !language.length) ||
            (enabled("approve") && !enabled("review")) ||
            (enabled("publish") && !enabled("generate")) ||
            ((enabled("approve") || enabled("publish")) && !pilot.length) ||
            generation < 0 ||
            review < 0 ||
            monthly < 0 ||
            Math.max(generation, review) > config.max_daily_cents ||
            monthly > monthLimit(c.env) ||
            (model && !Object.hasOwn(config.profiles, model)) ||
            (story && !Object.hasOwn(config.story_profiles, story)) ||
            ["story_model", "model_profile"].some(
                (k) => f.getAll(k).length > 1,
            ) ||
            !["0", "1"].includes(String(value)) ||
            (rotation.length > 1 && rotation.join(",") !== "0,1")
        )
            return settingsPage(
                p,
                {
                    section: "settings",
                    language: l.code,
                    topic: Object.keys(l.categories)[0]!,
                    kind: "confession",
                    state: "",
                    page: 1,
                },
                true,
            );
        changes =
            "generate=?,publish=?,review=?,approve=?,languages=?,pilot=?,story_model=?,model_profile=?,story_rotation=?,generation_budget=?,review_budget=?,monthly_budget=?";
        args.push(
            ...(["generate", "publish", "review", "approve"] as const).map(
                (k) => Number(enabled(k)),
            ),
            JSON.stringify(language),
            JSON.stringify(pilot),
            story,
            model,
            Number(value),
            generation,
            review,
            monthly,
        );
    }
    if (c.env.PRODUCTION)
        changes += stop ? ",live_enabled=0" : ",live_enabled=1";
    const [result] = await c.env.DB.batch([
        c.env.DB.prepare(
            "UPDATE automation_controls SET version=version+1," +
                changes +
                " WHERE id=1 AND " +
                (stop ? "" : "version=? AND ") +
                admin(!stop) +
                " RETURNING version",
        ).bind(...args, ...(stop ? [] : [version]), ...bindAuth(staff)),
        audit(
            c,
            staff.id,
            stop ? "automation_stop" : "automation_change",
            "automation",
        ),
    ]);
    return result?.results.length
        ? c.redirect(link(l, { section: "settings" }), 303)
        : conflict(p);
});
staffAutomation.post(route + "/drafts", async (c) => {
    const p = await props(c, true);
    if (!p) return c.notFound();
    const f = await fields(c),
        action = input(f, "action"),
        id = num(input(f, "id")),
        batch = input(f, "batch"),
        language = input(f, "language");
    const assessment = input(f, "assessment") || null;
    if (
        !p.staff.locales.includes(language) ||
        !["publish", "skip", "withdraw", "batch"].includes(action) ||
        (action === "batch" ? !safeId(batch) : id < 1) ||
        (action !== "skip" && !checked(f, "confirm")) ||
        f.getAll("assessment").length > 1 ||
        (assessment &&
            (!assessments.some((v) => v === assessment) ||
                !["publish", "skip"].includes(action) ||
                (action === "publish") !== (assessment === "natural")))
    )
        return invalid(p);
    let ok = false;
    if (action === "publish") {
        const task = await c.env.DB.prepare(
            "SELECT * FROM ai_production_tasks WHERE id=? AND locale=?",
        )
            .bind(id, language)
            .first<Task>();
        if (!task) return c.notFound();
        if (
            !draftAllowed(p, task.locale, task.kind) ||
            (c.env.PRODUCTION && p.settings.live_enabled !== 1)
        )
            return invalid(p);
        ok = await publish(c.env, p.now, task, p.staff, assessment);
    } else
        ok = await cancel(
            c.env,
            p.now,
            p.staff,
            language,
            action as "skip" | "withdraw" | "batch",
            id,
            batch,
            assessment,
        );
    return ok
        ? c.redirect(
              link(p.l, {
                  section: "drafts",
                  language,
                  state: ["withdraw", "batch"].includes(action)
                      ? "published"
                      : "draft",
              }),
              303,
          )
        : conflict(p);
});
staffAutomation.post(route + "/samples/:id", async (c) => {
    const p = await props(c);
    if (!p) return c.notFound();
    const f = await fields(c),
        language = input(f, "language"),
        kind = input(f, "kind"),
        id = num(c.req.param("id") ?? "");
    if (
        id < 1 ||
        !p.staff.locales.includes(language) ||
        !kinds.some((v) => v === kind)
    )
        return c.notFound();
    const [result] = await c.env.DB.batch([
        c.env.DB.prepare(
            "UPDATE ai_reviews SET sample=0,human_decision='approve' WHERE id=? AND kind=? AND locale=? AND id IN (SELECT id FROM ai_cases WHERE bucket='sample') AND EXISTS(" +
                activeStaffSql +
                " AND u.id=? AND EXISTS(SELECT 1 FROM staff_grants g WHERE g.user_id=u.id AND g.active=1 AND g.revoked_at IS NULL AND ((g.role='admin' AND g.locale='*') OR(g.role='moderator' AND g.locale=?)))) RETURNING id",
        ).bind(id, kind, language, ...bindAuth(p.staff), language),
        audit(c, p.staff.id, "sample_ok", "review:" + id),
    ]);
    return result?.results.length
        ? c.redirect(
              link(p.l, { section: "review", state: "sample", language, kind }),
              303,
          )
        : c.notFound();
});
