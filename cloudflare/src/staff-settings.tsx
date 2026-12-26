import { publicAnalytics } from "./public-analytics";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import catalog from "../.generated/catalog.json";
import { lang, type Language } from "./data";
import type { ReaderApp, ReaderContext as C } from "./grants";
import { csrfToken } from "./session";
import {
    activeAdminSql,
    currentStaff,
    freshAdminSql,
    type Staff,
} from "./staff-auth";
import { StaffPage } from "./staff-shell";
import { audit } from "./staff-effects";
import {
    adSettingsBlock,
    analyticsBlock,
    clientId,
    gaId,
    slotId,
    defaults,
    publisher,
    surfaces,
    type Identifier,
    type Settings,
    type Toggle,
} from "./ads-check";

export const staffSettings = new Hono<ReaderApp>();
const path = "/:locale/moderation/settings";
const flash = "__Host-lavbe-settings-notice";
const options = {
    secure: true,
    httpOnly: true,
    path: "/",
    sameSite: "Strict",
} as const;
const unix = () => Math.floor(Date.now() / 1000);
const toggles: Toggle[] = ["ga4_enabled", "ads_enabled", "ads_txt_enabled"];
const identifiers: Identifier[] = ["ga4_measurement_id", "adsense_client_id"];
for (const surface of surfaces) {
    toggles.push(`${surface}_slot_enabled`);
    identifiers.push(`${surface}_slot_id`, `mobile_${surface}_slot_id`);
}
const keys = [...toggles, ...identifiers];
const names = new Set<string>(["_token", "expected_lock_version", ...keys]);
const pattern = (k: Identifier) =>
    k === "ga4_measurement_id"
        ? gaId
        : k === "adsense_client_id"
          ? clientId
          : slotId;

async function validated(c: C) {
    const fields: Record<string, string> = Object.create(null),
        errors = new Set<string>();
    try {
        for (const [k, v] of await c.req.formData()) {
            if (
                !names.has(k) ||
                Object.hasOwn(fields, k) ||
                typeof v !== "string" ||
                v.length > 64
            ) {
                errors.add("form");
                continue;
            }
            fields[k] = v.trim();
        }
    } catch {
        errors.add("form");
    }
    const input = { ...defaults };
    const lock = fields.expected_lock_version ?? "";
    if (!/^(?:0|[1-9]\d*)$/.test(lock) || !Number.isSafeInteger(Number(lock)))
        errors.add("expected_lock_version");
    else input.lock_version = Number(lock);
    for (const k of toggles) {
        if (fields[k] === undefined) continue;
        if (!["1", "on", "yes", "true"].includes(fields[k])) errors.add(k);
        else input[k] = 1;
    }
    const feed = input.home_slot_enabled || input.topic_slot_enabled;
    const story = input.story_slot_enabled || (input.ads_enabled && !feed);
    const required: Partial<Record<Identifier, unknown>> = {
        ga4_measurement_id: input.ga4_enabled,
        adsense_client_id: input.ads_txt_enabled || feed || story,
        story_slot_id: story,
        home_slot_id: input.home_slot_enabled,
        topic_slot_id: input.topic_slot_enabled,
    };
    for (const k of identifiers) {
        const raw = fields[k];
        if (raw ? !pattern(k).test(raw) : !!required[k]) errors.add(k);
        else input[k] = raw || null;
    }
    return { input, errors };
}

