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
    const cookiesFor = async (prefix: string) =>
        JSON.stringify(
            (
                await Promise.all(
                    Object.keys(cookies)
                        .filter(
                            (k) =>
                                k.startsWith(prefix) &&
                                safeId(k.slice(prefix.length)),
                        )
                        .map(async (name) => ({
                            id: name.slice(prefix.length),
                            hash: await digest(name),
                        })),
                )
            ).filter((x) => x.hash),
        );
    return {
        stories: [
            session ?? null,
            device ?? null,
            old,
            await cookiesFor("lavbe_owner_"),
        ],
        comments: [
            session ?? null,
            device ?? null,
            old,
            await cookiesFor("lavbe_comment_"),
        ],
    };
}
export const granted =
    "SELECT story FROM ownership WHERE legacy_owner IS NULL AND (session_hash=? OR device_hash IN (?,?)) UNION ALL SELECT o.story FROM json_each(?) j JOIN stories t ON t.public_id=json_extract(j.value,'$.id') JOIN ownership o ON o.story=t.id AND o.legacy_owner IS NULL AND o.owner_hash=json_extract(j.value,'$.hash')";
export const commentsGranted =
    "(m.legacy_owner IS NULL AND (m.owner_hash=? OR m.device_hash IN (?,?) OR m.id IN (SELECT r.id FROM json_each(?) j JOIN reader_comments r ON r.public_id=json_extract(j.value,'$.id') AND r.owner_cookie_hash=json_extract(j.value,'$.hash'))))";
export const latest =
    " LEFT JOIN write_revisions r ON r.story=s.id AND r.revision=(SELECT MAX(v.revision) FROM write_revisions v WHERE v.story=s.id) ";
export const privateStory =
    "SELECT s.public_id,s.locale,s.status,COALESCE((SELECT first.submitted_at FROM write_revisions first WHERE first.story=s.id AND first.revision=1),s.published_at) AS created_at,s.version,s.approved,s.reviews_open,s.republish_requested_at,CASE WHEN r.story IS NULL THEN s.author_display_name ELSE r.author_display_name END AS author_display_name,r.status AS review,r.moderator_message,COALESCE(r.title,s.title) AS title,COALESCE(r.body,s.body) AS body FROM stories s" +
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
    moderator_message: string | null;
    title: string;
    body: string;
};
