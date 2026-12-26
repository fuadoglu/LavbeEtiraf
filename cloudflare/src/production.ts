import { frameDocument, measurementOrigin } from "./measurement-frame";
import { measurementApproval } from "./measurement-regions";
import { openAIApproval } from "./openai-approval";
import { scheduledOpenAI } from "./automation-jobs";
import { scheduledAnalytics } from "./analytics-report";
import { scheduledSearch } from "./search-console";
import { Context } from "hono";
import app from "./index";
import type { ReaderApp } from "./grants";
import { browserProblem } from "./problem";
import catalog from "../.generated/catalog.json";
import { defaults, publisher } from "./ads-check";
import { cleanupReads } from "./consent";
import { type Settings } from "./ads-check";
import { lang, type Bindings } from "./data";
import { maintenance } from "./housekeeping";
import { isStatic } from "./pwa";
import { sendIndexNow, usableIndexNowKey } from "./production-indexnow";
import { productionRetention, redact } from "./retention";
import { publishCalendar, sqlTime } from "./staff-calendar";
import {
    authorizeProduction,
    productionOrigin as origin,
} from "./workspace-runtime";

type Production = {
    DB: D1Database;
    ASSETS: Fetcher;
    PRODUCTION_MODE: "public-v1" | "readonly-v1";
    PRODUCTION_HOST: string;
    APP_KEY: string;
    MFA_KEY: string;
    DATABASE_SEAL: string;
    OPERATOR_EMAIL: string;
    OPERATOR_NAME?: string;
    PRIVACY_EMAIL?: string;
    OPERATOR_NOTICES?: Record<string, string> | string;
    INDEXNOW_KEY?: string;
    SEARCH_CONSOLE_ACCOUNT?: string;
    GA4_REPORT?: string;
    OPENAI_API_KEY?: string;
    APPROVED_OPENAI?: string;
    GOOGLE_SITE_FILE?: string;
    APPROVED_LOCAL_COUNTS?: string;
    APPROVED_DELIVERY_COUNTS?: string;
    APPROVED_GA4_ADVANCED?: string;
    APPROVED_GOOGLE_ADS?: string;
    INDEXNOW_ENABLED?: string;
    ADS_TXT_PUBLISHER?: string;
};

const host = new URL(origin).hostname;
const key = /^base64:[A-Za-z0-9+/]{43}=$/;
const secure = {
    "Strict-Transport-Security": "max-age=604800",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy":
        "camera=(), microphone=(), geolocation=(), payment=()",
};
const sensitive = {
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex, nofollow, noarchive",
};
function failed(status: number) {
    return new Response(null, {
        status,
        headers: {
            ...secure,
            ...sensitive,
            ...(status === 503 ? { "Retry-After": "60" } : {}),
        },
    });
}
// Admission errors occur before browserProblem runs. Some form navigations
// also send only */*; keep those errors readable without replaying the POST.
async function navigationError(req: Request, result: Response) {
    if (
        result.status < 400 ||
        result.body ||
        req.method === "HEAD" ||
        result.headers.has("Content-Disposition") ||
        !(
            req.headers.get("Sec-Fetch-Dest") === "document" ||
            req.headers.get("Sec-Fetch-Mode") === "navigate" ||
            req.headers.get("Accept")?.includes("text/html")
        )
    )
        return result;
    const path = new URL(req.url).pathname;
    if (
        isStatic(path) ||
        path.includes(".") ||
        path === "/ready" ||
        path === "/scheduler-health"
    )
        return result;
    const [, segment, resource] = path.split("/");
    const locale = lang(segment ?? "")?.segment ?? catalog.fallback;
    // Render the shared localized page with no request data or bindings.
    const context = new Context<ReaderApp>(
        new Request(origin, { headers: { Accept: "text/html" } }),
    );
    context.req.path =
        "/" + locale + (resource === "moderation" ? "/moderation" : "");
    await browserProblem(context, async () => {
        context.res = result;
    });
    const headers = context.res.headers;
    headers.delete("Content-Length");
    headers.append("Cache-Control", "no-transform");
    if (!headers.has("Content-Security-Policy"))
        headers.set(
            "Content-Security-Policy",
            "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
        );
    return context.res;
}