async function guarded(c: C, staff: Staff) {
    const row = await c.env.DB.prepare(
        "SELECT t.* FROM (" +
            activeAdminSql +
            ") AS actor LEFT JOIN staff_settings t ON t.id=1 WHERE actor.id=?",
    )
        .bind(staff.session, unix(), staff.id)
        .first<Settings>();
    if (!row) return;
    return row.lock_version === null ? defaults : row;
}
function render(
    c: C,
    l: Language,
    staff: Staff,
    current: Settings,
    input?: Settings,
    errors = new Set<string>(),
) {
    const csrf = csrfToken(c),
        t = l.moderation,
        m = l.monetization,
        p = l.placements,
        g = l.growth;
    const failed = errors.size > 0,
        conflict = !!input && !failed;
    const fields = failed && input && !errors.has("form") ? input : current;
    const lock = errors.has("expected_lock_version")
        ? current.lock_version
        : fields.lock_version;
    const labels: Record<Toggle | Identifier, string> = {
        ga4_enabled: t.settings_ga4_enabled,
        ga4_measurement_id: t.settings_ga4_id,
        ads_enabled: t.settings_ads_enabled,
        ads_txt_enabled: m.publisher,
        adsense_client_id: t.settings_ads_client,
        story_slot_enabled: t.settings_slot_enabled,
        story_slot_id: t.settings_story_slot,
        mobile_story_slot_id: m.mobile,
        home_slot_enabled: p.home,
        home_slot_id: p.home + " · " + p.slot,
        mobile_home_slot_id: p.home + " · " + m.mobile,
        topic_slot_enabled: p.topic,
        topic_slot_id: p.topic + " · " + p.slot,
        mobile_topic_slot_id: p.topic + " · " + m.mobile,
    };
    const difference = input
        ? keys.filter((k) => current[k] !== input[k]).map((k) => labels[k])
        : [];
    const saved = getCookie(c, flash) === "saved";
    if (saved) deleteCookie(c, flash, options);
    const reason = analyticsBlock(c, current);
    const pill = (block: string | null) => (
        <span
            class={
                "moderation-pill" + (block ? " moderation-pill--inactive" : "")
            }
        >
            {block ?? t.workspace_enabled}
        </span>
    );
    const toggle = (name: Toggle, label = labels[name]) => (
        <label class="age-confirmation">
            <input
                type="checkbox"
                name={name}
                checked={fields[name] === 1}
                value="1"
                aria-invalid={errors.has(name) ? "true" : undefined}
            />
            <span>{label}</span>
        </label>
    );
    const entry = (name: Identifier, label = labels[name]) => {
        const invalid = errors.has(name);
        return (
            <div class="form-field">
                <label for={name}>{label}</label>
                <input
                    id={name}
                    name={name}
                    value={fields[name] ?? ""}
                    autocomplete="off"
                    dir="ltr"
                    inputmode={pattern(name) === slotId ? "numeric" : undefined}
                    pattern={pattern(name).source.slice(1, -1)}
                    aria-invalid={invalid ? "true" : undefined}
                    aria-describedby={
                        invalid ? name + "-description" : undefined
                    }
                />
                {invalid && (
                    <p
                        role="alert"
                        id={name + "-description"}
                        class="field-error"
                    >
                        {g.invalid}
                    </p>
                )}
            </div>
        );
    };
    const url = "/" + l.segment + "/moderation";
    const live = publicAnalytics(c);
    const fileVisible =
        publisher(current) &&
        (live || (c.env.TEST_TAGS && c.env.INDEX_HEADER_MODE === "compare"));
    return c.html(
        <StaffPage l={l} staff={staff} title={t.settings_title} csrf={csrf}>
            {conflict && (
                <p class="status status-error" role="alert">
                    {g.conflict} {difference.join(" · ")}
                </p>
            )}
            {failed && (
                <p class="status status-error" role="alert">
                    {errors.has("expected_lock_version")
                        ? g.conflict
                        : g.invalid}
                </p>
            )}
            {saved && !input && (
                <p class="status status-success" role="status">
                    {t.settings_saved}
                </p>
            )}
            {!live && (
                <p class="status status-info">
                    {t.workspace_integrations_pending}
                </p>
            )}
            <nav class="workspace-jump-links" aria-label={t.settings_title}>
                <a href="#ga4-heading">{t.settings_ga4}</a>
                <a href="#publisher-heading">ads.txt</a>
                {surfaces.map((surface) => (
                    <a href={"#ads-" + surface}>
                        {surface === "story" ? t.settings_ads : p[surface]}
                    </a>
                ))}
                <button
                    form="staff-settings"
                    type="submit"
                    class="button button-primary"
                >
                    {t.settings_save}
                </button>
            </nav>
            <form
                method="post"
                action={url + "/settings"}
                id="staff-settings"
                class="workspace-settings-form"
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
                    value={lock}
                />
                <div class="moderation-content-column">
                    <section
                        class="moderation-panel"
                        aria-labelledby="ga4-heading"
                    >
                        <header class="moderation-panel-heading">
                            <h2 id="ga4-heading" tabindex={-1}>
                                {t.settings_ga4}
                            </h2>
                            {pill(
                                reason === "workspace_disabled"
                                    ? t.workspace_disabled
                                    : reason
                                      ? g[reason]
                                      : null,
                            )}
                        </header>
                        <p class="field-description">{m.ga}</p>
                        {entry("ga4_measurement_id")}
                        {toggle("ga4_enabled")}
                    </section>
                    <section
                        class="moderation-panel"
                        aria-labelledby="publisher-heading"
                    >
                        <header class="moderation-panel-heading">
                            <h2 id="publisher-heading" tabindex={-1}>
                                ads.txt
                            </h2>
                            {fileVisible ? (
                                <a
                                    href="/ads.txt"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                >
                                    /ads.txt
                                </a>
                            ) : (
                                pill(t.workspace_disabled)
                            )}
                        </header>
                        {toggle("ads_txt_enabled")}
                        {fileVisible && (
                            <code dir="ltr" class="field-description">
                                {publisher(current)}
                            </code>
                        )}
                    </section>
                </div>
                {surfaces.map((surface) => {
                    const reason = adSettingsBlock(c, current, surface),
                        story = surface === "story";
                    return (
                        <section
                            class="moderation-panel"
                            aria-labelledby={"ads-" + surface}
                        >
                            <header class="moderation-panel-heading">
                                <h2 id={"ads-" + surface} tabindex={-1}>
                                    {story ? t.settings_ads : p[surface]}
                                </h2>
                                {pill(reason ? g[reason] : null)}
                            </header>
                            <p class="field-description">
                                {story
                                    ? m.placement
                                    : p.position.replace(
                                          ":count",
                                          String(catalog.staff.feedAfter),
                                      )}
                            </p>
                            {story && entry("adsense_client_id")}
                            {entry(
                                `${surface}_slot_id`,
                                story ? t.settings_story_slot : p.slot,
                            )}
                            {entry(`mobile_${surface}_slot_id`, m.mobile)}
                            {story && toggle("ads_enabled")}
                            {toggle(
                                `${surface}_slot_enabled`,
                                story ? t.settings_slot_enabled : p.activate,
                            )}
                            {story && (
                                <p class="field-description">
                                    {t.settings_ads_gate}
                                </p>
                            )}
                        </section>
                    );
                })}
                <div class="moderation-actions workspace-settings-save">
                    <button type="submit" class="button button-primary">
                        {t.settings_save}
                    </button>
                </div>
            </form>
        </StaffPage>,
        conflict ? 409 : failed ? 422 : 200,
    );
}
staffSettings.get(path, async (c) => {
    const l = lang(c.req.param("locale")),
        staff = await currentStaff(c);
    if (!l || !staff?.admin) return c.notFound();
    const current = await guarded(c, staff);
    return current ? render(c, l, staff, current) : c.notFound();
});
staffSettings.post(path, async (c) => {
    const l = lang(c.req.param("locale")),
        staff = await currentStaff(c);
    if (!l || !staff?.admin || !staff.fresh) return c.notFound();
    const { input, errors } = await validated(c);
    if (!errors.size) {
        // A missing singleton is the initial disabled configuration (v1). Both first
        // insert and later updates re-check role, MFA age and expected version in SQL.
        const change = c.env.DB.prepare(
            "INSERT INTO staff_settings (id,lock_version,updated_by," +
                keys.join(",") +
                ") SELECT 1,?+1,?," +
                keys.map(() => "?").join(",") +
                " WHERE ? IN (" +
                freshAdminSql +
                ") AND COALESCE((SELECT lock_version FROM staff_settings WHERE id=1),1)=? " +
                "ON CONFLICT(id) DO UPDATE SET updated_at=unixepoch(),updated_by=excluded.updated_by,lock_version=excluded.lock_version," +
                keys.map((k) => k + "=excluded." + k).join(",") +
                " WHERE staff_settings.lock_version=? RETURNING id",
        ).bind(
            input.lock_version,
            staff.id,
            ...keys.map((k) => input[k]),
            staff.id,
            staff.session,
            unix(),
            input.lock_version,
            input.lock_version,
        );
        const [result] = await c.env.DB.batch([
            change,
            audit(c, staff.id, "update_settings", "integrations"),
        ]);
        if (result!.results.length) {
            setCookie(c, flash, "saved", { ...options, maxAge: 60 });
            return c.redirect("/" + l.segment + "/moderation/settings", 303);
        }
    }
    const current = await guarded(c, staff);
    return current ? render(c, l, staff, current, input, errors) : c.notFound();
});
