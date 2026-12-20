import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import type { Bindings } from "./data";
import { deviceHash, sessionHash, recoveryHash } from "./session";
import { legacy } from "./ownership";
export type ReaderApp = { Bindings: Bindings; Variables: { now: string } };
export type ReaderContext = Context<ReaderApp>;
export const safeId = (v: string) =>
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
// Match grants by id AND authenticated cookie value. NULL never matches another NULL.
export async function grants(c: ReaderContext) {
    const cookies = getCookie(c);
    const digest = async (name: string) => {
        if (!c.env.TEST_KEY || !Object.hasOwn(cookies, name)) return null;
        const value = await legacy(name, cookies[name], c.env.TEST_KEY);
        return value && /^[\w-]{40,64}$/.test(value)
            ? recoveryHash(c, value)
            : null;
    };
    const [session, device, old] = await Promise.all([
        sessionHash(c, false),
        deviceHash(c, false),
        digest("lavbe_device"),
    ]);
    const owners = await Promise.all(
        Object.keys(cookies)
            .filter((k) => k.startsWith("lavbe_owner_") && safeId(k.slice(12)))
            .map(async (name) => ({
                id: name.slice(12),
                hash: await digest(name),
            })),
    );
    return {
        stories: [
            session ?? null,
            device ?? null,
            old,
            JSON.stringify(owners.filter((x) => x.hash)),
        ],
        comments: [session ?? null, device ?? null, old],
    };
}
export const granted =
    "SELECT story FROM ownership WHERE session_hash=? OR device_hash IN (?,?) UNION ALL SELECT o.story FROM json_each(?) j JOIN stories t ON t.public_id=json_extract(j.value,'$.id') JOIN ownership o ON o.story=t.id AND o.owner_hash=json_extract(j.value,'$.hash')";
export const commentsGranted = "(m.owner_hash=? OR m.device_hash IN (?,?))";
export const latest =
    " LEFT JOIN write_revisions r ON r.story=s.id AND r.revision=(SELECT MAX(v.revision) FROM write_revisions v WHERE v.story=s.id) ";
export const privateStory =
    "SELECT s.public_id,s.locale,s.status,s.version,s.approved,s.reviews_open,s.republish_requested_at,CASE WHEN r.story IS NULL THEN s.author_display_name ELSE r.author_display_name END AS author_display_name,r.status AS review,COALESCE(r.title,s.title) AS title,COALESCE(r.body,s.body) AS body FROM stories s" +
    latest +
    "WHERE s.id IN (" +
    granted +
    ") AND s.deleted_at IS NULL AND s.status!='deleted' ";
export type Owned = {
    public_id: string;
    locale: string;
    status: string;
    author_display_name: string | null;
    republish_requested_at: string | null;
    version: number;
    approved: number;
    reviews_open: number;
    review: string | null;
    title: string;
    body: string;
};
