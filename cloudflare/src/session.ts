import type { Context, MiddlewareHandler } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import type { Bindings } from "./data";
import catalog from "../.generated/catalog.json";
type AppEnv = { Bindings: Bindings; Variables: { now: string } };
type C = Context<AppEnv>;
const bytes = (s: string) => new TextEncoder().encode(s);
const hex = (b: ArrayBuffer) =>
    Array.from(new Uint8Array(b), (n) => n.toString(16).padStart(2, "0")).join(
        "",
    );
export function freshToken() {
    return btoa(
        String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))),
    )
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replaceAll("=", "");
}
export const digest = async (value: string) =>
    hex(await crypto.subtle.digest("SHA-256", bytes(value)));
export async function recoveryHash(c: C, value: string) {
    if (!c.env.TEST_KEY?.startsWith("base64:"))
        throw Error("Missing local binding");
    const key = await crypto.subtle.importKey(
        "raw",
        bytes(c.env.TEST_KEY),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"],
    );
    return hex(await crypto.subtle.sign("HMAC", key, bytes(value)));
}
const session = "__Host-lavbe-session",
    device = "__Host-lavbe-device",
    proof = "__Host-lavbe-csrf";
const options = {
    secure: true,
    httpOnly: true,
    sameSite: "Strict",
    path: "/",
} as const;
const valid = (value?: string): value is string =>
    !!value && /^[\w-]{43}$/.test(value);
// Per-request storage makes repeated calls stable without sharing state across visitors.
const issued = new WeakMap<object, Map<string, string>>();
function read(c: C, key: string) {
    const v = issued.get(c)?.get(key) ?? getCookie(c, key);
    return valid(v) ? v : undefined;
}
function issue(c: C, key: string, v: string) {
    if (!issued.has(c)) issued.set(c, new Map());
    issued.get(c)!.set(key, v);
    setCookie(c, key, v, {
        ...options,
        ...(key === device
            ? { maxAge: catalog.cookies.owner_minutes * 60 }
            : {}),
    });
    return v;
}
export function csrfToken(c: C) {
    return read(c, proof) ?? issue(c, proof, freshToken());
}
export function sessionHash(c: C, create: true): Promise<string>;
export function sessionHash(c: C, create: boolean): Promise<string | undefined>;
export async function sessionHash(c: C, create: boolean) {
    const token =
        read(c, session) ??
        (create ? issue(c, session, freshToken()) : undefined);
    return token ? digest("session:" + token) : undefined;
}
export function deviceHash(c: C, create: true): Promise<string>;
export function deviceHash(c: C, create: boolean): Promise<string | undefined>;
export async function deviceHash(c: C, create: boolean) {
    let token = read(c, device);
    if (!token && create) {
        const seed = await sessionHash(c, true);
        const h = await recoveryHash(c, "device:" + seed);
        token = issue(
            c,
            device,
            btoa(
                String.fromCharCode(
                    ...h.match(/../g)!.map((s) => parseInt(s, 16)),
                ),
            )
                .replaceAll("+", "-")
                .replaceAll("/", "_")
                .slice(0, 43),
        );
    }
    return token ? digest("device:" + token) : undefined;
}
export function forgetSession(c: C) {
    issued.delete(c);
    for (const key of [
        session,
        proof,
        device,
        "lavbe_device",
        "__Host-lavbe-recent",
        "__Host-lab-session",
        "__Host-lab-csrf",
        ...Object.keys(getCookie(c)).filter((name) =>
            /^lavbe_(?:owner|comment)_[\w-]+$/.test(name),
        ),
    ])
        deleteCookie(c, key, options);
}

function scope(path: string) {
    if (path.endsWith("/search")) return "reader_search";
    if (path.endsWith("/write")) return "guest_submission";
    if (path.endsWith("/recover"))
        return path.includes("/comment/")
            ? "comment_recovery"
            : "guest_recovery";
    if (path.endsWith("/continuations")) return "continuation";
    if (path.endsWith("/response")) return "author_response";
    if (path.endsWith("/support")) return "support";
    if (path.endsWith("/comments")) return "comment";
    if (path.endsWith("/reaction")) return "comment_reaction";
    if (path.includes("/report/"))
        return path.includes("/report/legal/") ? "legal_notice" : "report";
    return "guest_owner_transition";
}
async function allowed(c: C) {
    const action = scope(c.req.path);
    const domain = c.req.path.endsWith("-consent")
        ? "preferences"
        : c.req.path.endsWith("/language")
          ? "language"
          : action;
    const { attempts, decay_seconds } =
        action === "reader_search"
            ? {
                  attempts: Math.max(
                      1,
                      catalog.limits.routes.reader_search.attempts,
                  ),
                  decay_seconds: 60,
              }
            : catalog.limits.actions[action];
    const now = Math.floor(Date.now() / 1000);
    // This laboratory accepts loopback requests only. A real deployment must use the trusted edge address.
    const address = c.req.header("CF-Connecting-IP") ?? "loopback";
    const key = await recoveryHash(c, "rate:" + domain + ":" + address);
    const result = await c.env.DB.prepare(
        "INSERT INTO reader_limits(bucket,n,expires) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET n=CASE WHEN expires<=? THEN 1 ELSE n+1 END, expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END WHERE expires<=? OR n<? RETURNING n",
    )
        .bind(key, now + decay_seconds, now, now, now, attempts)
        .first();
    if (!result) c.header("Retry-After", String(decay_seconds));
    return !!result;
}
export const protect: MiddlewareHandler<AppEnv> = async (c, next) => {
    if (c.req.method !== "POST") return next();
    c.header("Cache-Control", "private, no-store");
    c.header("X-Robots-Tag", "noindex, nofollow, noarchive");
    const token = read(c, proof);
    if (
        !token ||
        !(
            (c.req.header("Origin") === new URL(c.req.url).origin &&
                (!c.req.header("Sec-Fetch-Site") ||
                    c.req.header("Sec-Fetch-Site") === "same-origin")) ||
            (c.req.header("Origin") === "null" &&
                c.req.header("Sec-Fetch-Site") === "same-origin")
        )
    )
        return c.body(null, 403);
    let submitted = c.req.header("X-CSRF-Token");
    if (!submitted) {
        try {
            const fields = await c.req.raw.clone().formData();
            const values = fields.getAll("_token");
            if (values.length === 1 && typeof values[0] === "string")
                submitted = values[0];
        } catch {
            return c.body(null, 400);
        }
    }
    if (
        !valid(submitted) ||
        !crypto.subtle.timingSafeEqual(bytes(token), bytes(submitted))
    )
        return c.body(null, 403);
    if (!c.env.TEST_KEY) return c.body(null, 503);
    if (!(await allowed(c))) return c.body(null, 429);
    await next();
};
