import { enabledRuntime, isWorkspace } from "./data";
import catalog from "../.generated/catalog.json";
import type { Bindings } from "./data";
import type { ReaderContext } from "./grants";
import { type Staff, activeAdminSql } from "./staff-auth";
import { audit } from "./staff-effects";
import {
    fingerprint,
    preparePublication,
    type PublicationRow,
} from "./staff-publish";

const config = catalog.staff.calendar;
const encode = (s: string) => new TextEncoder().encode(s);
const base64 = (value: Uint8Array) => btoa(String.fromCharCode(...value));
const parse = (part: string) =>
    Uint8Array.from(atob(part), (c) => c.charCodeAt(0));
export const sqlTime = (ts: number) =>
    new Date(ts).toISOString().slice(0, 19).replace("T", " ");
export const epoch = (time: string) => Date.parse(time.replace(" ", "T") + "Z");
export function scheduleTime(raw: string, now: string) {
    if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(raw)) return;
    const moment = Date.parse(raw + ":00Z"),
        start = epoch(now);
    if (
        !Number.isFinite(moment) ||
        !Number.isFinite(start) ||
        new Date(moment).toISOString().slice(0, 16) !== raw ||
        moment <= start ||
        moment > start + config.days * 86400000
    )
        return;
    return sqlTime(moment);
}

type Entry = {
    id: number;
    actor: string;
    grant_id: number;
    submission_hash: string;
    fingerprint: string;
    payload: string;
    publish_at: string;
    locale: string;
    category_key: string;
    available: number;
};
async function sealKey(env: Bindings) {
    if (!enabledRuntime(env) || !env.TEST_KEY)
        throw Error("Local key unavailable");
    const key = await crypto.subtle.importKey(
        "raw",
        encode(env.TEST_KEY),
        "HKDF",
        false,
        ["deriveKey"],
    );
    return crypto.subtle.deriveKey(
        {
            name: "HKDF",
            hash: "SHA-256",
            salt: encode("lavbe/staff/calendar/v1"),
            info: encode("draft"),
        },
        key,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"],
    );
}
const binding = (
    entry: Pick<Entry, "actor" | "submission_hash" | "publish_at">,
) =>
    encode(
        JSON.stringify([entry.actor, entry.submission_hash, entry.publish_at]),
    );
export const currentAdmin = (member: Staff) => [
    member.session,
    Math.floor(Date.now() / 1000),
    member.id,
];
export async function schedule(
    c: ReaderContext,
    member: Staff,
    row: PublicationRow,
    key: string,
    time: string,
) {
    const db = c.env.DB;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const bodyHash = await fingerprint(row, time);
    const data = await crypto.subtle.encrypt(
        {
            name: "AES-GCM",
            iv,
            additionalData: binding({
                actor: member.id,
                submission_hash: key,
                publish_at: time,
            }),
        },
        await sealKey(c.env),
        encode(JSON.stringify(row)),
    );
    const payload = base64(iv) + "." + base64(new Uint8Array(data));
    const [claim] = await db.batch([
        db
            .prepare(
                "INSERT INTO staff_calendar(actor,grant_id,submission_hash,fingerprint,locale,category_key,publish_at,payload) " +
                    "SELECT g.user_id,g.id,?,?,?,?,?,? FROM staff_grants g WHERE g.role='admin' AND g.locale='*' AND g.active=1 AND g.revoked_at IS NULL AND g.user_id IN (" +
                    activeAdminSql +
                    " AND u.id=?) ON CONFLICT(submission_hash) DO NOTHING RETURNING id",
            )
            .bind(
                key,
                bodyHash,
                row.locale,
                row.category_key,
                time,
                payload,
                ...currentAdmin(member),
            ),
        audit(c, member.id, "calendar_scheduled", "calendar"),
    ]);
    if (claim?.results.length) return true;
    return !!(await db
        .prepare(
            "SELECT 1 FROM staff_calendar WHERE submission_hash=? AND fingerprint=? AND status='scheduled' AND actor IN (" +
                activeAdminSql +
                " AND u.id=?)",
        )
        .bind(key, bodyHash, ...currentAdmin(member))
        .first());
}
export async function cancelSchedule(
    c: ReaderContext,
    staff: Staff,
    id: number,
) {
    const [cancel] = await c.env.DB.batch([
        c.env.DB.prepare(
            "UPDATE staff_calendar SET status='cancelled', payload=NULL WHERE id=? AND status='scheduled' AND EXISTS(" +
                activeAdminSql +
                " AND u.id=?) RETURNING id",
        ).bind(id, ...currentAdmin(staff)),
        audit(c, staff.id, "calendar_cancelled", "calendar:" + id),
    ]);
    return !!cancel?.results.length;
}
const activeGrant =
    "EXISTS(SELECT 1 FROM staff_grants g JOIN staff_users u ON u.id=g.user_id JOIN staff_mfa m ON m.user_id=u.id WHERE g.id=x.grant_id AND g.user_id=x.actor AND g.role='admin' AND g.locale='*' AND g.active=1 AND g.revoked_at IS NULL AND u.activated_at IS NOT NULL AND u.verified_at IS NOT NULL AND u.disabled_at IS NULL AND m.confirmed_at IS NOT NULL)";