function configured(env: Production) {
    return (
        env.PRODUCTION_HOST === host &&
        (env.PRODUCTION_MODE === "public-v1" ||
            env.PRODUCTION_MODE === "readonly-v1") &&
        !!env.DB &&
        !!env.ASSETS &&
        key.test(env.APP_KEY) &&
        key.test(env.MFA_KEY) &&
        env.APP_KEY !== env.MFA_KEY &&
        /^[a-f0-9]{64}$/.test(env.DATABASE_SEAL) &&
        !!env.OPERATOR_EMAIL &&
        /^[^@\s]+@[^@\s]+$/.test(env.OPERATOR_EMAIL)
    );
}

// The private Worker has its own identity. Never serve or schedule work on
// a database that still admits a second writer, even with a valid seal.
async function active(env: Production) {
    return (
        (await env.DB.prepare(
            "SELECT 1 AS ok FROM workspace_identity WHERE host=? AND seal=? AND active=1 " +
                "AND NOT EXISTS (SELECT 1 FROM workspace_identity WHERE active=1 AND host<>?)",
        )
            .bind(host, env.DATABASE_SEAL, host)
            .first("ok")) === 1
    );
}

// Build a fresh allowlisted capability object. Never pass through raw
// deployment bindings, a supplied clock, a provider, or any lab flags.
function runtime(env: Production, time: number, country?: unknown): Bindings {
    const notices = env.OPERATOR_NOTICES;
    // Retain validated rollout scopes for admin reporting. Never pass on
    // the visitor country, request headers or raw approval values.
    const approval = (value: unknown, version: "v1" | "certified-v1") =>
        measurementApproval(
            env.PRODUCTION_MODE === "public-v1" ? value : undefined,
            version,
            country,
        );
    const delivery = approval(env.APPROVED_DELIVERY_COUNTS, "v1");
    const advanced = approval(env.APPROVED_GA4_ADVANCED, "v1");
    const ads = approval(env.APPROVED_GOOGLE_ADS, "certified-v1");
    const bindings: Bindings = {
        DB: env.DB,
        ASSETS: env.ASSETS,
        PRODUCTION: true,
        SERVICES: {
            ai:
                env.PRODUCTION_MODE === "public-v1"
                    ? openAIApproval(
                          env.APPROVED_OPENAI,
                          env.OPENAI_API_KEY,
                          sqlTime(time),
                      )
                    : undefined,
            gsc: !!env.SEARCH_CONSOLE_ACCOUNT,
            ga4Report: !!env.GA4_REPORT && !!env.SEARCH_CONSOLE_ACCOUNT,
            indexnow:
                env.INDEXNOW_ENABLED === "1" &&
                usableIndexNowKey(env.INDEXNOW_KEY),
            delivery: delivery.enabled,
            scopes: {
                delivery: delivery.scope,
                advanced: advanced.scope,
                ads: ads.scope,
            },
            advanced: advanced.enabled,
            local:
                env.PRODUCTION_MODE === "public-v1" &&
                env.APPROVED_LOCAL_COUNTS === "v1",
            ads: ads.enabled,
        },
        PUBLIC_ANALYTICS: env.PRODUCTION_MODE === "public-v1",
        CLOCK: sqlTime(time),
        OPERATOR_EMAIL: env.OPERATOR_EMAIL,
        OPERATOR_NAME: env.OPERATOR_NAME,
        PRIVACY_EMAIL: env.PRIVACY_EMAIL,
        OPERATOR_NOTICES:
            typeof notices === "string" ? JSON.parse(notices) : notices,
        TEST_KEY: env.APP_KEY,
        TEST_MFA_KEY: env.MFA_KEY,
    };
    authorizeProduction(bindings, origin);
    return bindings;
}

