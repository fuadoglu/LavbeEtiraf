const bytes = (s: string) => new TextEncoder().encode(s);
const hex = (value: ArrayBuffer) =>
    Array.from(new Uint8Array(value), (b) =>
        b.toString(16).padStart(2, "0"),
    ).join("");
const decode = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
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
export async function legacy(
    name: string,
    value: string | undefined,
    secret: string,
) {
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
