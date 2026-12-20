import { cleanupReads } from "./consent";
import type { Bindings } from "./data";
import catalog from "../.generated/catalog.json";

// The lab clock is injected, never copied from an HTTP header. Throttles use real
// elapsed time to regenerate allowance even during a frozen historical replay.
export async function scheduled(
    event: Pick<ScheduledController, "cron" | "scheduledTime">,
    env: Bindings,
) {
    if (env.LAB !== "synthetic" || !env.CLOCK || !env.TEST_KEY)
        throw Error("Local bindings required");
    const [hour, minute] = catalog.readCleanup.split(":").map(Number);
    if (event.cron !== minute + " " + hour + " * * *")
        throw Error("Unexpected schedule");
    const now = Math.floor(
        Date.parse(env.CLOCK.replace(" ", "T") + "Z") / 1000,
    );
    if (
        !Number.isSafeInteger(now) ||
        !Number.isSafeInteger(event.scheduledTime)
    )
        throw Error("Invalid synthetic clock");
    const batch = catalog.languages[0]!.consent.batch;
    const epoch = Math.floor(event.scheduledTime / 1000);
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
        ).bind(Math.floor(event.scheduledTime / 1000), batch),
        env.DB.prepare(
            "DELETE FROM reader_limits WHERE rowid IN (SELECT rowid FROM reader_limits WHERE expires<=? ORDER BY expires LIMIT ?)",
        ).bind(Math.floor(event.scheduledTime / 1000), batch),
        env.DB.prepare(
            "DELETE FROM write_form_flash WHERE rowid IN (SELECT rowid FROM write_form_flash WHERE expires_at<=? ORDER BY expires_at LIMIT ?)",
        ).bind(now, batch),
    ]);
    await cleanupReads(env.DB, env.CLOCK);
}
