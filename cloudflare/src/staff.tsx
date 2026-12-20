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
        if (!actor) return staffChallenge(c);
        const admin = /^\/(profile|grants|audit|settings|growth)(\/|$)/.exec(
            suffix,
        );
        if (admin && !actor.admin) return c.notFound();
        if (
            admin &&
            c.req.method === "POST" &&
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
for (const suffix of ["", "/audit"]) {
    staffRoutes.get(base + suffix, async (c) => {
        const l = lang(c.req.param("locale") ?? "");
        if (!l) return c.notFound();
        const actor = await currentStaff(c);
        if (!actor) return staffChallenge(c);
        if (suffix && !actor.admin) return c.notFound();
        const t = l.moderation,
            published = c.req.query("state") === "public";
        const page = Number(c.req.query("page") ?? 1);
        if (!Number.isSafeInteger(page) || page < 1 || page > 1000000)
            return c.notFound();
        const limit = catalog.staff.pageSize;
        const title = suffix
            ? t.audit_title
            : published
              ? t.published_title
              : t.queue_title;
        const locales = actor.admin
            ? catalog.languages.map((l) => l.code)
            : actor.locales;
        if (!locales.length) return c.notFound();
        const scope =
            "s.locale IN (" +
            locales.map(() => "?").join(",") +
            ") AND s.deleted_at IS NULL";
        const query = suffix
            ? "SELECT action AS title,datetime(created_at,'unixepoch') AS stamp,actor AS label FROM staff_audit ORDER BY id DESC"
            : published
              ? "SELECT s.title,s.published_at AS stamp,s.locale AS label FROM stories s WHERE " +
                scope +
                " AND s.status='public' AND s.approved=1 AND s.published_at<=? ORDER BY s.published_at DESC,s.id DESC"
              : "SELECT r.title,r.submitted_at AS stamp,s.locale AS label FROM write_revisions r JOIN stories s ON s.id=r.story WHERE " +
                scope +
                " AND r.status='pending' ORDER BY r.submitted_at,r.story,r.revision";
        const args = suffix
            ? []
            : published
              ? [...locales, c.get("now")]
              : locales;
        const labels: Record<string, string> = {
            mfa_enrolled: t.setup_title,
            mfa_recovered: t.recovery_title,
            mfa_verified: t.challenge_title,
            grant: t.grant_title,
            revoke: t.grant_revoke,
            change_profile_name: t.profile_name,
            change_profile_email: t.profile_email,
            change_profile_password: t.profile_password,
        };
        const { results } = await c.env.DB.prepare(query + " LIMIT ? OFFSET ?")
            .bind(...args, limit + 1, (page - 1) * limit)
            .all<{ title: string; stamp: string; label: string }>();
        const href = (n: number) =>
            "?" + (published && !suffix ? "state=public&" : "") + "page=" + n;
        return c.html(
            <StaffPage l={l} staff={actor} title={title} csrf={csrfToken(c)}>
                {results.length ? (
                    <ul class="moderation-list">
                        {results.slice(0, limit).map((row) => (
                            <li>
                                <small>
                                    <bdi>{row.label}</bdi> · {row.stamp}
                                </small>
                                <p>
                                    <bdi>
                                        {suffix &&
                                        Object.hasOwn(labels, row.title)
                                            ? labels[row.title]
                                            : row.title}
                                    </bdi>
                                </p>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p>{t.queue_empty}</p>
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
}
