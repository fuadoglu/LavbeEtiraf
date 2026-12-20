import app from "./index";
import catalog from "../.generated/catalog.json";
import { lang, type Bindings } from "./data";
import { digest } from "./session";
import { maintenance } from "./housekeeping";
import { publishCalendar, sqlTime } from "./staff-calendar";
import { cleanupReads } from "./consent";
import { authorizeWorkspace } from "./workspace-runtime";
import { isStatic, manifest } from "./pwa";

// This is a separate, private service. Never pass raw Wrangler bindings to
// the lab app or trust a client-supplied origin, date or comparison switch.
export type Workspace = {
    DB: D1Database;
    ASSETS: Fetcher;
    WORKSPACE_MODE: string;
    WORKSPACE_HOST: string;
    ACCESS_HASH: string;
    DATABASE_SEAL: string;
    APP_KEY: string;
    MFA_KEY: string;
    OPERATOR_EMAIL: string;
};
const cookie = "__Host-lavbe-workspace";
const noStore = {
    "X-Robots-Tag": "noindex, nofollow, noarchive, nosnippet",
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Permissions-Policy":
        "camera=(), microphone=(), geolocation=(), payment=()",
    "Strict-Transport-Security": "max-age=604800",
};
const fail = (status: number) =>
    new Response(null, { status, headers: noStore });
