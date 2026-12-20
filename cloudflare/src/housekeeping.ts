import { enabledRuntime } from "./data";
import type { Bindings } from "./data";
import catalog from "../.generated/catalog.json";
export async function maintenance(env: Bindings, epoch: number) {
    if (
        !enabledRuntime(env) ||
        !env.CLOCK ||
        !env.TEST_KEY ||
        !Number.isSafeInteger(epoch)
    )
        throw Error("Local maintenance only");
    const now = epoch;
    const batch = catalog.languages[0]!.consent.batch;
    await env.DB.batch([
        env.DB.prepare(
            "DELETE FROM staff_sessions WHERE rowid IN (SELECT rowid FROM staff_sessions WHERE expires_at<=? ORDER BY expires_at LIMIT ?)",
        ).bind(epoch, batch),
        ...[
            "staff_invitations",
            "staff_profile_pending",
            "staff_mail",
            "staff_lookups",
            "staff_bulk_previews",
            "staff_growth_previews",
        ].map((table) =>
            env.DB.prepare(
                "DELETE FROM " +
                    table +
                    " WHERE rowid IN (SELECT rowid FROM " +
                    table +
                    " WHERE expires<=? ORDER BY expires LIMIT ?)",
            ).bind(epoch, batch),
        ),

        env.DB.prepare(
            "DELETE FROM transfer_proofs WHERE rowid IN (SELECT rowid FROM transfer_proofs WHERE expires<=? ORDER BY expires LIMIT ?)",
        ).bind(epoch, batch),
        env.DB.prepare(
            "DELETE FROM reader_limits WHERE rowid IN (SELECT rowid FROM reader_limits WHERE expires<=? ORDER BY expires LIMIT ?)",
        ).bind(epoch, batch),
        env.DB.prepare(
            "DELETE FROM write_form_flash WHERE rowid IN (SELECT rowid FROM write_form_flash WHERE expires_at<=? ORDER BY expires_at LIMIT ?)",
        ).bind(now, batch),
    ]);
}
