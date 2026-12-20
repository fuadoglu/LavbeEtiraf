import { staffAutomation } from "./staff-automation";
import { staffSettings } from "./staff-settings";
import { staffGrowth } from "./staff-growth";
import { staffWrite } from "./staff-write";
import { staffBulk, rememberPreview } from "./staff-bulk";
import { staffCases } from "./staff-cases";
import { staffParticipation } from "./staff-participation";
import { staffQueue } from "./staff-queue";
import { staffStories } from "./staff-stories";
import { Hono } from "hono";
import type { ReaderApp } from "./grants";
import { lang } from "./data";
import { staffAuth, currentStaff, staffChallenge } from "./staff-auth";
import { staffGrants } from "./staff-grants";
import { staffProfile } from "./staff-profile";
import { StaffPage } from "./staff-shell";
import { csrfToken } from "./session";
import catalog from "../.generated/catalog.json";

export const staffRoutes = new Hono<ReaderApp>();
const base = "/:locale/moderation";
staffRoutes.use(base + "/*", async (c, next) => {
    const l = lang(c.req.param("locale") ?? "");
    if (!l) return c.notFound();
    const home = "/" + l.segment + "/moderation",
        suffix = c.req.path.slice(home.length);
    if (
        ![
            "/login",
            "/setup",
            "/logout",
            "/mfa/enroll",
            "/mfa/confirm",
            "/mfa/challenge",
            "/mfa/verify",
        ].includes(suffix)
    ) {
        const actor = await currentStaff(c);
        if (
            !actor &&
            suffix === "/bulk-write/publish" &&
            c.req.method === "POST"
        ) {
            await rememberPreview(c);
            return staffChallenge(c, home + "/bulk-write");
        }
        if (!actor) return staffChallenge(c);
        if (suffix.startsWith("/calendar") && !actor.admin) return c.notFound();
        const admin = /^\/(profile|grants|audit|settings|growth)(\/|$)/.exec(
            suffix,
        );
        if (admin && !actor.admin) return c.notFound();
        if (
            !actor.fresh &&
            c.req.method === "POST" &&
            /^\/confessions\/[1-9]\d*\/decision$/.test(suffix)
        ) {
            const fields = await c.req.parseBody({ all: true });
            if (fields.decision === "terminal_delete")
                return staffChallenge(c, home + suffix.slice(0, -9));
        }
        if (
            admin &&
            (c.req.method === "POST" || admin[1] === "growth") &&
            !actor.fresh &&
            suffix !== "/grants/search"
        )
            return staffChallenge(c, home + "/" + admin[1]);
    }
    await next();
});
staffRoutes.route("/", staffAuth);
staffRoutes.route("/", staffGrants);
staffRoutes.route("/", staffProfile);
staffRoutes.route("/", staffWrite);
staffRoutes.route("/", staffBulk);
staffRoutes.route("/", staffSettings);
staffRoutes.route("/", staffAutomation);
staffRoutes.route("/", staffGrowth);
staffRoutes.route("/", staffQueue);
staffRoutes.route("/", staffStories);
staffRoutes.route("/", staffCases);
staffRoutes.route("/", staffParticipation);