const validKey = (s: string) => /^base64:[a-zA-Z0-9+/]{43}=$/.test(s);
const configured = (env: Workspace) =>
    env.WORKSPACE_MODE === "private-v1" &&
    /^[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(env.WORKSPACE_HOST) &&
    /^[a-f0-9]{64}$/.test(env.ACCESS_HASH) &&
    /^[a-f0-9]{64}$/.test(env.DATABASE_SEAL) &&
    env.ACCESS_HASH !== env.DATABASE_SEAL &&
    validKey(env.APP_KEY) &&
    validKey(env.MFA_KEY) &&
    env.APP_KEY !== env.MFA_KEY &&
    !!env.DB &&
    !!env.ASSETS;
function runtime(env: Workspace, now: number): Bindings {
    return {
        DB: env.DB,
        ASSETS: env.ASSETS,
        LAB: "workspace",
        WORKSPACE: true,
        CLOCK: sqlTime(now),
        INDEX_HEADER_MODE: "private",
        OPERATOR_EMAIL: env.OPERATOR_EMAIL,
        TEST_KEY: env.APP_KEY,
        TEST_MFA_KEY: env.MFA_KEY,
    };
}
async function correctDatabase(env: Workspace) {
    return (
        (await env.DB.prepare(
            "SELECT 1 AS ok FROM workspace_identity WHERE host=? AND seal=? AND active=1",
        )
            .bind(env.WORKSPACE_HOST, env.DATABASE_SEAL)
            .first("ok")) === 1
    );
}
async function validCode(raw: string, expected: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(raw)) return false;
    const encoder = new TextEncoder();
    return crypto.subtle.timingSafeEqual(
        encoder.encode(await digest(raw)),
        encoder.encode(expected),
    );
}
const entry = `<!doctype html><html lang="az"><meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1"><title>Lavbe · Qapalı mühit</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100svh;background:#faf4e9;color:#482f40;display:grid;place-items:center;font:1rem/1.55 system-ui}main{width:min(88%,24rem);padding:2rem 0}h1{font:italic 3.5rem Georgia,serif;margin:0 0 1rem}h2{font:1.6rem Georgia,serif}p{margin:.7rem 0 1.5rem}button,input{font:inherit;color:inherit;padding:.7rem 1rem;border-radius:.75rem;width:100%;border:1px solid #805b62;background:#fffaf0;margin:.3rem 0}button{color:white;background:#643850;cursor:pointer}</style><main><h1>Lavbe</h1><h2>Qapalı sınaq mühiti</h2><p>Yazılar ayrıca bazada saxlanılır. Yalnız sınaq məlumatı daxil et.</p><form method="post" action="/enter"><label for="code">Mühitə giriş kodu</label><input id="code" name="code" required type="password" autocomplete="off" maxlength="43"><button>Daxil ol</button></form></main></html>`;
function locked(
    request: Request,
    invalid = false,
    admin = /^\/[a-z0-9-]+\/moderation(?:\/|$)/.test(
        new URL(request.url).pathname,
    ),
) {
    const content = invalid
        ? entry.replace("<form", '<p role="alert">Giriş kodunu yoxla.</p><form')
        : entry;
    const form = admin
        ? content.replace(
              "</form>",
              '<input type="hidden" name="admin" value="1"></form>',
          )
        : content;
    return new Response(request.method === "HEAD" ? null : form, {
        status: 403,
        headers: {
            ...noStore,
            "Content-Type": "text/html; charset=utf-8",
            "Content-Security-Policy":
                "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; style-src 'unsafe-inline'",
        },
    });
}
async function unlock(request: Request, env: Workspace) {
    const size = Number(request.headers.get("Content-Length"));
    if (
        !(size > 0 && size <= 128) ||
        request.headers.get("content-type")?.split(";")[0] !==
            "application/x-www-form-urlencoded"
    )
        return fail(400);
    const body = new URLSearchParams(await request.text());
    const code = body.get("code") ?? "";
    if (
        body.getAll("code").length !== 1 ||
        !(await validCode(code, env.ACCESS_HASH))
    )
        return locked(request, true, body.get("admin") === "1");
    return new Response(null, {
        status: 303,
        headers: {
            ...noStore,
            Location:
                body.get("admin") === "1" ? "/az/moderation/login" : "/az",
            "Set-Cookie":
                cookie +
                "=" +
                code +
                "; Path=/; Max-Age=604800; Secure; HttpOnly; SameSite=Lax",
        },
    });
}
async function handle(req: Request, env: Workspace, ctx: ExecutionContext) {
    const url = new URL(req.url);
    if (
        !configured(env) ||
        url.origin !== "https://" + env.WORKSPACE_HOST ||
        url.port
    )
        return fail(403);
    const read = req.method === "GET" || req.method === "HEAD";
    if (read && url.pathname === "/robots.txt")
        return new Response(
            req.method === "HEAD" ? null : "User-agent: *\nDisallow: /\n",
            { headers: { ...noStore, "Content-Type": "text/plain" } },
        );
    // WebKit can fetch the app manifest without cookies. Serve only public
    // branding from the bundled catalog and fixed icons, never the app or DB.
    if (read && !url.search) {
        const segment = /^\/([a-z-]+)\/manifest\.webmanifest$/.exec(
            url.pathname,
        )?.[1];
        const language = segment && lang(segment);
        if (language)
            return new Response(
                req.method === "HEAD"
                    ? null
                    : JSON.stringify(manifest(language, url.origin)),
                {
                    headers: {
                        ...noStore,
                        "Content-Type":
                            "application/manifest+json; charset=utf-8",
                    },
                },
            );
        if (
            /^\/icons\/lavbe-feather(?:-(?:192|512)\.png|\.svg)$/.test(
                url.pathname,
            )
        ) {
            const icon = await env.ASSETS.fetch(
                new Request(url.href, {
                    method: req.method,
                    redirect: "manual",
                }),
            );
            if (icon.status !== 200 || icon.headers.has("Set-Cookie"))
                return fail(404);
            return new Response(icon.body, {
                headers: {
                    ...noStore,
                    "Content-Type": url.pathname.endsWith(".svg")
                        ? "image/svg+xml"
                        : "image/png",
                },
            });
        }
    }
    if (!read && req.method !== "POST") return fail(405);
    if (req.method === "POST" && !req.headers.get("CF-Connecting-IP"))
        return fail(403);
    if (req.method === "POST" && url.pathname === "/enter" && !url.search)
        return unlock(req, env);
    const access = (req.headers.get("cookie") ?? "")
        .split(";")
        .map((v) => v.trim())
        .filter((v) => v.startsWith(cookie + "="));
    if (
        access.length !== 1 ||
        !(await validCode(access[0]!.slice(cookie.length + 1), env.ACCESS_HASH))
    )
        return locked(req);
    if (
        /^\/[^/]+\/(?:my\/transfer(?:\/|$)|moderation\/setup(?:\/|$))/.test(
            url.pathname,
        )
    )
        return fail(404);
    // Never grant the lab, mail sink, AI, remote providers or comparison jobs access to this binding.
    if (!isStatic(url.pathname) && !(await correctDatabase(env)))
        return fail(503);
    const bindings = runtime(env, Date.now());
    authorizeWorkspace(bindings, url.origin);
    const response = await app.fetch(req, bindings, ctx);
    const location = response.headers.get("Location");
    if (location && new URL(location, req.url).origin !== url.origin)
        return fail(502);
    const result = new Response(response.body, response);
    for (const [key, value] of Object.entries(noStore))
        result.headers.set(key, value);
    return result;
}
export async function workspaceTick(env: Workspace, time: number) {
    if (
        !configured(env) ||
        !Number.isFinite(time) ||
        !(await correctDatabase(env))
    )
        throw Error("Unbound workspace");
    const tick = Math.floor(time / 60000) * 60;
    const bindings = runtime(env, tick * 1000);
    // The calendar uses a guarded transaction and a unique publication key.
    // Never execute the synthetic job queue or emit a paid request.
    await publishCalendar(bindings, bindings.CLOCK!);
    if (tick % 3600 === 0) await maintenance(bindings, tick);
    if (bindings.CLOCK!.slice(11, 16) === catalog.readCleanup)
        await cleanupReads(bindings.DB, bindings.CLOCK!);
    await env.DB.prepare(
        "INSERT INTO job_clock(singleton,tick) VALUES(1,?) ON CONFLICT(singleton) DO UPDATE SET tick=excluded.tick WHERE tick<excluded.tick",
    )
        .bind(tick)
        .run();
}
export default {
    async fetch(req, env, ctx) {
        try {
            return await handle(req, env, ctx);
        } catch {
            return fail(503);
        }
    },
    async scheduled(event, env) {
        try {
            await workspaceTick(env, event.scheduledTime);
        } catch {
            throw Error("Workspace schedule unavailable");
        }
    },
} satisfies ExportedHandler<Workspace>;
