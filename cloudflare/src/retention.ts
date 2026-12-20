import type { Bindings } from "./data";
import { publicRequest, productionOrigin } from "./workspace-runtime";
import { epoch, sqlTime } from "./staff-calendar";
import catalog from "../.generated/catalog.json";

// Approved production policy, in whole UTC days. Keep this and the public
// privacy notices in sync. Avoid the hourly and unique-read cleanup windows.
export const productionRetention = Object.freeze({
    utc: "03:17",
    rejected: 30,
    resolved: 90,
    deleted: 30,
});
const guard = (story: string) =>
    " NOT EXISTS(SELECT 1 FROM retention_hold h WHERE h.story=" +
    story +
    " AND h.held=1) AND NOT EXISTS(SELECT 1 FROM reader_report_groups g WHERE g.story=" +
    story +
    " AND g.status='pending') AND NOT EXISTS(SELECT 1 FROM reader_appeals a WHERE a.story=" +
    story +
    " AND a.status='pending')";
export async function redact(env: Bindings, now: string) {
    const periods =
        publicRequest(env, productionOrigin) && env.CLOCK === now
            ? productionRetention
            : env.LAB === "synthetic" && !env.WORKSPACE && !env.PRODUCTION
              ? env.TEST_RETENTION
              : undefined;
    if (!periods || !Number.isFinite(epoch(now))) return 0;
    const { rejected, resolved, deleted } = periods;
    const db = env.DB,
        batch = catalog.operations.retentionBatch,
        statements: D1PreparedStatement[] = [];
    function add(days: number | undefined, sql: string) {
        if (
            days === undefined ||
            !Number.isSafeInteger(days) ||
            days < 1 ||
            days > 36500
        )
            return;
        statements.push(
            db
                .prepare(sql + " LIMIT ?)")
                .bind(sqlTime(epoch(now) - days * 86400000), batch),
        );
    }
    // Keep the parent and revision identities so downstream decisions still refer to the same records.
    add(
        rejected,
        "UPDATE write_revisions SET title='…',body='…',author_display_name=NULL,moderator_message=NULL WHERE rowid IN (SELECT r.rowid FROM staff_story_commands c JOIN write_revisions r ON r.story=c.story AND r.revision=c.revision JOIN stories s ON s.id=r.story WHERE c.decision='reject' AND c.created_at<=? AND r.status='rejected' AND s.public_revision IS NOT r.revision AND (r.title!='…' OR r.body!='…' OR r.author_display_name IS NOT NULL OR r.moderator_message IS NOT NULL) AND " +
            guard("r.story"),
    );
    add(
        rejected,
        "UPDATE stories SET title='',body='',folded_title='',folded_body='',author_display_name=NULL WHERE id IN (SELECT s.id FROM staff_story_commands c JOIN stories s ON s.id=c.story WHERE c.decision='reject' AND c.created_at<=? AND s.status IN ('rejected','unpublished') AND s.public_revision IS NULL AND s.approved=0 AND (s.title!='' OR s.body!='' OR s.author_display_name IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM write_revisions r WHERE r.story=s.id AND (r.status!='rejected' OR r.body!='…')) AND " +
            guard("s.id"),
    );
    add(
        resolved,
        "UPDATE reader_report_submissions SET encrypted_details=NULL WHERE id IN (SELECT s.id FROM reader_report_groups r JOIN reader_report_submissions s USING(target_type,target_id,channel) WHERE r.status='resolved' AND r.resolved_at<=? AND s.encrypted_details IS NOT NULL AND " +
            guard("s.story"),
    );
    // The legacy column is NOT NULL. An empty byte string is a tombstone, never decrypt it.
    add(
        resolved,
        "UPDATE reader_appeals SET encrypted_details=X'' WHERE id IN (SELECT r.id FROM reader_appeals r WHERE r.status='resolved' AND r.reviewed_at<=? AND length(r.encrypted_details)>0 AND " +
            guard("r.story"),
    );
    for (const [kind, table] of [
        ["comment", "reader_comments"],
        ["continuation", "reader_continuations"],
        ["response", "reader_response_revisions"],
    ] as const) {
        const comment = kind === "comment",
            reply = kind === "response";
        const story = reply ? "m.story" : "x.story";
        const extra = reply ? " JOIN reader_comments m ON m.id=x.comment" : "";
        const empty = reply ? "'…'" : "''";
        const pending = reply ? "" : " AND x.approved=0";
        const changes = reply
            ? ""
            : ",approved_body=NULL" +
              (comment
                  ? ",response_snapshot=NULL,response=NULL,response_approved=0"
                  : "");
        const notEmpty =
            "(x.body!=" +
            empty +
            (reply ? "" : " OR x.approved_body IS NOT NULL") +
            (comment
                ? " OR x.response IS NOT NULL OR x.response_snapshot IS NOT NULL"
                : "") +
            ")";
        add(
            rejected,
            "UPDATE " +
                table +
                " SET body=" +
                empty +
                changes +
                " WHERE id IN (SELECT x.id FROM staff_participation_commands c JOIN " +
                table +
                (reply
                    ? " x ON c.target_id=x.comment AND c.revision=x.id"
                    : " x ON c.target_id=x.id") +
                extra +
                " WHERE c.kind='" +
                kind +
                "' AND c.decision='reject' AND c.created_at<=? AND x.status='rejected'" +
                pending +
                " AND " +
                notEmpty +
                " AND " +
                guard(story),
        );
        add(
            deleted,
            "UPDATE " +
                table +
                " SET body=" +
                empty +
                changes +
                " WHERE id IN (SELECT x.id FROM " +
                table +
                " x" +
                extra +
                " JOIN stories s ON s.id=" +
                story +
                " WHERE s.status='deleted' AND s.deleted_at<=? AND " +
                notEmpty +
                " AND " +
                guard(story),
        );
    }
    if (!statements.length) return 0;
    const result = await db.batch(statements);
    return result.reduce((n, r) => n + r.meta.changes, 0);
}
