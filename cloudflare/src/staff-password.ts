import { compare, genSaltSync } from "bcryptjs";
import catalog from "../.generated/catalog.json";
import { isHosted, isProduction, type Bindings } from "./data";
import type { ReaderContext } from "./grants";
import { recoveryHash } from "./session";

const encoder = new TextEncoder();
const owner = "owner@example.invalid";
const marker = "workspace-v1$";
// Canonical unpadded base64url for 32 bytes. The last two bits are zero.
const token = /^[\w-]{42}[AEIMQUYcgkosw048]$/;
const payload = (id: string, password: string) =>
    "workspace-password:v1:" + id + ":" + password;

// Only the directory alias is ever used in a query, TOTP label or audit event.
export function loginAddress(env: Bindings, email: string) {
    if (isProduction(env) && email === owner) return "";
    if (
        isHosted(env) &&
        email &&
        email === env.OPERATOR_EMAIL?.trim().toLowerCase()
    )
        return owner;
    // The directory uses private aliases. Public login must not accept those
    // aliases as additional credentials (including the seed owner's alias).
    return isProduction(env) ? "" : email;
}

type Credential = { id: string; email: string; password_hash: string | null };
export async function matchesStaffPassword(
    c: ReaderContext,
    user: Credential | null,
    password: string,
) {
    if (c.env.LAB === "synthetic" && !c.env.WORKSPACE && !c.env.PRODUCTION) {
        const credential = user?.password_hash ?? "";
        const valid = /^\$2[aby]\$(0[4-9]|1[0-4])\$[./0-9A-Za-z]{53}$/.test(
            credential,
        );
        const match = await compare(
            password,
            valid
                ? credential
                : genSaltSync(catalog.mfa.rounds) + "A".repeat(31),
        ).catch(() => false);
        return valid && match;
    }
    // Workspace credentials are 32 random bytes provisioned offline or rotated
    // below. Never interpret a bcrypt record or a user-chosen passphrase here.
    if (
        !isHosted(c.env) ||
        !user?.password_hash ||
        (user.email === owner && user.id !== "1") ||
        !c.env.TEST_KEY?.startsWith("base64:") ||
        !token.test(password) ||
        !user.password_hash.startsWith(marker)
    )
        return false;
    const digest = user.password_hash.slice(marker.length);
    if (!/^[a-f0-9]{64}$/.test(digest)) return false;
    const key = await crypto.subtle.importKey(
        "raw",
        encoder.encode(c.env.TEST_KEY),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["verify"],
    );
    return crypto.subtle.verify(
        "HMAC",
        key,
        Uint8Array.from(digest.match(/../g)!, (hex) => parseInt(hex, 16)),
        encoder.encode(payload(user.id, password)),
    );
}

// Recompute the proposal on submit so an edited form can never choose the
// credential. The session changes on MFA and is revoked on a successful save.
export async function workspaceRotation(
    c: ReaderContext,
    staff: { id: string; session: string; fresh: boolean },
    profileVersion: number,
) {
    if (!isHosted(c.env) || !staff.fresh)
        throw Error("Fresh workspace authentication required");
    const digest = await recoveryHash(
        c,
        JSON.stringify([
            "workspace-rotation:v1",
            staff.id,
            staff.session,
            profileVersion,
        ]),
    );
    const password = btoa(
        String.fromCharCode(
            ...digest.match(/../g)!.map((hex) => parseInt(hex, 16)),
        ),
    )
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .slice(0, 43);
    const verifier =
        marker + (await recoveryHash(c, payload(staff.id, password)));
    return { password, verifier };
}
