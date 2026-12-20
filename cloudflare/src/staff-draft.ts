import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { ReaderContext } from "./grants";
import { recoveryHash } from "./session";
import { STAFF_COOKIE } from "./staff-auth";

const cookie = "__Host-lavbe-staff-receipt";
const options = {
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "Strict",
} as const;

// The form and receipt share only derived tags. Neither the staff identifier
// nor the submission key belongs in the reader URL or the receipt markup.
export const draftScope = (c: ReaderContext, actor: string, timed: boolean) =>
    recoveryHash(c, "draft:" + (timed ? "calendar" : "staff") + ":" + actor);
export const draftMarker = (c: ReaderContext, scope: string, key: string) =>
    recoveryHash(c, "draft-submission:" + scope + ":" + key);
const proof = (
    c: ReaderContext,
    path: string,
    scope: string,
    submission: string,
) =>
    recoveryHash(
        c,
        JSON.stringify([
            "staff-receipt",
            getCookie(c, STAFF_COOKIE),
            path,
            scope,
            submission,
        ]),
    );

export async function publishedRedirect(
    c: ReaderContext,
    path: string,
    scope: string,
    key: string,
) {
    const submission = await draftMarker(c, scope, key);
    const signature = await proof(c, path, scope, submission);
    setCookie(c, cookie, [scope, submission, signature].join("."), {
        ...options,
        maxAge: 60,
    });
    return c.redirect(path, 303);
}

export async function completedStaffDraft(c: ReaderContext) {
    if (
        c.req.method !== "GET" ||
        !c.env.TEST_KEY ||
        !getCookie(c, STAFF_COOKIE)
    )
        return;
    const receipt = getCookie(c, cookie);
    if (!receipt || !/^[a-f0-9]{64}(?:\.[a-f0-9]{64}){2}$/.test(receipt))
        return;
    const [scope, submission, signature] = receipt.split(".");
    if (
        !scope ||
        !submission ||
        signature !== (await proof(c, c.req.path, scope, submission))
    )
        return;
    deleteCookie(c, cookie, options);
    c.header("Cache-Control", "private, no-store");
    return { scope, submission };
}
