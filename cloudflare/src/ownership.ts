import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { lang, type Bindings } from "./data";
const bytes = (s: string) => new TextEncoder().encode(s);
const hex = (value: ArrayBuffer) =>
    Array.from(new Uint8Array(value), (b) =>
        b.toString(16).padStart(2, "0"),
    ).join("");
const decode = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const token = () =>
    btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replaceAll("=", "");
const valid = (v: unknown): v is string =>
    typeof v === "string" && /^[\w-]{40,48}$/.test(v);
const options = {
    httpOnly: true,
    secure: true,
    path: "/",
    sameSite: "Strict",
} as const;
async function mac(key: Uint8Array<ArrayBuffer>, hash: string, value: string) {
    const k = await crypto.subtle.importKey(
        "raw",
        key,
        { name: "HMAC", hash },
        false,
        ["sign"],
    );
    return hex(await crypto.subtle.sign("HMAC", k, bytes(value)));
}
function equal(a: string, b: string) {
    const x = bytes(a),
        y = bytes(b);
    return x.length === y.length && crypto.subtle.timingSafeEqual(x, y);
}
// Accept only authenticated Laravel AES-256-CBC cookies with the matching name prefix.
// Test bindings are generated in memory and discarded at shutdown.
async function legacy(name: string, value: string | undefined, secret: string) {
    if (!value || value.length > 2048) return;
    try {
        const key = decode(secret.slice(7));
        const p = JSON.parse(atob(value));
        if (
            typeof p.mac !== "string" ||
            typeof p.iv !== "string" ||
            typeof p.value !== "string" ||
            p.tag !== ""
        )
            return;
        if (!equal(await mac(key, "SHA-256", p.iv + p.value), p.mac)) return;
        const cipher = await crypto.subtle.importKey(
            "raw",
            key,
            "AES-CBC",
            false,
            ["decrypt"],
        );
        const plain = new TextDecoder("utf-8", { fatal: true }).decode(
            await crypto.subtle.decrypt(
                { name: "AES-CBC", iv: decode(p.iv) },
                cipher,
                decode(p.value),
            ),
        );
        const prefix = (await mac(key, "SHA-1", name + "v2")) + "|";
        if (equal(prefix, plain.slice(0, prefix.length)))
            return plain.slice(prefix.length);
    } catch {
        return;
    }
}
const csrf = "__Host-lab-csrf",
    session = "__Host-lab-session";
export const owners = new Hono<{ Bindings: Bindings }>();
owners.use("/:locale/my/:id/:action", async (c, next) => {
    c.header("X-Robots-Tag", "noindex, nofollow, noarchive");
    if (
        !lang(c.req.param("locale") ?? "") ||
        !c.env.TEST_KEY?.startsWith("base64:")
    )
        return c.notFound();
    if (c.req.method === "POST") {
        const proof = getCookie(c, csrf);
        if (
            !valid(proof) ||
            !equal(proof, c.req.header("X-CSRF-Token") ?? "") ||
            c.req.header("Origin") !== new URL(c.req.url).origin
        )
            return c.body(null, 403);
    }
    await next();
});
owners.get("/:locale/my/:id/recover", (c) => {
    const proof = token();
    setCookie(c, csrf, proof, options);
    return c.json({ csrf: proof });
});
owners.post("/:locale/my/:id/recover", async (c) => {
    const code = (await c.req.parseBody()).recovery_code;
    if (!valid(code)) return c.notFound();
    const hash = (v: string) => mac(bytes(c.env.TEST_KEY!), "SHA-256", v);
    const replacement = token(),
        newSession = token();
    const change = await c.env.DB.prepare(
        "UPDATE ownership SET session_hash=?,owner_hash=NULL,device_hash=NULL,recovery_hash=?,credential_version=credential_version+1 WHERE recovery_hash=? AND story=(SELECT id FROM stories WHERE public_id=? AND locale=? AND status!='deleted') RETURNING story",
    )
        .bind(
            await hash(newSession),
            await hash(replacement),
            await hash(code),
            c.req.param("id"),
            lang(c.req.param("locale"))!.code,
        )
        .first();
    if (!change) return c.notFound();
    setCookie(c, session, newSession, options);
    return c.json({ recovery: replacement });
});
owners.post("/:locale/my/:id/withdraw", async (c) => {
    const id = c.req.param("id"),
        secret = c.env.TEST_KEY!;
    const name = "lavbe_owner_" + id;
    const digest = async (v?: string) =>
        valid(v) ? mac(bytes(secret), "SHA-256", v) : null;
    const hashes = await Promise.all([
        digest(getCookie(c, session)),
        digest(await legacy(name, getCookie(c, name), secret)),
        digest(
            await legacy("lavbe_device", getCookie(c, "lavbe_device"), secret),
        ),
    ]);
    const result = await c.env.DB.prepare(
        "UPDATE stories SET status='withdrawn',version=version+1 WHERE public_id=? AND locale=? AND status='public' AND EXISTS(SELECT 1 FROM ownership WHERE story=stories.id AND (session_hash=? OR owner_hash=? OR device_hash=?)) RETURNING id",
    )
        .bind(id, lang(c.req.param("locale"))!.code, ...hashes)
        .first();
    return result ? c.body(null, 204) : c.notFound();
});
