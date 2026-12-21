import { enabledRuntime } from "./data";
import type { Bindings } from "./data";
import { languages } from "./data";
import type { ReaderContext } from "./grants";
import type { Staff } from "./staff-auth";
import { activeStaffSql } from "./staff-auth";
import { digest } from "./session";
import { fold } from "./search";
import { classify, normalizeStory } from "./staff-subtopics";
import { authorAlias } from "./write";

export type PublicationRow = {
    locale: string;
    category_key: string;
    subtopic_key: string | null;
    title: string;
    body: string;
    author_display_name: string | null;
    response_expectation?: string | null;
    reviews_open?: boolean;
};
type Gate = { sql: string; args: (string | number)[] };
export function canPublishNow(staff: Staff, locale: string): Gate {
    return {
        sql:
            activeStaffSql +
            " AND u.id=? AND EXISTS(SELECT 1 FROM staff_grants g WHERE g.user_id=u.id AND g.active=1 AND g.revoked_at IS NULL AND ((g.role='admin' AND g.locale='*') OR (g.role='moderator' AND g.locale=?)))",
        args: [staff.session, Math.floor(Date.now() / 1000), staff.id, locale],
    };
}
export const fingerprint = (row: PublicationRow, scheduledAt?: string) =>
    digest(
        JSON.stringify([
            row.locale,
            row.category_key,
            row.subtopic_key,
            row.title,
            row.body,
            row.author_display_name,
            row.reviews_open ?? true,
            row.response_expectation ?? null,
            scheduledAt ?? null,
        ]),
    );

// D1's atomic batch runs a single guarded statement per row. The revision,
// visible projection, audit event and text index are written by its triggers.
export async function preparePublication(
    env: Bindings,
    now: string,
    actor: string,
    row: PublicationRow,
    requestKey: string,
    guard: Gate,
) {
    const language = languages.find((l) => l.code === row.locale);
    const category =
        language && Object.hasOwn(language.categories, row.category_key)
            ? language.categories[row.category_key]
            : undefined;
    if (
        !enabledRuntime(env) ||
        !language ||
        !category ||
        (row.subtopic_key &&
            !Object.hasOwn(category.subtopics, row.subtopic_key)) ||
        !row.title.trim() ||
        !row.body.trim() ||
        !/^[a-f0-9]{64}$/.test(requestKey)
    )
        throw Error("Invalid synthetic publication");
    const publicId = crypto.randomUUID(),
        sub =
            row.subtopic_key ??
            classify(language, row.category_key, row.title, row.body);
    const [bodyHash, payloadHash] = await Promise.all([
        digest(normalizeStory(row.body, row.locale)),
        fingerprint(row),
    ]);
    const statement = env.DB.prepare(
        "INSERT INTO stories(public_id,author_alias,staff_actor,publication_key,publication_fingerprint,locale,category_key,subtopic,original_subtopic,title,body,author_display_name,folded_title,folded_body,content_hash,published_at,public_updated_at,reviews_open,response_expectation,status,ever_public,approved,public_revision,origin) " +
            "SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'public',1,1,1,'staff' WHERE EXISTS(" +
            guard.sql +
            ") RETURNING id",
    ).bind(
        publicId,
        authorAlias(language),
        actor,
        requestKey,
        payloadHash,
        row.locale,
        row.category_key,
        sub,
        row.subtopic_key,
        row.title,
        row.body,
        row.author_display_name,
        fold(row.title, row.locale),
        fold(row.body, row.locale),
        bodyHash,
        now,
        now,
        Number(row.reviews_open ?? true),
        row.response_expectation ?? null,
        ...guard.args,
    );
    return { publicId, statements: [statement] };
}
export function publicationStatements(
    c: ReaderContext,
    staff: Staff,
    row: PublicationRow,
    requestKey: string,
    guard: Gate,
) {
    return preparePublication(
        c.env,
        c.get("now"),
        staff.id,
        row,
        requestKey,
        guard,
    );
}
