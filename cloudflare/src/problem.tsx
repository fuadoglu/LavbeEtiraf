import type { MiddlewareHandler } from "hono";
import assets from "../.generated/assets.json";
import catalog from "../.generated/catalog.json";
import { lang, languages, type Bindings } from "./data";
import { Icon } from "./feed";

// Leave negotiated JSON/XML, file responses, explicit validation forms, and
// machine-only probes intact. Never echo input, request URLs or exceptions.
export const browserProblem: MiddlewareHandler<{
    Bindings: Bindings;
    Variables: { now: string };
}> = async (c, next) => {
    await next();
    const status = c.res.status;
    if (
        status < 400 ||
        c.req.method === "HEAD" ||
        !c.req.header("Accept")?.includes("text/html") ||
        (c.res.body &&
            !c.res.headers.get("Content-Type")?.startsWith("text/plain"))
    )
        return;
    const [, segment, resource] = c.req.path.split("/");
    const language = lang(segment ?? "");
    if (!language && status !== 404) return;
    const l =
        language ??
        languages.find((x) => x.code === catalog.fallback) ??
        languages[0]!;
    const staff = resource === "moderation";
    const title =
        status >= 500
            ? l.ui.service_unavailable
            : status === 404
              ? l.ui.missing
              : status === 410
                ? l.gone
                : status === 419
                  ? l.ui.session_expired
                  : status === 429
                    ? l.guest.write_too_many
                    : status === 403
                      ? l.ui.forbidden
                      : l.failure;
    const palette = staff ? catalog.staffTheme : catalog.theme;
    const home = "/" + l.segment;
    const page = (
        <html lang={l.code} dir={l.dir} data-theme="day">
            <head>
                <meta charset="utf-8" />
                <meta
                    name="viewport"
                    content="width=device-width, initial-scale=1"
                />
                <meta name="robots" content="noindex,nofollow,noarchive" />
                <meta name="color-scheme" content="light dark" />
                <meta
                    name="theme-color"
                    content={palette.day.page}
                    data-day={palette.day.page}
                    data-night={palette.night.page}
                />
                <title>{title + " · " + catalog.site}</title>
                <link rel="icon" href="/icons/lavbe-feather.svg" />
                <script src={assets.bootstrap}></script>
                {(staff ? assets.staffCss : assets.css).map((url) => (
                    <link rel="stylesheet" href={url} />
                ))}
            </head>
            <body class={staff ? "moderation-body" : undefined}>
                <main class="page-content" id="main">
                    <section
                        class="not-found"
                        aria-labelledby="not-found-title"
                    >
                        <p class="not-found-code" aria-hidden="true">
                            {status}
                        </p>
                        <h1 id="not-found-title">{title}</h1>
                        {status === 404 && (
                            <p class="muted">{l.ui.missing_body}</p>
                        )}
                        {staff && (
                            <a
                                class="button button-primary"
                                href={home + "/moderation"}
                            >
                                {l.moderation.queue_title}
                            </a>
                        )}
                        <a class="button" href={home}>
                            <Icon name="arrow-left" />
                            {l.ui.back}
                        </a>
                    </section>
                </main>
            </body>
        </html>
    );
    const headers = new Headers(c.res.headers);
    headers.delete("Content-Length");
    headers.set("Content-Type", "text/html; charset=utf-8");
    headers.set("Cache-Control", "private, no-store");
    headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    c.res = new Response("<!doctype html>" + page.toString(), {
        status,
        headers,
    });
};
