import catalog from "../.generated/catalog.json";
import { enabledRuntime, type Bindings } from "./data";
import type { ReaderContext } from "./grants";

type Source = ReaderContext | Bindings;
type Kind = "invite" | "profile";
const bindings = (source: Source) => ("env" in source ? source.env : source);
const bytes = (text: string) => new TextEncoder().encode(text);
const encode = (data: Uint8Array) => btoa(String.fromCharCode(...data));

// Chain directly after a single guarded mutation inside the same D1 batch.
// A stale version, missing grant or consumed token must produce no side effects.
export function audit(
    source: Source,
    actor: string,
    action: string,
    target: string,
) {
    const env = bindings(source);
    if (
        !enabledRuntime(env) ||
        ![actor, action, target].every(
            (v) => typeof v === "string" && /^[a-zA-Z0-9_.:-]{1,80}$/.test(v),
        )
    )
        throw Error("Invalid staff event");
    return env.DB.prepare(
        "INSERT INTO staff_audit(actor,action,target) SELECT ?,?,? WHERE changes()=1",
    ).bind(actor, action, target);
}

async function envelope(secret: string, kind: Kind, address: string) {
    if (!secret || !/^[^@\s]+@example\.invalid$/i.test(address))
        throw Error("Only synthetic mail is supported");
    const root = await crypto.subtle.importKey(
        "raw",
        bytes(secret),
        "HKDF",
        false,
        ["deriveKey"],
    );
    const material = {
        name: "HKDF",
        hash: "SHA-256",
        salt: bytes("lavbe/lab/staff-mail/v1"),
    };
    const key = await crypto.subtle.deriveKey(
        { ...material, info: bytes("outbox") },
        root,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"],
    );
    const signing = await crypto.subtle.deriveKey(
        { ...material, info: bytes("recipient") },
        root,
        { name: "HMAC", hash: "SHA-256", length: 256 },
        false,
        ["sign"],
    );
    const additionalData = bytes(kind + ":" + address.toLowerCase());
    const recipient = encode(
        new Uint8Array(
            await crypto.subtle.sign("HMAC", signing, additionalData),
        ),
    );
    return { recipient, key, additionalData };
}

// Local sink only. No network binding, console output, cleartext address or token.
export async function mail(
    source: Source,
    kind: Kind,
    address: string,
    code: string,
) {
    const env = bindings(source);
    if (env.LAB !== "synthetic" || !env.TEST_KEY || !code || code.length > 256)
        throw Error("Test mail unavailable");
    const { recipient, key, additionalData } = await envelope(
        env.TEST_KEY,
        kind,
        address,
    );
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv, additionalData },
        key,
        bytes(code),
    );
    const expiry =
        kind === "invite"
            ? catalog.staff.invitationMinutes
            : catalog.staff.profile.email_code_minutes;
    return env.DB.prepare(
        "INSERT INTO staff_mail(recipient,kind,payload,expires) SELECT ?,?,?,unixepoch()+? WHERE changes()=1 ON CONFLICT(recipient,kind) DO UPDATE SET payload=excluded.payload,expires=excluded.expires",
    ).bind(
        recipient,
        kind,
        encode(iv) + "." + encode(new Uint8Array(data)),
        expiry * 60,
    );
}

// Imported by the synthetic test operator only. Never exposed as an HTTP endpoint.
export async function delivered(
    db: D1Database,
    secret: string,
    kind: Kind,
    address: string,
): Promise<string | null> {
    const { recipient, key, additionalData } = await envelope(
        secret,
        kind,
        address,
    );
    const payload = await db
        .prepare(
            "SELECT payload FROM staff_mail WHERE recipient=? AND kind=? AND expires>unixepoch()",
        )
        .bind(recipient, kind)
        .first<string>("payload");
    if (!payload) return null;
    const [iv, data] = payload
        .split(".")
        .map((part) => Uint8Array.from(atob(part), (c) => c.charCodeAt(0)));
    if (!iv || !data) return null;
    try {
        return new TextDecoder().decode(
            await crypto.subtle.decrypt(
                { name: "AES-GCM", iv, additionalData },
                key,
                data,
            ),
        );
    } catch {
        return null;
    }
}