async function verificationFile(req: Request, env: Production, path: string) {
    const id = env.ADS_TXT_PUBLISHER;
    const token = env.INDEXNOW_KEY;
    let body: string | null = null;
    if (path === "/ads.txt") {
        // A saved off/invalid state always wins over a deployment fallback.
        // Publishing this ownership file never enables ad delivery.
        const configured = await env.DB.prepare(
            "SELECT ads_txt_enabled,adsense_client_id FROM staff_settings WHERE id=1",
        ).first<Pick<Settings, "ads_txt_enabled" | "adsense_client_id">>();
        const record = publisher({
            ...defaults,
            ...(configured ??
                (id && /^pub-[0-9]{16}$/.test(id)
                    ? { ads_txt_enabled: 1, adsense_client_id: "ca-" + id }
                    : {})),
        });
        if (record !== catalog.discovery.samplePublisher) body = record;
    } else if (usableIndexNowKey(token) && path === "/" + token + ".txt") {
        body = token;
    }
    if (!body) return failed(404);
    return new Response(req.method === "HEAD" ? null : body, {
        headers: {
            ...secure,
            "Content-Type": catalog.discovery.textType,
            "Cache-Control": "no-store",
        },
    });
}

const disabled =
    /^\/(?:_ui|enter|storage|[^/]+\/(?:my\/transfer|moderation\/setup))(?:\/|$)/;
const publicPath =
    /^\/(?:|robots\.txt|sitemap(?:-[a-z0-9-]+)?\.xml|topic\/[\w-]+|[a-z-]+(?:\/(?:topics\/[\w-]+(?:\/[\w-]+)?|fiction(?:\/[\w-]+)?|confession\/[\da-f-]{36}|sitemap(?:-[1-9]\d*)?\.xml|manifest\.webmanifest))?)$/;