const due = "x.status='scheduled' AND x.publish_at<=?";
async function readScheduled(entry: Entry, key: Promise<CryptoKey>) {
    const parts = entry.payload.split(".");
    if (parts.length !== 2) throw Error("Invalid payload");
    const decoded = await crypto.subtle.decrypt(
        {
            name: "AES-GCM",
            iv: parse(parts[0]!),
            additionalData: binding(entry),
        },
        await key,
        parse(parts[1]!),
    );
    const row = JSON.parse(new TextDecoder().decode(decoded)) as PublicationRow;
    if (
        row.locale !== entry.locale ||
        row.category_key !== entry.category_key ||
        (await fingerprint(row, entry.publish_at)) !== entry.fingerprint
    )
        throw Error("Stale payload");

    return row;
}

// Render only the authenticated metadata that lets an administrator distinguish
// two posts planned for the same time. An unreadable item remains cancellable.
export async function calendarPage(
    c: ReaderContext,
    staff: Staff,
    page: number,
    size: number,
) {
    const entries = await c.env.DB.prepare(
        "SELECT x.*,COUNT(*) OVER() AS total FROM staff_calendar x WHERE x.status='scheduled' AND EXISTS(" +
            activeAdminSql +
            " AND u.id=?) ORDER BY x.publish_at,x.id LIMIT ? OFFSET ?",
    )
        .bind(...currentAdmin(staff), size, (page - 1) * size)
        .all<Entry & { total: number }>();
    if (!entries.results.length) return [];
    const key = sealKey(c.env);
    return Promise.all(
        entries.results.map(async (entry) => {
            let title: string | undefined, subtopic: string | null | undefined;
            try {
                const row = await readScheduled(entry, key);
                title = row.title;
                subtopic = row.subtopic_key;
            } catch {
                // Never emit ciphertext or an exception in the staff view.
            }
            return {
                id: entry.id,
                locale: entry.locale,
                category: entry.category_key,
                when: entry.publish_at,
                total: entry.total,
                title,
                subtopic,
            };
        }),
    );
}

export async function publishCalendar(env: Bindings, now: string) {
    if (!enabledRuntime(env) || !Number.isFinite(epoch(now)) || !env.TEST_KEY)
        throw Error("Synthetic clock required");
    const db = env.DB;
    const earliest = sqlTime(epoch(now) - config.grace_minutes * 60000);
    const pending = await db
        .prepare(
            "SELECT x.*,(" +
                activeGrant +
                " AND x.publish_at>=?) AS available FROM staff_calendar x WHERE " +
                due +
                " ORDER BY publish_at,id LIMIT ?",
        )
        // Leave room for blocked/retried rows, housekeeping and heartbeat on D1 Free.
        .bind(
            earliest,
            now,
            isWorkspace(env) ? Math.min(config.batch, 10) : config.batch,
        )
        .all<Entry>();
    const result = { published: 0, blocked: 0, failed: 0 };
    let key: Promise<CryptoKey> | undefined;
    const cipher = () => (key ??= sealKey(env));
    for (const entry of pending.results) {
        const block = async () => {
            const [changed] = await db.batch([
                db
                    .prepare(
                        "UPDATE staff_calendar SET status='blocked',payload=NULL WHERE id=? AND status='scheduled' RETURNING id",
                    )
                    .bind(entry.id),
                audit(
                    env,
                    "scheduler",
                    "calendar_blocked",
                    "calendar:" + entry.id,
                ),
            ]);
            if (changed?.results.length) result.blocked++;
        };
        if (!entry.available) {
            await block();
            continue;
        }
        try {
            const row = await readScheduled(entry, cipher());
            const { statements, publicId } = await preparePublication(
                env,
                now,
                entry.actor,
                row,
                entry.submission_hash,
                {
                    sql:
                        "SELECT 1 FROM staff_calendar x WHERE x.id=? AND x.actor=? AND x.grant_id=? AND x.fingerprint=? AND x.publish_at>=? AND " +
                        due +
                        " AND " +
                        activeGrant,
                    args: [
                        entry.id,
                        entry.actor,
                        entry.grant_id,
                        entry.fingerprint,
                        earliest,
                        now,
                    ],
                },
            );
            const [, finished] = await db.batch([
                ...statements,
                db
                    .prepare(
                        "UPDATE staff_calendar SET status='published',payload=NULL,story=(SELECT id FROM stories WHERE public_id=?) WHERE id=? AND status='scheduled' AND changes()=1 RETURNING id",
                    )
                    .bind(publicId, entry.id),
            ]);
            if (finished?.results.length) result.published++;
        } catch {
            // Bounded retries without logging exception details or submitted text.
            const attempt = await db
                .prepare(
                    "UPDATE staff_calendar SET attempts=attempts+1 WHERE status='scheduled' AND id=? RETURNING attempts",
                )
                .bind(entry.id)
                .first<number>("attempts");
            if (attempt !== null) result.failed++;
            if (attempt !== null && attempt >= config.attempts) await block();
        }
    }
    return result;
}
