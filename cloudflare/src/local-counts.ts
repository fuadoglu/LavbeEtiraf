import { getCookie } from "hono/cookie";
import type { ReaderContext } from "./grants";
import { publicRequest } from "./workspace-runtime";
import catalog from "../.generated/catalog.json";
import type { Language } from "./data";

type Surface = "home" | "topic" | "subtopic" | "story";
export const responseLimit = 10000;
const pending = new WeakMap<
    ReaderContext,
    { locale: string; surface: Surface }
>();
export const localEnabled = (c: ReaderContext) =>
    !!c.env.SERVICES?.local && publicRequest(c.env, new URL(c.req.url).origin);
export const privateSignal = (c: ReaderContext) =>
    c.req.header("Sec-GPC") === "1" ||
    c.req.header("DNT") === "1" ||
    !!getCookie(c, "__Host-lavbe-staff") ||
    !!getCookie(c, "__Host-lavbe-staff-trust");
export function markVisit(c: ReaderContext, l: Language, surface: Surface) {
    if (
        !localEnabled(c) ||
        privateSignal(c) ||
        getCookie(c, catalog.languages[0]!.consent.cookies.traffic) !==
            "accepted" ||
        getCookie(c, "__Host-lavbe-device") ||
        c.req.method !== "GET" ||
        (c.req.header("Sec-Fetch-Dest") &&
            c.req.header("Sec-Fetch-Dest") !== "document") ||
        /prefetch|prerender/i.test(
            [c.req.header("Purpose"), c.req.header("Sec-Purpose")].join(" "),
        ) ||
        /bot|crawler|spider|preview|headless|lighthouse|pagespeed/i.test(
            c.req.header("User-Agent") ?? "",
        ) ||
        [...new URL(c.req.url).searchParams.keys()].some(
            (k) => !["page", "sort"].includes(k),
        )
    )
        return;
    pending.set(c, { locale: l.code, surface });
}
export async function finishVisit(c: ReaderContext) {
    const visit = pending.get(c);
    pending.delete(c);
    if (
        !visit ||
        c.res.status !== 200 ||
        !c.res.headers.get("Content-Type")?.startsWith("text/html")
    )
        return;
    const day = c.get("now").slice(0, 10);
    // One atomic statement, no reader identifier. At most 68 rows/day and 10k increments.
    try {
        await c.env.DB.prepare(
            "INSERT INTO reader_daily(day,locale,surface,responses) SELECT ?,?,?,1 WHERE (SELECT coalesce(sum(responses),0) FROM reader_daily WHERE day=?)<? ON CONFLICT(day,locale,surface) DO UPDATE SET responses=responses+1",
        )
            .bind(day, visit.locale, visit.surface, day, responseLimit)
            .run();
    } catch {
        /* Delivery of a public page never depends on reporting. */
    }
}