async function handle(req: Request, env: Production, ctx: ExecutionContext) {
    if (!configured(env)) return failed(503);
    const url = new URL(req.url);
    const path = url.pathname;
    const read = req.method === "GET" || req.method === "HEAD";
    if (
        (url.hostname !== host && url.hostname !== "www." + host) ||
        url.port ||
        url.username ||
        url.password ||
        !["http:", "https:"].includes(url.protocol)
    )
        return failed(403);
    // All supported route segments are ASCII slugs or application ids. Do
    // not let the router and the admission check decode paths differently.
    if (
        !/^\/[\w./-]*$/.test(path) ||
        path.includes("//") ||
        disabled.test(path)
    )
        return failed(404);
    // Only the standalone, credentialless measurement document can run
    // on the alias. No user state or application routes are forwarded.
    if (url.origin !== origin && path.endsWith("/external-consent/frame")) {
        const l = lang(path.split("/")[1] ?? "");
        if (
            !l ||
            url.href !==
                measurementOrigin +
                    "/" +
                    l.segment +
                    "/external-consent/frame" ||
            env.PRODUCTION_MODE !== "public-v1" ||
            req.method !== "GET" ||
            req.headers.get("Sec-Fetch-Dest") !== "iframe" ||
            req.headers.get("Sec-Fetch-Site") !== "same-site" ||
            req.headers.has("Cookie") ||
            req.headers.get("Sec-GPC") === "1" ||
            req.headers.get("DNT") === "1"
        )
            return failed(404);
        if (!(await active(env))) return failed(503);
        const frame = frameDocument(l.segment, l.code, catalog.site, true);
        const headers = new Headers({ ...secure, ...sensitive });
        headers.delete("X-Frame-Options");
        headers.set("Content-Security-Policy", frame.policy);
        headers.set("Content-Type", "text/html; charset=utf-8");
        headers.set("Cache-Control", "private, no-store, no-transform");
        headers.set("Cross-Origin-Resource-Policy", "same-site");
        headers.set("Origin-Agent-Cluster", "?1");
        return new Response(frame.html, { headers });
    }
    // A Google FILE challenge must never verify an alias via our redirects.
    if (/^\/google[0-9a-f]{16}\.html$/.test(path)) {
        if (
            env.PRODUCTION_MODE !== "public-v1" ||
            url.href !== origin + path ||
            path !== "/" + env.GOOGLE_SITE_FILE
        )
            return failed(404);
        if (!read) return failed(405);
        if (!(await active(env))) return failed(503);
        return new Response(
            req.method === "HEAD"
                ? null
                : "google-site-verification: " + env.GOOGLE_SITE_FILE,
            {
                headers: {
                    ...secure,
                    ...sensitive,
                    "Content-Type": "text/plain; charset=utf-8",
                },
            },
        );
    }
    // Resolve only public aliases through the same credential-free HEAD
    // handler as a canonical navigation. A host change must not add a hop.
    const slash = path.length > 1 && path.endsWith("/");
    const clean = slash ? path.slice(0, -1) : path;
    const allowed =
        /^\/[a-z-]+(?:\/topics\/[a-z-]+(?:\/[a-z-]+)?|\/fiction(?:\/[a-z-]+)?|\/confession\/[a-f0-9-]{36})?$/;
    const alias =
        url.origin !== origin &&
        allowed.test(clean) &&
        (clean.split("/")[2] === "fiction" ||
            url.searchParams.has("category") ||
            url.searchParams.get("page") === "1" ||
            url.searchParams.get("sort") === "new");
    if (read && (slash || alias)) {
        if (
            !allowed.test(clean) ||
            !lang(clean.split("/")[1] ?? "") ||
            [...url.searchParams.keys()].some(
                (k) =>
                    !/^(?:page|category|sort|comments_page|continuations_page|reply_page|thread|utm_[a-z_]+|gclid|fbclid)$/.test(
                        k,
                    ),
            )
        )
            return failed(404);
        if (!(await active(env))) return failed(503);
        const target = origin + clean + url.search;
        const probe = await app.fetch(
            new Request(target, {
                method: "HEAD",
                headers: {
                    "Sec-Purpose": "prefetch",
                    "User-Agent": "Lavbe route validation",
                },
            }),
            runtime(env, Date.now(), req.cf?.country),
            ctx,
        );
        const destination =
            probe.status === 301 ? probe.headers.get("Location") : target;
        if (probe.status !== 200 && probe.status !== 301)
            return failed(
                probe.status === 410 ? 410 : probe.status >= 500 ? 503 : 404,
            );
        if (!destination) return failed(404);
        const targetUrl = new URL(destination, origin);
        if (
            targetUrl.origin !== origin ||
            targetUrl.username ||
            targetUrl.password ||
            !allowed.test(targetUrl.pathname) ||
            targetUrl.pathname.split("/")[1] !== clean.split("/")[1]
        )
            return failed(404);
        return new Response(null, {
            status: 308,
            headers: {
                ...secure,
                "Cache-Control": "private, no-store",
                Location: targetUrl.href,
            },
        });
    }
    if (url.origin !== origin) {
        if (!read) return failed(403);
        return new Response(null, {
            status: 308,
            headers: {
                ...secure,
                "Cache-Control": "private, no-store",
                Location: origin + path + url.search,
            },
        });
    }
    if (!read && req.method !== "POST") return failed(405);
    const readonly = env.PRODUCTION_MODE === "readonly-v1";
    if (!read && readonly) return failed(503);
    if (!read && !req.headers.get("CF-Connecting-IP")) return failed(403);
    const asset = isStatic(path);
    if (!asset && !(await active(env))) return failed(503);
    if (path.endsWith(".txt") && path !== "/robots.txt")
        return read ? verificationFile(req, env, path) : failed(405);

    // A read-only rehearsal cannot authenticate a user or count a read.
    if (readonly && req.headers.has("Cookie")) {
        const headers = new Headers(req.headers);
        headers.delete("Cookie");
        req = new Request(req, { headers });
    }
    const response = await app.fetch(
        req,
        runtime(env, Date.now(), req.cf?.country),
        ctx,
    );
    const location = response.headers.get("Location");
    if (location && new URL(location, origin).origin !== origin)
        return failed(502);
    const result = new Response(response.body, response);
    const headers = result.headers;
    for (const [name, value] of Object.entries(secure))
        headers.set(name, value);
    if (
        result.status === 200 &&
        path.endsWith("/external-consent/frame") &&
        headers
            .get("Content-Security-Policy")
            ?.startsWith("sandbox allow-scripts;")
    )
        headers.set("X-Frame-Options", "SAMEORIGIN");
    if (!read || (!asset && !publicPath.test(path)) || result.status >= 400)
        for (const [name, value] of Object.entries(sensitive))
            headers.set(name, value);
    if (headers.has("Set-Cookie"))
        headers.set("Cache-Control", "private, no-store");
    // Preserve the page's cache policy and tell intermediaries not to
    // inject additional scripts into HTML outside the consent flow.
    if (
        /^text\/html(?:\s*;|$)/i.test(headers.get("Content-Type") ?? "") &&
        !/(?:^|,)\s*no-transform\s*(?:,|$)/i.test(
            headers.get("Cache-Control") ?? "",
        )
    )
        headers.append("Cache-Control", "no-transform");
    if (readonly) headers.delete("Set-Cookie");
    return result;
}

