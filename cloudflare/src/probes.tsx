import {raw} from "hono/html";
import { Hono } from "hono";
import type { ReaderApp } from "./grants";
import { cardQuery, lang, visible } from "./data";
import { epoch } from "./staff-calendar";
import catalog from "../.generated/catalog.json";

export const operations = new Hono<ReaderApp>();
operations.use("*", async (c, next) => {
    if (
        !/^(?:\/ready|\/up|\/scheduler-health|\/admin|\/_ui\/admin-preview|\/storage(?:\/.*)?)$/.test(
            c.req.path,
        )
    )
        return next();
    c.header("Cache-Control", "private, no-store");
    c.header("X-Robots-Tag", "noindex, nofollow, noarchive");
    c.header(
        "Content-Security-Policy",
        "default-src 'none'; base-uri 'none'; style-src 'self'; img-src 'self'; frame-ancestors 'none'",
    );
    await next();
});
operations.get("/up", (c) => c.html("<!doctype html><title>OK</title>"));
operations.get("/admin", (c) => c.body(null, 404));
operations.on(["GET", "PUT"], "/storage/*", (c) => c.body(null, 403));
operations.get("/ready", async (c) => {
    try {
        // Compile the same visibility and card projections as the feed, without reading rows.
        const now = c.get("now");
        const cards = cardQuery("SELECT * FROM stories WHERE " + visible);
        await c.env.DB.prepare(
            `SELECT s.public_revision, s.published_at, s.visibility_version, s.origin,
                r.subtopic_key, q.attempts, k.tick, a.id, h.site_key,
                d.day, d.locale, d.home, d.topic, d.subtopic, d.story
             FROM (${cards}) s, write_revisions r, job_queue q, job_clock k,
                automation_controls a, growth_inspections h, delivery_daily d LIMIT 0`,
        )
            .bind(now, now, now)
            .all();
        const cancellation = await c.env.DB.prepare(
            "SELECT 1 FROM sqlite_master WHERE type='trigger' AND tbl_name='reader_comments' AND name='staff_cancel_hidden_responses'",
        ).first();
        if (!cancellation) return c.json({ status: "unavailable" }, 503);
        return c.json({ status: "ready" });
    } catch {
        return c.json({ status: "unavailable" }, 503);
    }
});
operations.get("/scheduler-health", async (c) => {
    try {
        const now = Math.floor(epoch(c.env.CLOCK!) / 1000);
        const ok = await c.env.DB.prepare(
            "SELECT 1 FROM job_clock WHERE singleton=1 AND tick BETWEEN ? AND ?",
        )
            .bind(now - catalog.operations.heartbeatMinutes * 60, now)
            .first();
        return c.body(null, ok ? 204 : 503);
    } catch {
        return c.body(null, 503);
    }
});
// A disabled demonstration surface exists only on synthetic loopback builds.
operations.get("/_ui/admin-preview", (c) => {
    if (c.env.LAB !== "synthetic" || c.env.INDEX_HEADER_MODE !== "compare")
        return c.notFound();
    const l = lang(catalog.fallback) ?? catalog.languages[0]!,
        t = l.moderation,
        u = l.demo;
    return c.html(
        <>{raw("<!doctype html>")}<html lang={l.code}>
            <head>
                <title>
                    {u.preview} · {catalog.site}
                </title>
                <meta name="robots" content="noindex,nofollow" />
            </head>
            <body>
                <main class="admin-preview moderation-main">
                    <h1>{t.queue_title}</h1>
                    <p>{u.preview_hint}</p>
                    <nav aria-label={t.queue_title}>
                        <a href="#confessions">{l.report.target_confession}</a>
                        <a href="#comments">{l.report.target_comment}</a>
                        <a href="#reports">{t.reports_queue}</a>
                    </nav>
                    <article id="confessions" class="moderation-panel">
                        <h2>{u.sample_title}</h2>
                        <p>{u.sample_text}</p>
                        <button disabled>{t.approve}</button>
                        <button disabled>{t.request_changes}</button>
                        <details>
                            <summary>{t.internal_note}</summary>
                            {u.preview_hint}
                        </details>
                    </article>
                    <article id="comments">
                        <h2>{t.pending_comments}</h2>
                        <p>{t.workspace_empty}</p>
                    </article>
                    <article id="reports">
                        <h2>{t.reports_queue}</h2>
                        <p>{t.workspace_empty}</p>
                    </article>
                    <label>
                        {u.preview}
                        <input type="search" disabled />
                    </label>
                </main>
            </body>
        </html></>,
    );
});
