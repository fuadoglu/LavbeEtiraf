import type { Context, MiddlewareHandler } from "hono";
import {
    getCookie,
    setCookie,
    deleteCookie,
    getSignedCookie,
    setSignedCookie,
} from "hono/cookie";
import { isHosted, type Bindings } from "./data";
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
export async function recoveryHash(c: Pick<C, "env">, value: string) {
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
    trust = "__Host-lavbe-staff-trust",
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
// An optional reference to the *server-side* MFA grant. Never use this
// cookie as a login credential or persist the reader's session identifier.
const trustKey = (c: C) => recoveryHash(c, "staff-browser-signing:v1");
export async function trustedSession(c: C) {
    if (!getCookie(c, trust)) return null;
    const ref = await getSignedCookie(c, await trustKey(c), trust);
    return ref && /^[a-f0-9]{64}$/.test(ref) ? ref : null;
}
export async function rememberSession(c: C, ref: string, maxAge: number) {
    if (maxAge > 0)
        await setSignedCookie(c, trust, ref, await trustKey(c), {
            ...options,
            maxAge,
        });
    else forgetTrust(c);
}
export function forgetTrust(c: C) {
    if (getCookie(c, trust)) deleteCookie(c, trust, options);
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
async function newDeviceToken(c: C, seed: string) {
    const h = await recoveryHash(c, "device:" + seed);
    return btoa(
        String.fromCharCode(...h.match(/../g)!.map((v) => parseInt(v, 16))),
    )
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .slice(0, 43);
}
// A tentative cookie must never count as proof of an existing grant.
export async function stagedDevice(c: C, sessionDigest: string) {
    const current = read(c, device);
    const token = current ?? (await newDeviceToken(c, sessionDigest));
    return {
        hash: await digest("device:" + token),
        commit() {
            if (!current) issue(c, device, token);
        },
    };
}

export function deviceHash(c: C, create: true): Promise<string>;
export function deviceHash(c: C, create: boolean): Promise<string | undefined>;
export async function deviceHash(c: C, create: boolean) {
    const token = read(c, device);
    if (token) return digest("device:" + token);
    if (!create) return;
    const pending = await stagedDevice(c, await sessionHash(c, true));
    pending.commit();
    return pending.hash;
}

// Only the transaction proving a credential may activate a new session. A failed
// or racing claim must not overwrite a successful Set-Cookie from another tab.
export async function stagedSession(c: C, remember = false) {
    const old = (await sessionHash(c, false)) ?? null;
    const token = freshToken(),
        hash = await digest("session:" + token);
    const remembered = read(c, device);
    const durable = remember
        ? (remembered ?? (await newDeviceToken(c, hash)))
        : undefined;
    return {
        old,
        hash,
        device: durable ? await digest("device:" + durable) : null,
        commit() {
            issue(c, session, token);
            if (durable && !remembered) issue(c, device, durable);
        },
    };
}

// Rotation preserves the per-session alias and idempotency namespace. This
// seed is never used to authorize a read or a change of ownership.
const participants = new WeakMap<object, string>();
export function participationSeed(c: C, hash: string) {
    return participants.get(c) ?? hash;
}

// The new hashes are unguessable and freshly generated per attempt. The
// rotation runs only if this exact credential update succeeded in this batch.
export async function reclaim<T>(
    c: C,
    kind: "story" | "comment",
    rotation: Awaited<ReturnType<typeof stagedSession>>,
    proof: string,
    mutation: D1PreparedStatement,
) {
    const updated =
        kind === "story"
            ? "SELECT 1 FROM ownership WHERE session_hash=? AND recovery_hash=?"
            : "SELECT 1 FROM reader_comments WHERE owner_hash=? AND recovery_hash=?";
    const [claim] = await c.env.DB.batch<T>([
        mutation,
        c.env.DB.prepare(
            "INSERT INTO session_rotations(old,hash) SELECT ?,? WHERE ? IS NOT NULL AND EXISTS(" +
                updated +
                ")",
        ).bind(rotation.old, rotation.hash, rotation.old, rotation.hash, proof),
    ]);
    const result = claim?.results[0];
    if (result) rotation.commit();
    return result;
}
export function forgetSession(c: C) {
    issued.delete(c);
    forgetTrust(c);
    for (const key of [
        session,
        proof,
        device,
        "lavbe_device",
        "__Host-lavbe-recent",
        "__Host-lavbe-suggestions",
        "__Host-lavbe-write-validation",
        "__Host-lavbe-transfer-notice",
        "__Host-lavbe-staff-notice",
        "__Host-lavbe-staff",
        "__Host-lab-session",
        "__Host-lab-csrf",
        ...Object.keys(getCookie(c)).filter((name) =>
            /^lavbe_(?:owner|comment)_[\w-]+$/.test(name),
        ),
    ])
        deleteCookie(c, key, options);
}

function scope(path: string) {
    if (/\/moderation\/bulk-write\/(preview|publish)$/.test(path))
        return "staff_bulk";
    if (path.endsWith("/moderation/login")) return "moderator_login";
    if (path.endsWith("/moderation/setup")) return "staff_setup";
    if (path.includes("/moderation/profile/")) return "staff_profile";
    if (path.endsWith("/my/transfer")) return "legacy_verify";
    if (/\/my\/transfer\/(select|confirm)$/.test(path))
        return "legacy_transfer";
    if (path.includes("/appeal/")) return "appeal";
    if (path.endsWith("/language")) return "language_selection";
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
export const readerLimitSql =
    "INSERT INTO reader_limits(bucket,n,expires) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET n=CASE WHEN expires<=? THEN 1 ELSE n+1 END, expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END WHERE expires<=? OR n<? RETURNING n," +
    "EXISTS(SELECT 1 FROM reader_participants WHERE seed=? OR previous=?) AS retired," +
    "(SELECT seed FROM reader_participants WHERE session_hash=?) AS seed";

async function allowed(c: C) {
    const action = scope(c.req.path);
    const domain = c.req.path.endsWith("-consent")
        ? "preferences"
        : c.req.path.endsWith("/language")
          ? "language"
          : c.req.path.endsWith("/revision")
            ? "owner-revision"
            : c.req.path.includes("/comment/") &&
                c.req.path.endsWith("/withdraw")
              ? "comment-withdraw"
              : action;
    const { attempts, decay_seconds } =
        action === "staff_bulk"
            ? { attempts: catalog.bulk.attempts_per_minute, decay_seconds: 60 }
            : action === "staff_profile"
              ? {
                    attempts: catalog.staff.profile.attempts_per_minute,
                    decay_seconds: 60,
                }
              : action === "staff_setup" ||
                  action === "reader_search" ||
                  action === "legacy_verify" ||
                  action === "legacy_transfer"
                ? {
                      attempts: Math.max(
                          1,
                          catalog.limits.routes[action].attempts,
                      ),
                      decay_seconds:
                          action === "reader_search"
                              ? 60
                              : catalog.limits.routes[action].decay_minutes *
                                60,
                  }
                : catalog.limits.actions[
                      action === "appeal" ? "report" : action
                  ];
    const now = Math.floor(Date.now() / 1000);
    // Only a local fixture may fall back to a loopback bucket.
    const ip = c.req.header("CF-Connecting-IP");
    if (isHosted(c.env) && !ip) return 403;
    const address = ip ?? "loopback";
    // Separate each staff operation from reader traffic and keep the bucket
    // stable across languages, resource ids and cookie rotation.
    const staffPath = /^\/[^/]+\/moderation\/(.*)$/.exec(c.req.path)?.[1];
    const bucket = staffPath
        ? "staff:" +
          (action === "staff_profile"
              ? "profile"
              : staffPath.replace(/\d+/g, "#"))
        : domain;
    const key = await recoveryHash(c, "rate:" + bucket + ":" + address);
    // Check rotation in the existing limit statement. A previous session may
    // not post under the original alias. Keep one row per rotated participant,
    // even after multiple recoveries, with no recursive lookup or extra call.
    const sid = (await sessionHash(c, false)) ?? null;
    const result = await c.env.DB.prepare(readerLimitSql)
        .bind(key, now + decay_seconds, now, now, now, attempts, sid, sid, sid)
        .first<{ retired: number; seed: string | null }>();
    if (!result) {
        c.header("Retry-After", String(decay_seconds));
        return 429;
    }
    if (result.retired) return 404;
    if (result.seed) participants.set(c, result.seed);
    return 200;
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
    const status = await allowed(c);
    if (status !== 200) return c.body(null, status);
    await next();
};