async function tick(env: Production, time: number) {
    if (!configured(env) || !Number.isFinite(time) || !(await active(env)))
        throw new Error("Inactive production database");
    if (env.PRODUCTION_MODE === "readonly-v1") return;
    const seconds = Math.floor(time / 60000) * 60;
    const bindings = runtime(env, seconds * 1000);
    const calendar = await publishCalendar(bindings, bindings.CLOCK!);
    if (seconds % 3600 === 0) await maintenance(bindings, seconds);
    const minute = bindings.CLOCK!.slice(11, 16);
    // Collection switches never extend retention beyond today and 89 prior UTC dates.
    if (minute === "00:01")
        await bindings.DB.batch([
            bindings.DB.prepare(
                "DELETE FROM reader_daily WHERE day<=date(?,'-90 days')",
            ).bind(bindings.CLOCK!),
            bindings.DB.prepare(
                "DELETE FROM delivery_daily WHERE day<=date(?,'-90 days')",
            ).bind(bindings.CLOCK!),
        ]);
    if (minute === productionRetention.utc)
        await redact(bindings, bindings.CLOCK!);
    if (minute === catalog.readCleanup)
        await cleanupReads(env.DB, bindings.CLOCK!);
    // Leave D1 Free budget for calendar retries and daily cleanup.
    if (
        env.INDEXNOW_ENABLED === "1" &&
        !calendar.failed &&
        seconds % 3600 !== 0 &&
        minute !== catalog.readCleanup &&
        minute !== productionRetention.utc
    )
        await sendIndexNow(bindings, env.INDEXNOW_KEY);
    await scheduledAnalytics(
        bindings,
        env.SEARCH_CONSOLE_ACCOUNT,
        env.GA4_REPORT,
    ).catch(() => {});
    await scheduledSearch(
        bindings,
        env.SEARCH_CONSOLE_ACCOUNT,
        fetch,
        !!env.GOOGLE_SITE_FILE,
    ).catch(() => {});
    await env.DB.prepare(
        "INSERT INTO job_clock(singleton,tick) VALUES(1,?) ON CONFLICT(singleton) DO UPDATE SET tick=excluded.tick WHERE tick<excluded.tick",
    )
        .bind(seconds)
        .run();
    // Keep the clock, existing jobs and the public request path independent of the provider.
    if (bindings.SERVICES?.ai || minute.endsWith(":05"))
        await scheduledOpenAI(
            bindings,
            calendar.failed ? undefined : env.OPENAI_API_KEY,
        ).catch(() => {});
}

export default {
    async fetch(req, env, ctx) {
        const result = await handle(req, env, ctx).catch(() => failed(503));
        return navigationError(req, result).catch(() => result);
    },
    async scheduled(event, env) {
        try {
            await tick(env, event.scheduledTime);
        } catch {
            throw new Error("Production schedule unavailable");
        }
    },
} satisfies ExportedHandler<Production>;