const calendarDay = (value: string) => {
    if (!/^\d{4}-\d\d-\d\d$/.test(value)) return false;
    const date = new Date(value + "T00:00:00Z");
    return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
};
staffRoutes.get(base + "/audit", async (c) => {
    const l = lang(c.req.param("locale") ?? "");
    if (!l) return c.notFound();
    const actor = await currentStaff(c);
    if (!actor?.admin) return c.notFound();
    const t = l.moderation;
    const labels: Record<string, string> = {
        mfa_enrolled: t.setup_title,
        mfa_recovered: t.recovery_title,
        mfa_verified: t.challenge_title,
        calendar_scheduled: l.calendar.scheduled,
        calendar_cancelled: l.calendar.cancelled,
        calendar_blocked: l.calendar.blocked,
        calendar_published: l.calendar.published,
        bulk_publish: t.bulk_title,
        production_rule: l.automation.rules,
        sample_ok: l.automation.sample_ok,
        ai_approve: l.automation.approved,
        ai_publish: l.automation.published,
        ai_skip: l.automation.skipped,
        ai_withdraw: l.automation.withdrawn,
        automation_change: l.automation.controls_saved,
        automation_stop: l.automation.stop,
        update_settings: t.settings_title,
        import_metrics: l.growth.title,
        import_evidence: l.evidence.title,
        grant: t.grant_title,
        revoke: t.grant_revoke,
        change_profile_name: t.profile_name,
        change_profile_email: t.profile_email,
        change_profile_password: t.profile_password,
        assignment_claim: t.assignment_claim,
        assignment_release: t.assignment_release,
        approve: t.approve,
        hide: t.hide,
        restore: t.restore,
        request_changes: t.request_changes,
        reject: t.reject,
        terminal_delete: t.terminal_delete,
        set_subtopic: l.topic_tools.label,
        ads_eligible: t.ads_mark_eligible,
        ads_ineligible: t.ads_mark_ineligible,
        staff_invitation_accepted: t.grant_user,
        staff_password_reset: t.profile_password,
        dismiss_report: t.dismiss_report,
        close_report: t.state_closed,
        hide_report: t.hide_reported_content,
        uphold_appeal: t.uphold_appeal,
        close_appeal: t.state_closed,
        restore_appeal: t.restore_appealed_content,
    };
    const types: Record<string, string> = {
        moderator_grant: t.grant_title,
        calendar: l.calendar.title,
        staff_bulk_import: t.bulk_title,
        automation: l.automation.title,
        settings: t.settings_title,
        growth: l.growth.title,
        staff_profile: t.profile_title,
        confession: t.queue_title,
        report_group: t.reports_queue,
        appeal: t.appeals_queue,
        comment: l.panel.comment,
        response: l.panel.response,
        continuation: l.panel.continuation,
    };
    for (const kind of ["comment", "response", "continuation"]) {
        for (const operation of ["approve", "reject", "hide", "restore"])
            labels[operation + "_" + kind] =
                labels[operation] + " · " + types[kind];
    }
    const typeSql =
        "CASE WHEN action IN ('production_rule','sample_ok','ai_approve','ai_publish','ai_skip','ai_withdraw','automation_change','automation_stop') THEN 'automation' WHEN action='update_settings' THEN 'settings' WHEN action IN ('import_evidence','import_metrics') THEN 'growth' WHEN action LIKE 'calendar_%' THEN 'calendar' WHEN action='bulk_publish' THEN 'staff_bulk_import' WHEN action IN ('grant','revoke') THEN 'moderator_grant' WHEN action LIKE 'mfa_%' OR action LIKE 'change_profile_%' OR action LIKE 'staff_%' THEN 'staff_profile' WHEN target LIKE 'comment:%' THEN 'comment' WHEN target LIKE 'response:%' THEN 'response' WHEN target LIKE 'continuation:%' THEN 'continuation' WHEN target LIKE 'report_group:%' THEN 'report_group' WHEN target LIKE 'appeal:%' THEN 'appeal' ELSE 'confession' END";
    const params = new URL(c.req.url).searchParams;
    const selected = (key: string) => params.get(key) ?? "";
    const limit = catalog.staff.pageSize,
        page = Number(params.get("page") ?? 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 1000000)
        return c.notFound();
    const filters: string[] = [],
        args: (string | number)[] = [];
    for (const [key, value] of params) {
        if (params.getAll(key).length !== 1) return c.notFound();
        if (!value || key === "page") continue;
        switch (key) {
            case "type":
            case "decision":
                if (!Object.hasOwn(key === "type" ? types : labels, value))
                    return c.notFound();
                filters.push((key === "type" ? typeSql : "action") + "=?");
                args.push(value);
                break;
            case "actor":
            case "target":
                if (!/^[a-zA-Z0-9_.:-]{1,80}$/.test(value)) return c.notFound();
                filters.push(key + "=?");
                args.push(value);
                break;
            case "from":
            case "until":
                if (!calendarDay(value)) return c.notFound();
                filters.push(
                    key === "from"
                        ? "created_at>=unixepoch(?)"
                        : "created_at<unixepoch(?,'+1 day')",
                );
                args.push(value);
                break;
            default:
                return c.notFound();
        }
    }
    if (
        selected("from") &&
        selected("until") &&
        selected("from") > selected("until")
    )
        return c.notFound();
    const query =
        "SELECT action, actor, target, " +
        typeSql +
        " AS type, datetime(created_at,'unixepoch') AS stamp FROM staff_audit" +
        (filters.length ? " WHERE " + filters.join(" AND ") : "") +
        " ORDER BY id DESC LIMIT ? OFFSET ?";
    const { results } = await c.env.DB.prepare(query)
        .bind(...args, limit + 1, (page - 1) * limit)
        .all<{
            action: string;
            actor: string;
            target: string;
            type: string;
            stamp: string;
        }>();
    const href = (n: number) => {
        const query = new URLSearchParams(params);
        query.set("page", String(n));
        return "?" + query;
    };
    const field = (
        name: string,
        label: string,
        choices?: Record<string, string>,
    ) => (
        <label class="form-field">
            <span>{label}</span>
            {choices ? (
                <select name={name}>
                    <option value="">—</option>
                    {Object.entries(choices).map(([key, value]) => (
                        <option value={key} selected={selected(name) === key}>
                            {value}
                        </option>
                    ))}
                </select>
            ) : (
                <input
                    name={name}
                    type={["from", "until"].includes(name) ? "date" : "text"}
                    maxlength={80}
                    value={selected(name)}
                />
            )}
        </label>
    );
    return c.html(
        <StaffPage
            l={l}
            staff={actor}
            title={t.audit_title}
            csrf={csrfToken(c)}
        >
            <form
                method="get"
                action={c.req.path}
                class="workspace-toolbar workspace-toolbar--wide"
            >
                {field("type", t.topic, types)}
                {field("decision", t.decision, labels)}
                {field("actor", t.audit_actor)}
                {field("target", l.staffflow.case)}
                {field("from", l.staffflow.from)}
                {field("until", l.staffflow.until)}
                <button class="button button-primary" type="submit">
                    {t.workspace_filter}
                </button>
            </form>
            {results.length ? (
                <ul class="moderation-list">
                    {results.slice(0, limit).map((row) => (
                        <li>
                            <article class="moderation-card moderation-audit-entry">
                                <small>{row.stamp} UTC</small>
                                <h2>
                                    {types[row.type]} ·{" "}
                                    {Object.hasOwn(labels, row.action)
                                        ? labels[row.action]
                                        : row.action}
                                </h2>
                                <p>
                                    {t.audit_actor} <bdi>#{row.actor}</bdi> ·{" "}
                                    {l.staffflow.case} <bdi>{row.target}</bdi>
                                </p>
                            </article>
                        </li>
                    ))}
                </ul>
            ) : (
                <p>{t.workspace_empty}</p>
            )}
            <nav aria-label={l.ui.pagination}>
                {page > 1 && (
                    <a href={href(page - 1)} rel="prev">
                        {page - 1}
                    </a>
                )}{" "}
                <span aria-current="page">{page}</span>{" "}
                {results.length > limit && (
                    <a href={href(page + 1)} rel="next">
                        {page + 1}
                    </a>
                )}
            </nav>
        </StaffPage>,
    );
});
